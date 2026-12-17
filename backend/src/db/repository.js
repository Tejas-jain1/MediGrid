import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { env, hasSupabaseConfig } from '../config/env.js';
import { getSupabaseClient } from './supabase.js';
import { createSeedData } from './seedData.js';
import { emitNotificationEvent } from './notificationBus.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const USE_LOCAL_DEMO_FILE =
  !process.env.VERCEL && env.nodeEnv !== 'production' && env.nodeEnv !== 'test';
const STORE_DIR = path.resolve(__dirname, '../../data');
const STORE_FILE = path.join(STORE_DIR, 'medigrid-store.json');

let activeDataSource = hasSupabaseConfig ? 'supabase' : 'synthetic_demo';

// In-process per-resource mutex for atomic concurrency control in non-PG/demo runs
const mutexChains = new Map();
async function withLock(lockKey, task) {
  const prev = mutexChains.get(lockKey) || Promise.resolve();
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const chained = prev.then(() => gate);
  mutexChains.set(lockKey, chained);
  await prev;
  try {
    return await task();
  } finally {
    release();
    if (mutexChains.get(lockKey) === chained) {
      mutexChains.delete(lockKey);
    }
  }
}

function isMissingRelationError(err) {
  if (!err) return false;
  const code = String(err.code || '');
  const msg = String(err.message || '').toLowerCase();
  return (
    code === '42P01' ||
    code === 'PGRST205' ||
    code === 'PGRST202' ||
    msg.includes('does not exist') ||
    msg.includes('could not find the table') ||
    msg.includes('could not find the function')
  );
}

async function resolveTableName(supabase, primary, fallback) {
  const { error } = await supabase.from(primary).select('id').limit(1);
  if (!error) return primary;
  if (isMissingRelationError(error) && fallback) {
    return fallback;
  }
  return primary;
}

function normalizeStoredUser(u) {
  const rawRole = String(u.role || '').toLowerCase();
  const role =
    rawRole === 'super_admin' || rawRole === 'district_admin'
      ? 'super_admin'
      : rawRole === 'phc_admin'
        ? 'phc_admin'
        : 'phc_staff';
  const rawReq = String(u.requestedRole || u.role || '').toLowerCase();
  const requestedRole =
    rawReq === 'super_admin' || rawReq === 'district_admin'
      ? 'super_admin'
      : rawReq === 'phc_admin'
        ? 'phc_admin'
        : 'phc_staff';
  const rawStatus = String(u.approvalStatus || u.verificationStatus || 'pending').toLowerCase();
  const approvalStatus = ['approved', 'rejected', 'suspended'].includes(rawStatus)
    ? rawStatus
    : 'pending';
  return {
    ...u,
    role,
    requestedRole,
    approvalStatus,
    verificationStatus: approvalStatus.toUpperCase(),
    approvedBy: u.approvedBy ?? null,
    approvedAt: u.approvedAt ?? null,
    rejectionReason: u.rejectionReason || '',
  };
}

function ensureDemoExtras(store) {
  return {
    requirements: [],
    surplusOffers: [],
    matches: [],
    exchanges: [],
    notifications: [],
    userApprovals: [],
    adminAuditLogs: [],
    auditLogs: [],
    transferLogs: [],
    inventoryAlerts: [],
    forecasts: [],
    redistributionRecommendations: [],
    ...store,
  };
}

function loadOrCreateDemoStore() {
  if (USE_LOCAL_DEMO_FILE) {
    try {
      if (fs.existsSync(STORE_FILE)) {
        const raw = fs.readFileSync(STORE_FILE, 'utf8');
        const parsed = JSON.parse(raw);
        if (parsed && Array.isArray(parsed.phcs) && Array.isArray(parsed.users)) {
          const seeded = createSeedData();
          const store = ensureDemoExtras(parsed);
          store.users = store.users.map(normalizeStoredUser);
          const superAdminSeed = seeded.users.find((u) => u.email === 'superadmin@medigrid.demo');
          if (
            superAdminSeed &&
            !store.users.some((u) => u.email.toLowerCase() === 'superadmin@medigrid.demo')
          ) {
            store.users.unshift(superAdminSeed);
          }
          return store;
        }
      }
    } catch (err) {
      console.warn('[MediGrid] Failed to read persisted demo store, re-seeding:', err.message);
    }
  }
  const seeded = ensureDemoExtras(createSeedData());
  saveDemoStore(seeded);
  return seeded;
}

function saveDemoStore(store) {
  if (!USE_LOCAL_DEMO_FILE) return;
  try {
    if (!fs.existsSync(STORE_DIR)) {
      fs.mkdirSync(STORE_DIR, { recursive: true });
    }
    fs.writeFileSync(STORE_FILE, JSON.stringify(store, null, 2), 'utf8');
  } catch (err) {
    console.warn('[MediGrid] Could not persist demo store:', err.message);
  }
}

let demoStore = loadOrCreateDemoStore();

// Mappers for Supabase snake_case <-> camelCase
function mapPhcRow(row) {
  return {
    id: row.id,
    name: row.name,
    district: row.district,
    state: row.state || 'Maharashtra',
    address: row.address,
    latitude: Number(row.latitude),
    longitude: Number(row.longitude),
    contactPerson: row.contact_person,
    contactPhone: row.contact_phone,
    contactEmail: row.contact_email,
    populationServed: Number(row.population_served || 0),
  };
}

function mapMedicineRow(row) {
  return {
    id: row.id,
    name: row.name,
    genericName: row.generic_name,
    strength: row.strength || '500 mg',
    dosageForm: row.dosage_form || 'Tablet',
    equivalentGroup: row.equivalent_group || null,
    category: row.category,
    unit: row.unit,
    minStockThreshold: Number(row.min_stock_threshold),
    supplier: row.supplier,
    seasonalTag: row.seasonal_tag || 'General',
  };
}

function mapBatchRow(row) {
  return {
    id: row.id,
    batchNumber: row.batch_number,
    phcId: row.phc_id,
    medicineId: row.medicine_id,
    quantity: Number(row.quantity),
    reservedQuantity: Number(row.reserved_quantity || 0),
    manufacturingDate: row.manufacturing_date,
    expiryDate: row.expiry_date,
  };
}

function mapConsumptionRow(row) {
  return {
    id: row.id || null,
    phcId: row.phc_id,
    medicineId: row.medicine_id,
    logDate: row.log_date,
    unitsConsumed: Number(row.units_consumed),
    isSyntheticDemo: Boolean(row.is_synthetic_demo),
  };
}

function mapTransferRow(row) {
  const rawStatus = String(row.status || 'completed');
  const normalizedStatus =
    rawStatus === 'completed' || rawStatus === 'Executed'
      ? 'Executed'
      : rawStatus === 'dismissed' || rawStatus === 'Dismissed'
        ? 'Dismissed'
        : rawStatus;
  return {
    id: row.id,
    recommendationId: row.recommendation_id || null,
    recommendationKey: row.recommendation_key,
    fromPhcId: row.from_phc_id,
    toPhcId: row.to_phc_id,
    medicineId: row.medicine_id,
    sourceBatchId: row.source_batch_id || null,
    batchNumber: row.batch_number,
    quantity: Number(row.quantity),
    status: normalizedStatus,
    reason: row.reason || '',
    actorUserId: row.actor_user_id || null,
    createdAt: row.executed_at || row.created_at,
  };
}

function mapRecommendationRow(row) {
  return {
    id: row.id,
    recommendationKey: row.recommendation_key,
    fromPhcId: row.from_phc_id,
    toPhcId: row.to_phc_id,
    medicineId: row.medicine_id,
    batchId: row.batch_id || null,
    batchNumber: row.batch_number,
    suggestedQuantity: Number(row.suggested_quantity),
    priority: row.priority || 'High',
    status: row.status || 'pending',
    rationale: row.rationale || '',
    reviewedBy: row.reviewed_by || null,
    reviewedAt: row.reviewed_at || null,
    rejectionReason: row.rejection_reason || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapProfileRow(row) {
  const approvalStatus = String(row.approval_status || row.verification_status || 'pending').toLowerCase();
  const role = String(row.role || 'phc_staff').toLowerCase();
  const requestedRole = String(row.requested_role || role).toLowerCase();
  return {
    id: row.id,
    fullName: row.full_name,
    email: row.email,
    mobile: row.mobile || '',
    designation: row.designation || '',
    role: role === 'district_admin' ? 'super_admin' : role,
    requestedRole: requestedRole === 'district_admin' ? 'super_admin' : requestedRole,
    phcId: row.phc_id,
    phcName: row.phc_name || '',
    district: row.district || '',
    state: row.state || 'Rajasthan',
    staffId: row.staff_id || '',
    approvalStatus,
    verificationStatus: approvalStatus.toUpperCase(),
    approvedBy: row.approved_by || null,
    approvedAt: row.approved_at || null,
    rejectionReason: row.rejection_reason || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapRequirementRow(row) {
  return {
    id: row.id,
    phcId: row.phc_id,
    phcName: row.phc_name,
    district: row.district,
    createdBy: row.created_by,
    medicineId: row.medicine_id,
    medicineName: row.medicine_name,
    genericName: row.generic_name,
    strength: row.strength,
    dosageForm: row.dosage_form,
    requiredQuantity: Number(row.required_quantity),
    fulfilledQuantity: Number(row.fulfilled_quantity || 0),
    unit: row.unit,
    currentStock: Number(row.current_stock || 0),
    minRequiredStock: Number(row.min_required_stock || 0),
    requiredByDate: row.required_by_date,
    priority: row.priority,
    reason: row.reason,
    notes: row.notes || '',
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapOfferRow(row) {
  return {
    id: row.id,
    phcId: row.phc_id,
    phcName: row.phc_name,
    district: row.district,
    createdBy: row.created_by,
    medicineId: row.medicine_id,
    medicineName: row.medicine_name,
    genericName: row.generic_name,
    strength: row.strength,
    dosageForm: row.dosage_form,
    surplusQuantity: Number(row.surplus_quantity),
    reservedQuantity: Number(row.reserved_quantity || 0),
    unit: row.unit,
    batchId: row.batch_id,
    batchNumber: row.batch_number,
    manufacturingDate: row.manufacturing_date,
    expiryDate: row.expiry_date,
    minStockRetain: Number(row.min_stock_retain || 0),
    offerValidUntil: row.offer_valid_until,
    priority: row.priority,
    notes: row.notes || '',
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapMatchRow(row) {
  return {
    id: row.id,
    requirementId: row.requirement_id,
    offerId: row.offer_id,
    buyerPhcId: row.buyer_phc_id,
    sellerPhcId: row.seller_phc_id,
    medicineId: row.medicine_id,
    eligibleQuantity: Number(row.eligible_quantity),
    distanceKm: Number(row.distance_km || 0),
    matchScore: Number(row.match_score || 90),
    matchType: row.match_type || 'Exact Identity',
    status: row.status,
    createdAt: row.created_at,
  };
}

function mapExchangeRow(row) {
  return {
    id: row.id,
    matchId: row.match_id,
    requirementId: row.requirement_id,
    offerId: row.offer_id,
    buyerPhcId: row.buyer_phc_id,
    sellerPhcId: row.seller_phc_id,
    medicineId: row.medicine_id,
    batchId: row.batch_id,
    batchNumber: row.batch_number,
    requestedQuantity: Number(row.requested_quantity),
    offeredQuantity: Number(row.offered_quantity),
    reservedQuantity: Number(row.reserved_quantity || 0),
    requiresDistrictApproval: Boolean(row.requires_district_approval),
    status: row.status,
    requestedBy: row.requested_by,
    approvedBy: row.approved_by,
    dispatchedAt: row.dispatched_at,
    receivedAt: row.received_at,
    completedAt: row.completed_at,
    rejectionReason: row.rejection_reason || '',
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapNotificationRow(row) {
  return {
    id: row.id,
    recipientUserId: row.recipient_user_id,
    recipientPhcId: row.recipient_phc_id,
    senderPhcId: row.sender_phc_id,
    title: row.title,
    message: row.message,
    notificationType: row.notification_type,
    relatedRequirementId: row.related_requirement_id,
    relatedOfferId: row.related_offer_id,
    relatedMatchId: row.related_match_id,
    relatedExchangeId: row.related_exchange_id,
    isRead: Boolean(row.is_read),
    createdAt: row.created_at,
  };
}

function mapAuditRow(row) {
  return {
    id: row.id,
    actorUserId: row.actor_user_id,
    actorEmail: row.actor_email,
    actorRole: row.actor_role,
    phcId: row.phc_id,
    district: row.district,
    action: row.action,
    entityType: row.entity_type,
    entityId: row.entity_id,
    details: row.details || {},
    createdAt: row.created_at,
  };
}

async function fetchAllFromSupabase() {
  const supabase = getSupabaseClient();
  const [batchTable, transferTable] = await Promise.all([
    resolveTableName(supabase, 'medicine_batches', 'batches'),
    resolveTableName(supabase, 'redistribution_transfers', 'transfer_logs'),
  ]);

  const [
    phcsRes,
    medsRes,
    batchesRes,
    consRes,
    trRes,
    profilesRes,
    reqRes,
    offerRes,
    matchRes,
    exRes,
    notifRes,
    auditRes,
    redRecRes,
    alertsRes,
    forecastsRes,
  ] = await Promise.all([
    supabase.from('phcs').select('*').order('id'),
    supabase.from('medicines').select('*').order('id'),
    supabase.from(batchTable).select('*').order('expiry_date'),
    supabase.from('consumption_history').select('*').order('log_date', { ascending: true }),
    supabase.from(transferTable).select('*').order('created_at', { ascending: false }),
    supabase.from('profiles').select('*').order('created_at', { ascending: false }),
    supabase.from('medicine_requirements').select('*').order('created_at', { ascending: false }),
    supabase.from('surplus_offers').select('*').order('created_at', { ascending: false }),
    supabase.from('medicine_matches').select('*').order('created_at', { ascending: false }),
    supabase.from('exchange_connections').select('*').order('created_at', { ascending: false }),
    supabase.from('notifications').select('*').order('created_at', { ascending: false }),
    supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(200),
    supabase.from('redistribution_recommendations').select('*').order('created_at', { ascending: false }),
    supabase.from('inventory_alerts').select('*').order('created_at', { ascending: false }),
    supabase.from('forecasts').select('*'),
  ]);

  if (phcsRes.error) throw phcsRes.error;
  if (medsRes.error) throw medsRes.error;
  if (batchesRes.error) throw batchesRes.error;
  if (consRes.error) throw consRes.error;
  if (trRes.error) throw trRes.error;

  return {
    phcs: (phcsRes.data || []).map(mapPhcRow),
    medicines: (medsRes.data || []).map(mapMedicineRow),
    batches: (batchesRes.data || []).map(mapBatchRow),
    consumptionHistory: (consRes.data || []).map(mapConsumptionRow),
    transferLogs: (trRes.data || []).map(mapTransferRow),
    users: (profilesRes.data || []).map(mapProfileRow),
    requirements: (reqRes.data || []).map(mapRequirementRow),
    surplusOffers: (offerRes.data || []).map(mapOfferRow),
    matches: (matchRes.data || []).map(mapMatchRow),
    exchanges: (exRes.data || []).map(mapExchangeRow),
    notifications: (notifRes.data || []).map(mapNotificationRow),
    userApprovals: [],
    auditLogs: (auditRes.data || []).map(mapAuditRow),
    redistributionRecommendations: redRecRes.error
      ? []
      : (redRecRes.data || []).map(mapRecommendationRow),
    inventoryAlerts: alertsRes.error ? [] : alertsRes.data || [],
    storedForecasts: forecastsRes.error ? [] : forecastsRes.data || [],
  };
}

export async function getAllData() {
  if (hasSupabaseConfig && getSupabaseClient()) {
    const data = await fetchAllFromSupabase();
    activeDataSource = 'supabase';
    return { ...data, dataSource: 'supabase', isDemoData: false };
  }

  if (env.requireSupabase) {
    const err = new Error(
      'Supabase PostgreSQL is required in this environment (REQUIRE_SUPABASE=true).'
    );
    err.status = 503;
    throw err;
  }

  activeDataSource = 'synthetic_demo';
  return {
    ...demoStore,
    dataSource: activeDataSource,
    isDemoData: true,
  };
}

export function getDataSourceStatus() {
  const storageMode =
    activeDataSource === 'supabase'
      ? 'supabase_postgres'
      : USE_LOCAL_DEMO_FILE
        ? 'local_file_demo'
        : 'memory_demo';
  return {
    dataSource: activeDataSource,
    isDemoData: activeDataSource === 'synthetic_demo',
    supabaseConfigured: hasSupabaseConfig,
    storageMode,
  };
}

export function resetDemoData() {
  if (activeDataSource === 'supabase') {
    const err = new Error('Cannot reset synthetic demo data when connected to live Supabase');
    err.status = 400;
    throw err;
  }
  demoStore = ensureDemoExtras(createSeedData());
  saveDemoStore(demoStore);
  return demoStore;
}

export function persistDemoChanges() {
  if (activeDataSource === 'synthetic_demo') {
    saveDemoStore(demoStore);
  }
}

export function getDemoStoreMutable() {
  return demoStore;
}

// =========================================================
// USERS & PROFILES
// =========================================================

export async function findUserByEmail(email) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  if (activeDataSource === 'supabase' && getSupabaseClient()) {
    const { data, error } = await getSupabaseClient()
      .from('profiles')
      .select('*')
      .ilike('email', cleanEmail)
      .maybeSingle();
    if (error) throw error;
    return data ? mapProfileRow(data) : null;
  }
  return demoStore.users.find((u) => u.email.toLowerCase() === cleanEmail) || null;
}

export async function findUserById(id) {
  if (activeDataSource === 'supabase' && getSupabaseClient()) {
    const { data, error } = await getSupabaseClient()
      .from('profiles')
      .select('*')
      .eq('id', id)
      .maybeSingle();
    if (error) throw error;
    return data ? mapProfileRow(data) : null;
  }
  return demoStore.users.find((u) => u.id === id) || null;
}

export async function createUserProfile(profile) {
  const nowIso = new Date().toISOString();
  const approvalStatus = String(profile.approvalStatus || profile.verificationStatus || 'pending').toLowerCase();
  const role = String(profile.role || 'phc_staff').toLowerCase();
  const requestedRole = String(profile.requestedRole || role).toLowerCase();
  const userObj = {
    id: profile.id || `usr-${crypto.randomUUID().slice(0, 8)}`,
    fullName: profile.fullName.trim(),
    email: profile.email.trim().toLowerCase(),
    mobile: (profile.mobile || '').trim(),
    designation: (profile.designation || (role === 'phc_admin' ? 'PHC Administrator' : 'PHC Pharmacist')).trim(),
    role,
    requestedRole,
    phcId: profile.phcId || null,
    phcName: (profile.phcName || '').trim(),
    district: (profile.district || '').trim(),
    state: (profile.state || 'Rajasthan').trim(),
    staffId: (profile.staffId || '').trim(),
    approvalStatus,
    verificationStatus: approvalStatus.toUpperCase(),
    approvedBy: profile.approvedBy || null,
    approvedAt: profile.approvedAt || null,
    rejectionReason: profile.rejectionReason || '',
    passwordHash: profile.passwordHash,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  if (activeDataSource === 'supabase' && getSupabaseClient()) {
    const supabase = getSupabaseClient();
    const { data, error } = await supabase
      .from('profiles')
      .insert({
        id: userObj.id,
        full_name: userObj.fullName,
        email: userObj.email,
        mobile: userObj.mobile,
        designation: userObj.designation,
        role: userObj.role,
        requested_role: userObj.requestedRole,
        phc_id: userObj.phcId,
        phc_name: userObj.phcName,
        district: userObj.district,
        state: userObj.state,
        staff_id: userObj.staffId,
        approval_status: userObj.approvalStatus,
        approved_by: userObj.approvedBy,
        approved_at: userObj.approvedAt,
        rejection_reason: userObj.rejectionReason,
      })
      .select()
      .single();
    if (error) throw error;
    if (userObj.phcId) {
      await supabase.from('phc_users').upsert({
        user_id: userObj.id,
        phc_id: userObj.phcId,
        role: userObj.role,
      });
    }
    return mapProfileRow(data);
  }

  if (demoStore.users.some((u) => u.email.toLowerCase() === userObj.email)) {
    throw new Error('An account with this email already exists');
  }
  // Ensure PHC exists in PHCs directory if registered with a new PHC ID
  if (userObj.phcId && !demoStore.phcs.some((p) => p.id === userObj.phcId)) {
    demoStore.phcs.push({
      id: userObj.phcId,
      name: userObj.phcName,
      district: userObj.district,
      state: userObj.state,
      address: `${userObj.phcName}, ${userObj.district}, ${userObj.state}`,
      latitude: 26.9124,
      longitude: 75.7873,
      contactPerson: userObj.fullName,
      contactPhone: userObj.mobile,
      contactEmail: userObj.email,
      populationServed: 25000,
    });
  }
  demoStore.users.push(userObj);
  saveDemoStore(demoStore);
  return userObj;
}

export async function updateUserProfile(userId, updates) {
  const nowIso = new Date().toISOString();
  const nextStatus =
    updates.approvalStatus !== undefined
      ? String(updates.approvalStatus).toLowerCase()
      : updates.verificationStatus !== undefined
        ? String(updates.verificationStatus).toLowerCase()
        : undefined;

  if (activeDataSource === 'supabase' && getSupabaseClient()) {
    const patch = { updated_at: nowIso };
    if (updates.fullName !== undefined) patch.full_name = updates.fullName;
    if (updates.mobile !== undefined) patch.mobile = updates.mobile;
    if (updates.designation !== undefined) patch.designation = updates.designation;
    if (updates.staffId !== undefined) patch.staff_id = updates.staffId;
    if (nextStatus !== undefined) patch.approval_status = nextStatus;
    if (updates.role !== undefined) patch.role = String(updates.role).toLowerCase();
    if (updates.phcId !== undefined) patch.phc_id = updates.phcId;
    if (updates.phcName !== undefined) patch.phc_name = updates.phcName;
    if (updates.district !== undefined) patch.district = updates.district;
    if (updates.state !== undefined) patch.state = updates.state;
    if (updates.approvedBy !== undefined) patch.approved_by = updates.approvedBy;
    if (updates.approvedAt !== undefined) patch.approved_at = updates.approvedAt;
    if (updates.rejectionReason !== undefined) patch.rejection_reason = updates.rejectionReason;

    const { data, error } = await getSupabaseClient()
      .from('profiles')
      .update(patch)
      .eq('id', userId)
      .select()
      .single();
    if (error) throw error;
    return mapProfileRow(data);
  }

  const idx = demoStore.users.findIndex((u) => u.id === userId);
  if (idx === -1) throw new Error('User not found');
  demoStore.users[idx] = normalizeStoredUser({
    ...demoStore.users[idx],
    ...updates,
    ...(nextStatus !== undefined
      ? { approvalStatus: nextStatus, verificationStatus: nextStatus.toUpperCase() }
      : {}),
    updatedAt: nowIso,
  });
  saveDemoStore(demoStore);
  return demoStore.users[idx];
}

export async function addAdminAuditLog({ adminUserId, targetUserId, action, details = {} }) {
  const entry = {
    id: `adm-${crypto.randomUUID().slice(0, 8)}`,
    adminUserId,
    targetUserId,
    action,
    details,
    createdAt: new Date().toISOString(),
  };

  if (activeDataSource === 'supabase' && getSupabaseClient()) {
    await getSupabaseClient().from('admin_audit_logs').insert({
      admin_user_id: adminUserId,
      target_user_id: targetUserId,
      action,
      details,
    });
    return entry;
  }

  if (!Array.isArray(demoStore.adminAuditLogs)) demoStore.adminAuditLogs = [];
  demoStore.adminAuditLogs.unshift(entry);
  saveDemoStore(demoStore);
  return entry;
}

export async function recordUserApprovalAction({ targetUserId, reviewerUserId, action, reason }) {
  const entry = {
    id: `apr-${crypto.randomUUID().slice(0, 8)}`,
    targetUserId,
    reviewerUserId,
    action,
    reason: reason || '',
    createdAt: new Date().toISOString(),
  };

  if (activeDataSource === 'supabase' && getSupabaseClient()) {
    await getSupabaseClient().from('user_approvals').insert({
      target_user_id: targetUserId,
      reviewer_user_id: reviewerUserId,
      action,
      reason: entry.reason,
    });
    return entry;
  }

  demoStore.userApprovals.unshift(entry);
  saveDemoStore(demoStore);
  return entry;
}

// =========================================================
// PHCS, MEDICINES & BATCHES
// =========================================================

export async function createPhc(payload) {
  const newPhc = {
    id:
      payload.id ||
      `PHC-${String(payload.name || 'NEW')
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 4)}-${Math.floor(10 + Math.random() * 90)}`,
    name: payload.name.trim(),
    district: payload.district.trim(),
    state: (payload.state || 'Rajasthan').trim(),
    address: (payload.address || `${payload.name}, ${payload.district}`).trim(),
    latitude: Number(payload.latitude ?? 26.9124),
    longitude: Number(payload.longitude ?? 75.7873),
    contactPerson: payload.contactPerson.trim(),
    contactPhone: payload.contactPhone.trim(),
    contactEmail: payload.contactEmail.trim().toLowerCase(),
    populationServed: Number(payload.populationServed || 0),
  };

  if (activeDataSource === 'supabase' && getSupabaseClient()) {
    const { data, error } = await getSupabaseClient()
      .from('phcs')
      .insert({
        id: newPhc.id,
        name: newPhc.name,
        district: newPhc.district,
        state: newPhc.state,
        address: newPhc.address,
        latitude: newPhc.latitude,
        longitude: newPhc.longitude,
        contact_person: newPhc.contactPerson,
        contact_phone: newPhc.contactPhone,
        contact_email: newPhc.contactEmail,
        population_served: newPhc.populationServed,
      })
      .select()
      .single();
    if (error) throw error;
    return mapPhcRow(data);
  }

  if (demoStore.phcs.some((p) => p.id.toLowerCase() === newPhc.id.toLowerCase())) {
    const err = new Error(`PHC ID ${newPhc.id} already exists`);
    err.status = 409;
    throw err;
  }
  demoStore.phcs.push(newPhc);
  saveDemoStore(demoStore);
  return newPhc;
}

export async function updatePhc(id, updates) {
  if (activeDataSource === 'supabase' && getSupabaseClient()) {
    const patch = {};
    if (updates.name !== undefined) patch.name = updates.name;
    if (updates.district !== undefined) patch.district = updates.district;
    if (updates.state !== undefined) patch.state = updates.state;
    if (updates.address !== undefined) patch.address = updates.address;
    if (updates.latitude !== undefined) patch.latitude = Number(updates.latitude);
    if (updates.longitude !== undefined) patch.longitude = Number(updates.longitude);
    if (updates.contactPerson !== undefined) patch.contact_person = updates.contactPerson;
    if (updates.contactPhone !== undefined) patch.contact_phone = updates.contactPhone;
    if (updates.contactEmail !== undefined) patch.contact_email = updates.contactEmail.toLowerCase();
    if (updates.populationServed !== undefined) patch.population_served = Number(updates.populationServed);

    const { data, error } = await getSupabaseClient()
      .from('phcs')
      .update(patch)
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return mapPhcRow(data);
  }

  const idx = demoStore.phcs.findIndex((p) => p.id === id);
  if (idx === -1) {
    const err = new Error(`PHC ${id} not found`);
    err.status = 404;
    throw err;
  }
  demoStore.phcs[idx] = {
    ...demoStore.phcs[idx],
    ...updates,
    latitude: updates.latitude !== undefined ? Number(updates.latitude) : demoStore.phcs[idx].latitude,
    longitude: updates.longitude !== undefined ? Number(updates.longitude) : demoStore.phcs[idx].longitude,
    populationServed:
      updates.populationServed !== undefined
        ? Number(updates.populationServed)
        : demoStore.phcs[idx].populationServed,
  };
  saveDemoStore(demoStore);
  return demoStore.phcs[idx];
}

export async function deletePhc(id) {
  if (activeDataSource === 'supabase' && getSupabaseClient()) {
    const { data, error } = await getSupabaseClient()
      .from('phcs')
      .delete()
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return mapPhcRow(data);
  }

  const idx = demoStore.phcs.findIndex((p) => p.id === id);
  if (idx === -1) {
    const err = new Error(`PHC ${id} not found`);
    err.status = 404;
    throw err;
  }
  const [removed] = demoStore.phcs.splice(idx, 1);
  demoStore.batches = demoStore.batches.filter((b) => b.phcId !== id);
  demoStore.consumptionHistory = demoStore.consumptionHistory.filter((c) => c.phcId !== id);
  saveDemoStore(demoStore);
  return removed;
}

export async function createMedicine(payload) {
  const newMed = {
    id: payload.id || `MED-${Math.floor(100 + Math.random() * 900)}`,
    name: payload.name.trim(),
    genericName: (payload.genericName || payload.name).trim(),
    strength: (payload.strength || '500 mg').trim(),
    dosageForm: (payload.dosageForm || 'Tablet').trim(),
    equivalentGroup: payload.equivalentGroup || null,
    category: payload.category.trim(),
    unit: (payload.unit || 'tablets').trim(),
    minStockThreshold: Number(payload.minStockThreshold) || 100,
    supplier: payload.supplier.trim(),
    seasonalTag: (payload.seasonalTag || 'General').trim(),
  };

  if (activeDataSource === 'supabase' && getSupabaseClient()) {
    const { data, error } = await getSupabaseClient()
      .from('medicines')
      .insert({
        id: newMed.id,
        name: newMed.name,
        generic_name: newMed.genericName,
        strength: newMed.strength,
        dosage_form: newMed.dosageForm,
        equivalent_group: newMed.equivalentGroup,
        category: newMed.category,
        unit: newMed.unit,
        min_stock_threshold: newMed.minStockThreshold,
        supplier: newMed.supplier,
        seasonal_tag: newMed.seasonalTag,
      })
      .select()
      .single();
    if (error) throw error;
    return mapMedicineRow(data);
  }

  if (demoStore.medicines.some((m) => m.id === newMed.id)) {
    throw new Error(`Medicine ID ${newMed.id} already exists`);
  }
  demoStore.medicines.push(newMed);
  saveDemoStore(demoStore);
  return newMed;
}

export async function updateMedicine(id, updates) {
  if (activeDataSource === 'supabase' && getSupabaseClient()) {
    const patch = {};
    if (updates.name !== undefined) patch.name = updates.name;
    if (updates.genericName !== undefined) patch.generic_name = updates.genericName;
    if (updates.strength !== undefined) patch.strength = updates.strength;
    if (updates.dosageForm !== undefined) patch.dosage_form = updates.dosageForm;
    if (updates.category !== undefined) patch.category = updates.category;
    if (updates.unit !== undefined) patch.unit = updates.unit;
    if (updates.minStockThreshold !== undefined) patch.min_stock_threshold = Number(updates.minStockThreshold);
    if (updates.supplier !== undefined) patch.supplier = updates.supplier;
    if (updates.seasonalTag !== undefined) patch.seasonal_tag = updates.seasonalTag;

    const { data, error } = await getSupabaseClient()
      .from('medicines')
      .update(patch)
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return mapMedicineRow(data);
  }

  const idx = demoStore.medicines.findIndex((m) => m.id === id);
  if (idx === -1) throw new Error(`Medicine ${id} not found`);
  demoStore.medicines[idx] = {
    ...demoStore.medicines[idx],
    ...updates,
    minStockThreshold:
      updates.minStockThreshold !== undefined
        ? Number(updates.minStockThreshold)
        : demoStore.medicines[idx].minStockThreshold,
  };
  saveDemoStore(demoStore);
  return demoStore.medicines[idx];
}

export async function deleteMedicine(id) {
  if (activeDataSource === 'supabase' && getSupabaseClient()) {
    const { data, error } = await getSupabaseClient()
      .from('medicines')
      .delete()
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return mapMedicineRow(data);
  }

  const idx = demoStore.medicines.findIndex((m) => m.id === id);
  if (idx === -1) {
    const err = new Error(`Medicine ${id} not found`);
    err.status = 404;
    throw err;
  }
  const [removed] = demoStore.medicines.splice(idx, 1);
  demoStore.batches = demoStore.batches.filter((b) => b.medicineId !== id);
  demoStore.consumptionHistory = demoStore.consumptionHistory.filter((c) => c.medicineId !== id);
  saveDemoStore(demoStore);
  return removed;
}

export async function createBatch(payload) {
  const newBatch = {
    id: crypto.randomUUID(),
    batchNumber: payload.batchNumber.trim(),
    phcId: payload.phcId,
    medicineId: payload.medicineId,
    quantity: Number(payload.quantity),
    reservedQuantity: 0,
    manufacturingDate: payload.manufacturingDate,
    expiryDate: payload.expiryDate,
  };

  if (Number.isNaN(newBatch.quantity) || newBatch.quantity < 0) {
    const err = new Error('Batch quantity cannot be negative');
    err.status = 400;
    throw err;
  }
  if (new Date(newBatch.expiryDate) < new Date(newBatch.manufacturingDate)) {
    const err = new Error('Expiry date cannot precede manufacturing date');
    err.status = 400;
    throw err;
  }

  if (activeDataSource === 'supabase' && getSupabaseClient()) {
    const supabase = getSupabaseClient();
    const batchTable = await resolveTableName(supabase, 'medicine_batches', 'batches');
    const { data, error } = await supabase
      .from(batchTable)
      .insert({
        id: newBatch.id,
        batch_number: newBatch.batchNumber,
        phc_id: newBatch.phcId,
        medicine_id: newBatch.medicineId,
        quantity: newBatch.quantity,
        reserved_quantity: 0,
        manufacturing_date: newBatch.manufacturingDate,
        expiry_date: newBatch.expiryDate,
      })
      .select()
      .single();
    if (error) throw error;
    return mapBatchRow(data);
  }

  if (!demoStore.phcs.some((p) => p.id === newBatch.phcId)) {
    const err = new Error(`PHC ${newBatch.phcId} not found`);
    err.status = 404;
    throw err;
  }
  if (!demoStore.medicines.some((m) => m.id === newBatch.medicineId)) {
    const err = new Error(`Medicine ${newBatch.medicineId} not found`);
    err.status = 404;
    throw err;
  }
  if (demoStore.batches.some((b) => b.batchNumber.toLowerCase() === newBatch.batchNumber.toLowerCase())) {
    const err = new Error(`Batch number ${newBatch.batchNumber} already exists`);
    err.status = 409;
    throw err;
  }
  demoStore.batches.push(newBatch);
  saveDemoStore(demoStore);
  return newBatch;
}

export async function updateBatch(id, updates) {
  if (updates.quantity !== undefined && Number(updates.quantity) < 0) {
    const err = new Error('Batch quantity cannot be negative');
    err.status = 400;
    throw err;
  }

  if (activeDataSource === 'supabase' && getSupabaseClient()) {
    const supabase = getSupabaseClient();
    const batchTable = await resolveTableName(supabase, 'medicine_batches', 'batches');

    if (updates.delta !== undefined && Number(updates.delta) !== 0 && batchTable === 'medicine_batches') {
      const { data: rpcData, error: rpcErr } = await supabase.rpc('adjust_batch_stock_atomic', {
        p_batch_id: id,
        p_delta: Number(updates.delta),
      });
      if (!rpcErr && rpcData) {
        return mapBatchRow(rpcData);
      }
      if (rpcErr && !isMissingRelationError(rpcErr)) {
        const err = new Error(rpcErr.message);
        err.status = 400;
        throw err;
      }
    }

    const patch = {};
    if (updates.quantity !== undefined) patch.quantity = Number(updates.quantity);
    if (updates.reservedQuantity !== undefined) {
      patch.reserved_quantity = Math.max(0, Number(updates.reservedQuantity));
    }
    if (updates.expiryDate !== undefined) patch.expiry_date = updates.expiryDate;
    if (updates.manufacturingDate !== undefined) patch.manufacturing_date = updates.manufacturingDate;
    if (updates.phcId !== undefined) patch.phc_id = updates.phcId;
    patch.updated_at = new Date().toISOString();

    const { data, error } = await supabase
      .from(batchTable)
      .update(patch)
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return mapBatchRow(data);
  }

  return withLock(`batch:${id}`, async () => {
    const idx = demoStore.batches.findIndex((b) => b.id === id);
    if (idx === -1) {
      const err = new Error(`Batch ${id} not found`);
      err.status = 404;
      throw err;
    }
    const existing = demoStore.batches[idx];
    const nextQty =
      updates.delta !== undefined
        ? existing.quantity + Number(updates.delta)
        : updates.quantity !== undefined
          ? Number(updates.quantity)
          : existing.quantity;
    if (Number.isNaN(nextQty) || nextQty < 0) {
      const err = new Error(`Insufficient batch quantity (available: ${existing.quantity})`);
      err.status = 400;
      throw err;
    }

    const nextReserved =
      updates.reservedQuantity !== undefined
        ? Math.max(0, Number(updates.reservedQuantity))
        : existing.reservedQuantity || 0;
    if (nextReserved > nextQty) {
      const err = new Error('Cannot set batch quantity below currently reserved exchange stock');
      err.status = 400;
      throw err;
    }

    const nextMfg = updates.manufacturingDate ?? existing.manufacturingDate;
    const nextExp = updates.expiryDate ?? existing.expiryDate;
    if (new Date(nextExp) < new Date(nextMfg)) {
      const err = new Error('Expiry date cannot precede manufacturing date');
      err.status = 400;
      throw err;
    }

    demoStore.batches[idx] = {
      ...existing,
      ...updates,
      quantity: nextQty,
      reservedQuantity: nextReserved,
      manufacturingDate: nextMfg,
      expiryDate: nextExp,
    };
    saveDemoStore(demoStore);
    return demoStore.batches[idx];
  });
}

export async function createConsumptionRecord({
  phcId,
  medicineId,
  logDate,
  unitsConsumed,
  isSyntheticDemo = false,
}) {
  const qty = Number(unitsConsumed);
  if (Number.isNaN(qty) || qty < 0) {
    const err = new Error('unitsConsumed cannot be negative');
    err.status = 400;
    throw err;
  }

  if (activeDataSource === 'supabase' && getSupabaseClient()) {
    const { data, error } = await getSupabaseClient()
      .from('consumption_history')
      .upsert(
        {
          phc_id: phcId,
          medicine_id: medicineId,
          log_date: logDate,
          units_consumed: qty,
          is_synthetic_demo: Boolean(isSyntheticDemo),
        },
        { onConflict: 'phc_id,medicine_id,log_date' }
      )
      .select()
      .single();
    if (error) throw error;
    return mapConsumptionRow(data);
  }

  if (!demoStore.phcs.some((p) => p.id === phcId)) {
    const err = new Error(`PHC ${phcId} not found`);
    err.status = 404;
    throw err;
  }
  if (!demoStore.medicines.some((m) => m.id === medicineId)) {
    const err = new Error(`Medicine ${medicineId} not found`);
    err.status = 404;
    throw err;
  }

  const idx = demoStore.consumptionHistory.findIndex(
    (c) => c.phcId === phcId && c.medicineId === medicineId && c.logDate === logDate
  );
  const entry = {
    id: idx >= 0 ? demoStore.consumptionHistory[idx].id || `cons-${crypto.randomUUID().slice(0, 8)}` : `cons-${crypto.randomUUID().slice(0, 8)}`,
    phcId,
    medicineId,
    logDate,
    unitsConsumed: qty,
    isSyntheticDemo: Boolean(isSyntheticDemo),
  };
  if (idx >= 0) {
    demoStore.consumptionHistory[idx] = entry;
  } else {
    demoStore.consumptionHistory.push(entry);
  }
  saveDemoStore(demoStore);
  return entry;
}

// =========================================================
// INTELLIGENCE SYNC & REDISTRIBUTION WORKFLOW
// =========================================================

export async function syncComputedRecommendations(recommendations = []) {
  if (!Array.isArray(recommendations) || recommendations.length === 0) return;
  const nowIso = new Date().toISOString();

  if (activeDataSource === 'supabase' && getSupabaseClient()) {
    const supabase = getSupabaseClient();
    const { data: existingRows, error: selErr } = await supabase
      .from('redistribution_recommendations')
      .select('id, recommendation_key, status');
    if (selErr && isMissingRelationError(selErr)) return;
    const existingMap = new Map((existingRows || []).map((r) => [r.recommendation_key, r]));
    const newRows = recommendations
      .filter((rec) => !existingMap.has(rec.recommendationKey))
      .map((rec) => ({
        recommendation_key: rec.recommendationKey,
        from_phc_id: rec.fromPhcId,
        to_phc_id: rec.toPhcId,
        medicine_id: rec.medicineId,
        batch_id: rec.batchId || null,
        batch_number: rec.batchNumber,
        suggested_quantity: rec.suggestedQuantity,
        priority: rec.priority || 'High',
        status: 'pending',
        rationale: rec.rationale || '',
      }));
    if (newRows.length > 0) {
      await supabase
        .from('redistribution_recommendations')
        .upsert(newRows, { onConflict: 'recommendation_key', ignoreDuplicates: true });
    }
    return;
  }

  if (!Array.isArray(demoStore.redistributionRecommendations)) {
    demoStore.redistributionRecommendations = [];
  }
  const existingKeys = new Set(
    demoStore.redistributionRecommendations.map((r) => r.recommendationKey)
  );
  let changed = false;
  for (const rec of recommendations) {
    if (!existingKeys.has(rec.recommendationKey)) {
      demoStore.redistributionRecommendations.push({
        id: rec.id || crypto.randomUUID(),
        recommendationKey: rec.recommendationKey,
        fromPhcId: rec.fromPhcId,
        toPhcId: rec.toPhcId,
        medicineId: rec.medicineId,
        batchId: rec.batchId || null,
        batchNumber: rec.batchNumber,
        suggestedQuantity: rec.suggestedQuantity,
        priority: rec.priority || 'High',
        status: 'pending',
        rationale: rec.rationale || '',
        reviewedBy: null,
        reviewedAt: null,
        rejectionReason: '',
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      changed = true;
    }
  }
  if (changed) saveDemoStore(demoStore);
}

export async function reviewRedistributionRecommendation(
  idOrKey,
  { status, reviewerUserId, reason = '', candidateRec = null }
) {
  if (!['approved', 'rejected'].includes(status)) {
    const err = new Error('Review status must be approved or rejected');
    err.status = 400;
    throw err;
  }
  const nowIso = new Date().toISOString();

  if (activeDataSource === 'supabase' && getSupabaseClient()) {
    const supabase = getSupabaseClient();
    const { data: foundById } = await supabase
      .from('redistribution_recommendations')
      .select('*')
      .or(`id.eq.${idOrKey},recommendation_key.eq.${idOrKey}`)
      .maybeSingle();

    let rec = foundById;
    if (!rec && candidateRec) {
      const { data: inserted, error: insErr } = await supabase
        .from('redistribution_recommendations')
        .upsert(
          {
            recommendation_key: candidateRec.recommendationKey,
            from_phc_id: candidateRec.fromPhcId,
            to_phc_id: candidateRec.toPhcId,
            medicine_id: candidateRec.medicineId,
            batch_id: candidateRec.batchId || null,
            batch_number: candidateRec.batchNumber,
            suggested_quantity: candidateRec.suggestedQuantity,
            priority: candidateRec.priority || 'High',
            status: 'pending',
            rationale: candidateRec.rationale || '',
          },
          { onConflict: 'recommendation_key' }
        )
        .select()
        .single();
      if (insErr) throw insErr;
      rec = inserted;
    }

    if (!rec) {
      const err = new Error(`Recommendation ${idOrKey} not found`);
      err.status = 404;
      throw err;
    }
    if (['executed', 'dismissed'].includes(rec.status)) {
      const err = new Error(`Cannot ${status} recommendation that is already ${rec.status}`);
      err.status = 409;
      throw err;
    }

    const { data: updated, error: updErr } = await supabase
      .from('redistribution_recommendations')
      .update({
        status,
        reviewed_by: reviewerUserId,
        reviewed_at: nowIso,
        rejection_reason: status === 'rejected' ? reason || 'Rejected by administrator' : '',
        updated_at: nowIso,
      })
      .eq('id', rec.id)
      .select()
      .single();
    if (updErr) throw updErr;
    return mapRecommendationRow(updated);
  }

  return withLock(`rec:${idOrKey}`, async () => {
    if (!Array.isArray(demoStore.redistributionRecommendations)) {
      demoStore.redistributionRecommendations = [];
    }
    let idx = demoStore.redistributionRecommendations.findIndex(
      (r) => r.id === idOrKey || r.recommendationKey === idOrKey
    );
    if (idx === -1 && candidateRec) {
      demoStore.redistributionRecommendations.push({
        id: crypto.randomUUID(),
        recommendationKey: candidateRec.recommendationKey,
        fromPhcId: candidateRec.fromPhcId,
        toPhcId: candidateRec.toPhcId,
        medicineId: candidateRec.medicineId,
        batchId: candidateRec.batchId || null,
        batchNumber: candidateRec.batchNumber,
        suggestedQuantity: candidateRec.suggestedQuantity,
        priority: candidateRec.priority || 'High',
        status: 'pending',
        rationale: candidateRec.rationale || '',
        reviewedBy: null,
        reviewedAt: null,
        rejectionReason: '',
        createdAt: nowIso,
        updatedAt: nowIso,
      });
      idx = demoStore.redistributionRecommendations.length - 1;
    }
    if (idx === -1) {
      const err = new Error(`Recommendation ${idOrKey} not found`);
      err.status = 404;
      throw err;
    }
    const current = demoStore.redistributionRecommendations[idx];
    if (['executed', 'dismissed'].includes(current.status)) {
      const err = new Error(`Cannot ${status} recommendation that is already ${current.status}`);
      err.status = 409;
      throw err;
    }
    demoStore.redistributionRecommendations[idx] = {
      ...current,
      status,
      reviewedBy: reviewerUserId,
      reviewedAt: nowIso,
      rejectionReason: status === 'rejected' ? reason || 'Rejected by administrator' : '',
      updatedAt: nowIso,
    };
    saveDemoStore(demoStore);
    return demoStore.redistributionRecommendations[idx];
  });
}

export async function recordTransferLog({
  recommendationId = null,
  recommendationKey,
  fromPhcId,
  toPhcId,
  medicineId,
  sourceBatchId = null,
  batchNumber,
  quantity,
  status = 'Executed',
  reason = '',
  actorUserId = null,
}) {
  if (activeDataSource === 'supabase' && getSupabaseClient()) {
    const supabase = getSupabaseClient();
    const transferTable = await resolveTableName(
      supabase,
      'redistribution_transfers',
      'transfer_logs'
    );
    const rowPayload =
      transferTable === 'redistribution_transfers'
        ? {
            recommendation_id: recommendationId,
            recommendation_key: recommendationKey,
            from_phc_id: fromPhcId,
            to_phc_id: toPhcId,
            medicine_id: medicineId,
            source_batch_id: sourceBatchId,
            batch_number: batchNumber,
            quantity: Number(quantity),
            status: status === 'Executed' ? 'completed' : status.toLowerCase(),
            reason,
            actor_user_id: actorUserId,
          }
        : {
            recommendation_key: recommendationKey,
            from_phc_id: fromPhcId,
            to_phc_id: toPhcId,
            medicine_id: medicineId,
            batch_number: batchNumber,
            quantity: Number(quantity),
            status,
            reason,
            actor_user_id: actorUserId,
          };

    const { data, error } = await supabase
      .from(transferTable)
      .insert(rowPayload)
      .select()
      .single();
    if (error) throw error;
    return mapTransferRow(data);
  }

  const logEntry = {
    id: `tr-${crypto.randomUUID().slice(0, 8)}`,
    recommendationId,
    recommendationKey,
    fromPhcId,
    toPhcId,
    medicineId,
    sourceBatchId,
    batchNumber,
    quantity: Number(quantity),
    status,
    reason,
    actorUserId,
    createdAt: new Date().toISOString(),
  };
  demoStore.transferLogs.unshift(logEntry);
  saveDemoStore(demoStore);
  return logEntry;
}

// =========================================================
// REQUIREMENTS, SURPLUS OFFERS, MATCHES, EXCHANGES
// =========================================================

export async function createRequirementRecord(reqData) {
  const nowIso = new Date().toISOString();
  const record = {
    ...reqData,
    id: reqData.id || `REQ-${new Date().getFullYear()}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`,
    fulfilledQuantity: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  if (activeDataSource === 'supabase' && getSupabaseClient()) {
    const { data, error } = await getSupabaseClient()
      .from('medicine_requirements')
      .insert({
        id: record.id,
        phc_id: record.phcId,
        phc_name: record.phcName,
        district: record.district,
        created_by: record.createdBy,
        medicine_id: record.medicineId,
        medicine_name: record.medicineName,
        generic_name: record.genericName,
        strength: record.strength,
        dosage_form: record.dosageForm,
        required_quantity: record.requiredQuantity,
        fulfilled_quantity: 0,
        unit: record.unit,
        current_stock: record.currentStock,
        min_required_stock: record.minRequiredStock,
        required_by_date: record.requiredByDate,
        priority: record.priority,
        reason: record.reason,
        notes: record.notes,
        status: record.status,
      })
      .select()
      .single();
    if (error) throw error;
    return mapRequirementRow(data);
  }

  demoStore.requirements.unshift(record);
  saveDemoStore(demoStore);
  return record;
}

export async function updateRequirementRecord(id, updates) {
  const nowIso = new Date().toISOString();
  if (activeDataSource === 'supabase' && getSupabaseClient()) {
    const patch = { updated_at: nowIso };
    if (updates.status !== undefined) patch.status = updates.status;
    if (updates.fulfilledQuantity !== undefined) patch.fulfilled_quantity = updates.fulfilledQuantity;
    if (updates.requiredQuantity !== undefined) patch.required_quantity = updates.requiredQuantity;
    if (updates.priority !== undefined) patch.priority = updates.priority;
    if (updates.requiredByDate !== undefined) patch.required_by_date = updates.requiredByDate;
    if (updates.reason !== undefined) patch.reason = updates.reason;
    if (updates.notes !== undefined) patch.notes = updates.notes;

    const { data, error } = await getSupabaseClient()
      .from('medicine_requirements')
      .update(patch)
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return mapRequirementRow(data);
  }

  const idx = demoStore.requirements.findIndex((r) => r.id === id);
  if (idx === -1) throw new Error(`Requirement ${id} not found`);
  demoStore.requirements[idx] = {
    ...demoStore.requirements[idx],
    ...updates,
    updatedAt: nowIso,
  };
  saveDemoStore(demoStore);
  return demoStore.requirements[idx];
}

export async function createSurplusOfferRecord(offerData) {
  const nowIso = new Date().toISOString();
  const record = {
    ...offerData,
    id: offerData.id || `OFR-${new Date().getFullYear()}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`,
    reservedQuantity: 0,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  if (activeDataSource === 'supabase' && getSupabaseClient()) {
    const { data, error } = await getSupabaseClient()
      .from('surplus_offers')
      .insert({
        id: record.id,
        phc_id: record.phcId,
        phc_name: record.phcName,
        district: record.district,
        created_by: record.createdBy,
        medicine_id: record.medicineId,
        medicine_name: record.medicineName,
        generic_name: record.genericName,
        strength: record.strength,
        dosage_form: record.dosageForm,
        surplus_quantity: record.surplusQuantity,
        reserved_quantity: 0,
        unit: record.unit,
        batch_id: record.batchId,
        batch_number: record.batchNumber,
        manufacturing_date: record.manufacturingDate,
        expiry_date: record.expiryDate,
        min_stock_retain: record.minStockRetain,
        offer_valid_until: record.offerValidUntil,
        priority: record.priority,
        notes: record.notes,
        status: record.status,
      })
      .select()
      .single();
    if (error) throw error;
    return mapOfferRow(data);
  }

  demoStore.surplusOffers.unshift(record);
  saveDemoStore(demoStore);
  return record;
}

export async function updateSurplusOfferRecord(id, updates) {
  const nowIso = new Date().toISOString();
  if (activeDataSource === 'supabase' && getSupabaseClient()) {
    const patch = { updated_at: nowIso };
    if (updates.status !== undefined) patch.status = updates.status;
    if (updates.reservedQuantity !== undefined) patch.reserved_quantity = updates.reservedQuantity;
    if (updates.surplusQuantity !== undefined) patch.surplus_quantity = updates.surplusQuantity;
    if (updates.offerValidUntil !== undefined) patch.offer_valid_until = updates.offerValidUntil;
    if (updates.priority !== undefined) patch.priority = updates.priority;
    if (updates.notes !== undefined) patch.notes = updates.notes;

    const { data, error } = await getSupabaseClient()
      .from('surplus_offers')
      .update(patch)
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return mapOfferRow(data);
  }

  const idx = demoStore.surplusOffers.findIndex((o) => o.id === id);
  if (idx === -1) throw new Error(`Surplus offer ${id} not found`);
  demoStore.surplusOffers[idx] = {
    ...demoStore.surplusOffers[idx],
    ...updates,
    updatedAt: nowIso,
  };
  saveDemoStore(demoStore);
  return demoStore.surplusOffers[idx];
}

export async function upsertMatchRecord(matchData) {
  const nowIso = new Date().toISOString();
  if (activeDataSource === 'supabase' && getSupabaseClient()) {
    const { data: existing } = await getSupabaseClient()
      .from('medicine_matches')
      .select('*')
      .eq('requirement_id', matchData.requirementId)
      .eq('offer_id', matchData.offerId)
      .maybeSingle();

    if (existing) {
      const { data, error } = await getSupabaseClient()
        .from('medicine_matches')
        .update({
          eligible_quantity: matchData.eligibleQuantity,
          match_score: matchData.matchScore,
        })
        .eq('id', existing.id)
        .select()
        .single();
      if (error) throw error;
      return { match: mapMatchRow(data), isNew: false };
    }

    const id = `MCH-${new Date().getFullYear()}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`;
    const { data, error } = await getSupabaseClient()
      .from('medicine_matches')
      .insert({
        id,
        requirement_id: matchData.requirementId,
        offer_id: matchData.offerId,
        buyer_phc_id: matchData.buyerPhcId,
        seller_phc_id: matchData.sellerPhcId,
        medicine_id: matchData.medicineId,
        eligible_quantity: matchData.eligibleQuantity,
        distance_km: matchData.distanceKm,
        match_score: matchData.matchScore,
        match_type: matchData.matchType,
        status: 'MATCHED',
      })
      .select()
      .single();
    if (error) throw error;
    return { match: mapMatchRow(data), isNew: true };
  }

  const existing = demoStore.matches.find(
    (m) => m.requirementId === matchData.requirementId && m.offerId === matchData.offerId
  );
  if (existing) {
    existing.eligibleQuantity = matchData.eligibleQuantity;
    existing.matchScore = matchData.matchScore;
    saveDemoStore(demoStore);
    return { match: existing, isNew: false };
  }

  const created = {
    id: `MCH-${new Date().getFullYear()}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`,
    ...matchData,
    status: 'MATCHED',
    createdAt: nowIso,
  };
  demoStore.matches.unshift(created);
  saveDemoStore(demoStore);
  return { match: created, isNew: true };
}

export async function updateMatchRecord(id, updates) {
  if (activeDataSource === 'supabase' && getSupabaseClient()) {
    const { data, error } = await getSupabaseClient()
      .from('medicine_matches')
      .update({
        ...(updates.status !== undefined ? { status: updates.status } : {}),
        ...(updates.eligibleQuantity !== undefined ? { eligible_quantity: updates.eligibleQuantity } : {}),
      })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return mapMatchRow(data);
  }

  const idx = demoStore.matches.findIndex((m) => m.id === id);
  if (idx === -1) throw new Error(`Match ${id} not found`);
  demoStore.matches[idx] = { ...demoStore.matches[idx], ...updates };
  saveDemoStore(demoStore);
  return demoStore.matches[idx];
}

export async function createExchangeRecord(exchangeData) {
  const nowIso = new Date().toISOString();
  const record = {
    id: `EXC-${new Date().getFullYear()}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`,
    ...exchangeData,
    createdAt: nowIso,
    updatedAt: nowIso,
  };

  if (activeDataSource === 'supabase' && getSupabaseClient()) {
    const { data, error } = await getSupabaseClient()
      .from('exchange_connections')
      .insert({
        id: record.id,
        match_id: record.matchId,
        requirement_id: record.requirementId,
        offer_id: record.offerId,
        buyer_phc_id: record.buyerPhcId,
        seller_phc_id: record.sellerPhcId,
        medicine_id: record.medicineId,
        batch_id: record.batchId,
        batch_number: record.batchNumber,
        requested_quantity: record.requestedQuantity,
        offered_quantity: record.offeredQuantity,
        reserved_quantity: record.reservedQuantity || 0,
        requires_district_approval: Boolean(record.requiresDistrictApproval),
        status: record.status,
        requested_by: record.requestedBy,
      })
      .select()
      .single();
    if (error) throw error;
    return mapExchangeRow(data);
  }

  demoStore.exchanges.unshift(record);
  saveDemoStore(demoStore);
  return record;
}

export async function updateExchangeRecord(id, updates) {
  const nowIso = new Date().toISOString();
  if (activeDataSource === 'supabase' && getSupabaseClient()) {
    const patch = { updated_at: nowIso };
    if (updates.status !== undefined) patch.status = updates.status;
    if (updates.reservedQuantity !== undefined) patch.reserved_quantity = updates.reservedQuantity;
    if (updates.requiresDistrictApproval !== undefined) patch.requires_district_approval = updates.requiresDistrictApproval;
    if (updates.approvedBy !== undefined) patch.approved_by = updates.approvedBy;
    if (updates.dispatchedAt !== undefined) patch.dispatched_at = updates.dispatchedAt;
    if (updates.receivedAt !== undefined) patch.received_at = updates.receivedAt;
    if (updates.completedAt !== undefined) patch.completed_at = updates.completedAt;
    if (updates.rejectionReason !== undefined) patch.rejection_reason = updates.rejectionReason;

    const { data, error } = await getSupabaseClient()
      .from('exchange_connections')
      .update(patch)
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return mapExchangeRow(data);
  }

  const idx = demoStore.exchanges.findIndex((e) => e.id === id);
  if (idx === -1) throw new Error(`Exchange ${id} not found`);
  demoStore.exchanges[idx] = {
    ...demoStore.exchanges[idx],
    ...updates,
    updatedAt: nowIso,
  };
  saveDemoStore(demoStore);
  return demoStore.exchanges[idx];
}

// =========================================================
// NOTIFICATIONS & AUDIT LOGS
// =========================================================

export async function createNotification({
  recipientUserId = null,
  recipientPhcId = null,
  senderPhcId = null,
  title,
  message,
  notificationType,
  relatedRequirementId = null,
  relatedOfferId = null,
  relatedMatchId = null,
  relatedExchangeId = null,
}) {
  const nowIso = new Date().toISOString();
  const notif = {
    id: `ntf-${crypto.randomUUID().slice(0, 8)}`,
    recipientUserId,
    recipientPhcId,
    senderPhcId,
    title,
    message,
    notificationType,
    relatedRequirementId,
    relatedOfferId,
    relatedMatchId,
    relatedExchangeId,
    isRead: false,
    createdAt: nowIso,
  };

  if (activeDataSource === 'supabase' && getSupabaseClient()) {
    const { data, error } = await getSupabaseClient()
      .from('notifications')
      .insert({
        recipient_user_id: recipientUserId,
        recipient_phc_id: recipientPhcId,
        sender_phc_id: senderPhcId,
        title,
        message,
        notification_type: notificationType,
        related_requirement_id: relatedRequirementId,
        related_offer_id: relatedOfferId,
        related_match_id: relatedMatchId,
        related_exchange_id: relatedExchangeId,
        is_read: false,
      })
      .select()
      .single();
    if (error) throw error;
    const mapped = mapNotificationRow(data);
    emitNotificationEvent(mapped);
    return mapped;
  }

  demoStore.notifications.unshift(notif);
  saveDemoStore(demoStore);
  emitNotificationEvent(notif);
  return notif;
}

export async function markNotificationRead(id, user) {
  if (activeDataSource === 'supabase' && getSupabaseClient()) {
    const { data: existing, error: fetchErr } = await getSupabaseClient()
      .from('notifications')
      .select('*')
      .eq('id', id)
      .single();
    if (fetchErr || !existing) throw new Error('Notification not found');
    const canRead =
      existing.recipient_user_id === user.id ||
      existing.recipient_phc_id === user.phcId ||
      String(user.role || '').toLowerCase() === 'super_admin';
    if (!canRead) throw new Error('Forbidden');

    const { data, error } = await getSupabaseClient()
      .from('notifications')
      .update({ is_read: true })
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return mapNotificationRow(data);
  }

  const notif = demoStore.notifications.find((n) => n.id === id);
  if (!notif) throw new Error('Notification not found');
  const canRead =
    notif.recipientUserId === user.id ||
    notif.recipientPhcId === user.phcId ||
    String(user.role || '').toLowerCase() === 'super_admin';
  if (!canRead) throw new Error('Forbidden');
  notif.isRead = true;
  saveDemoStore(demoStore);
  return notif;
}

export async function markAllNotificationsRead(user) {
  const isSuperAdmin = String(user.role || '').toLowerCase() === 'super_admin';
  if (activeDataSource === 'supabase' && getSupabaseClient()) {
    const filter = isSuperAdmin
      ? `recipient_user_id.eq.${user.id},recipient_phc_id.eq.${user.phcId},recipient_user_id.is.null`
      : `recipient_user_id.eq.${user.id},recipient_phc_id.eq.${user.phcId}`;
    const { error } = await getSupabaseClient()
      .from('notifications')
      .update({ is_read: true })
      .or(filter);
    if (error) throw error;
    return { ok: true };
  }

  for (const n of demoStore.notifications) {
    if (
      n.recipientUserId === user.id ||
      n.recipientPhcId === user.phcId ||
      (isSuperAdmin && !n.recipientUserId)
    ) {
      n.isRead = true;
    }
  }
  saveDemoStore(demoStore);
  return { ok: true };
}

export async function addAuditLog({
  actorUserId = null,
  actorEmail = '',
  actorRole = '',
  phcId = null,
  district = null,
  action,
  entityType,
  entityId = null,
  details = {},
}) {
  const entry = {
    id: `aud-${crypto.randomUUID().slice(0, 8)}`,
    actorUserId,
    actorEmail,
    actorRole,
    phcId,
    district,
    action,
    entityType,
    entityId,
    details,
    createdAt: new Date().toISOString(),
  };

  if (activeDataSource === 'supabase' && getSupabaseClient()) {
    const { data, error } = await getSupabaseClient()
      .from('audit_logs')
      .insert({
        actor_user_id: actorUserId,
        actor_email: actorEmail,
        actor_role: actorRole,
        phc_id: phcId,
        district,
        action,
        entity_type: entityType,
        entity_id: entityId,
        details,
      })
      .select()
      .single();
    if (!error && data) return mapAuditRow(data);
    return entry;
  }

  demoStore.auditLogs.unshift(entry);
  if (demoStore.auditLogs.length > 500) {
    demoStore.auditLogs = demoStore.auditLogs.slice(0, 500);
  }
  saveDemoStore(demoStore);
  return entry;
}

// =========================================================
// REDISTRIBUTION EXECUTION (ATOMIC & IDEMPOTENT)
// =========================================================

export async function executeRedistributionTransfer({
  recommendationId = null,
  recommendationKey,
  fromPhcId,
  toPhcId,
  medicineId,
  batchId,
  batchNumber,
  quantity,
  reason = '',
  actorUserId = null,
}) {
  const transferQty = Number(quantity);
  if (!transferQty || transferQty <= 0) {
    const err = new Error('Transfer quantity must be positive');
    err.status = 400;
    throw err;
  }
  if (fromPhcId === toPhcId) {
    const err = new Error('Donor and recipient PHCs must be different');
    err.status = 400;
    throw err;
  }

  const lockKey = `transfer:${recommendationId || recommendationKey || batchId || batchNumber}`;

  return withLock(lockKey, async () => {
    const data = await getAllData();
    const recRecord = (data.redistributionRecommendations || []).find(
      (r) =>
        (recommendationId && r.id === recommendationId) ||
        (recommendationKey && r.recommendationKey === recommendationKey)
    );

    if (recRecord?.status === 'executed') {
      const err = new Error(
        `Duplicate transfer blocked: recommendation ${recRecord.recommendationKey} already executed`
      );
      err.status = 409;
      throw err;
    }
    if (recRecord && ['rejected', 'dismissed'].includes(recRecord.status)) {
      const err = new Error(
        `Cannot execute recommendation ${recRecord.recommendationKey} because it was ${recRecord.status}`
      );
      err.status = 409;
      throw err;
    }

    if (
      recommendationKey &&
      (data.transferLogs || []).some(
        (t) =>
          t.recommendationKey === recommendationKey &&
          ['Executed', 'completed'].includes(t.status)
      )
    ) {
      const err = new Error(`Duplicate transfer blocked for key ${recommendationKey}`);
      err.status = 409;
      throw err;
    }

    const sourceBatch = data.batches.find(
      (b) => (batchId && b.id === batchId) || (b.batchNumber === batchNumber && b.phcId === fromPhcId)
    );
    if (!sourceBatch) {
      const err = new Error(`Source batch ${batchNumber || batchId} at ${fromPhcId} not found`);
      err.status = 404;
      throw err;
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const expiry = new Date(sourceBatch.expiryDate);
    expiry.setHours(0, 0, 0, 0);
    const daysRemaining = Math.ceil((expiry - today) / 86400000);
    if (daysRemaining <= 0) {
      const err = new Error('Cannot transfer expired medicine batches');
      err.status = 400;
      throw err;
    }

    const availableUnreserved = sourceBatch.quantity - (sourceBatch.reservedQuantity || 0);
    if (availableUnreserved < transferQty) {
      const err = new Error(
        `Insufficient unreserved stock in batch ${sourceBatch.batchNumber} (${availableUnreserved} available)`
      );
      err.status = 400;
      throw err;
    }

    const newSourceQty = sourceBatch.quantity - transferQty;
    const destBatchNumber = `${sourceBatch.batchNumber}-TR-${toPhcId.replace('PHC-', '')}`;
    const effKey = recommendationKey || `${sourceBatch.batchNumber}::${fromPhcId}::${toPhcId}`;

    let logEntry;
    if (activeDataSource === 'supabase' && getSupabaseClient()) {
      const supabase = getSupabaseClient();
      const batchTable = await resolveTableName(supabase, 'medicine_batches', 'batches');
      if (batchTable === 'medicine_batches') {
        const { data: rpcRow, error: rpcErr } = await supabase.rpc(
          'execute_redistribution_transfer_atomic',
          {
            p_recommendation_id: recRecord?.id || recommendationId || null,
            p_recommendation_key: effKey,
            p_from_phc_id: fromPhcId,
            p_to_phc_id: toPhcId,
            p_medicine_id: medicineId,
            p_batch_id: sourceBatch.id,
            p_quantity: transferQty,
            p_reason: reason || '',
            p_actor_user_id: actorUserId,
          }
        );
        if (!rpcErr && rpcRow) {
          logEntry = mapTransferRow(rpcRow);
        } else if (rpcErr && !isMissingRelationError(rpcErr)) {
          const err = new Error(rpcErr.message);
          err.status = rpcErr.message.includes('Duplicate') ? 409 : 400;
          throw err;
        }
      }

      if (!logEntry) {
        const { error: updErr } = await supabase
          .from(batchTable)
          .update({ quantity: newSourceQty, updated_at: new Date().toISOString() })
          .eq('id', sourceBatch.id);
        if (updErr) throw updErr;

        const existingDest = data.batches.find(
          (b) => b.phcId === toPhcId && b.batchNumber === destBatchNumber
        );
        if (existingDest) {
          await supabase
            .from(batchTable)
            .update({ quantity: existingDest.quantity + transferQty, updated_at: new Date().toISOString() })
            .eq('id', existingDest.id);
        } else {
          await supabase.from(batchTable).insert({
            batch_number: destBatchNumber,
            phc_id: toPhcId,
            medicine_id: medicineId,
            quantity: transferQty,
            reserved_quantity: 0,
            manufacturing_date: sourceBatch.manufacturingDate,
            expiry_date: sourceBatch.expiryDate,
          });
        }

        if (recRecord?.id) {
          await supabase
            .from('redistribution_recommendations')
            .update({ status: 'executed', updated_at: new Date().toISOString() })
            .eq('id', recRecord.id);
        }

        logEntry = await recordTransferLog({
          recommendationId: recRecord?.id || recommendationId || null,
          recommendationKey: effKey,
          fromPhcId,
          toPhcId,
          medicineId,
          sourceBatchId: sourceBatch.id,
          batchNumber: sourceBatch.batchNumber,
          quantity: transferQty,
          status: 'Executed',
          reason,
          actorUserId,
        });
      }
    } else {
      const liveBatch = demoStore.batches.find((b) => b.id === sourceBatch.id);
      liveBatch.quantity = newSourceQty;
      const existingDest = demoStore.batches.find(
        (b) => b.phcId === toPhcId && b.batchNumber === destBatchNumber
      );
      if (existingDest) {
        existingDest.quantity += transferQty;
      } else {
        demoStore.batches.push({
          id: `b-${crypto.randomUUID().slice(0, 8)}`,
          batchNumber: destBatchNumber,
          phcId: toPhcId,
          medicineId,
          quantity: transferQty,
          reservedQuantity: 0,
          manufacturingDate: sourceBatch.manufacturingDate,
          expiryDate: sourceBatch.expiryDate,
        });
      }

      if (!Array.isArray(demoStore.redistributionRecommendations)) {
        demoStore.redistributionRecommendations = [];
      }
      const rIdx = demoStore.redistributionRecommendations.findIndex(
        (r) => r.id === recRecord?.id || r.recommendationKey === effKey
      );
      if (rIdx >= 0) {
        demoStore.redistributionRecommendations[rIdx].status = 'executed';
        demoStore.redistributionRecommendations[rIdx].updatedAt = new Date().toISOString();
      }

      logEntry = await recordTransferLog({
        recommendationId: recRecord?.id || recommendationId || null,
        recommendationKey: effKey,
        fromPhcId,
        toPhcId,
        medicineId,
        sourceBatchId: sourceBatch.id,
        batchNumber: sourceBatch.batchNumber,
        quantity: transferQty,
        status: 'Executed',
        reason,
        actorUserId,
      });
    }

    const medName = data.medicines.find((m) => m.id === medicineId)?.name || medicineId;
    await createNotification({
      recipientPhcId: fromPhcId,
      senderPhcId: toPhcId,
      title: `Stock Transfer Dispatched: ${medName}`,
      message: `${transferQty} units from batch ${sourceBatch.batchNumber} transferred from ${fromPhcId} to ${toPhcId}.`,
      notificationType: 'REDISTRIBUTION_COMPLETED',
    });
    await createNotification({
      recipientPhcId: toPhcId,
      senderPhcId: fromPhcId,
      title: `Incoming Stock Credited: ${medName}`,
      message: `${transferQty} units from batch ${sourceBatch.batchNumber} credited to ${toPhcId} from ${fromPhcId}.`,
      notificationType: 'REDISTRIBUTION_COMPLETED',
    });

    return logEntry;
  });
}

export async function dismissRedistributionRecommendation({
  recommendationId = null,
  recommendationKey,
  fromPhcId,
  toPhcId,
  medicineId,
  batchNumber,
  quantity,
  reason = 'Dismissed by administrator',
  actorUserId = null,
}) {
  if (activeDataSource === 'supabase' && getSupabaseClient() && recommendationKey) {
    await getSupabaseClient()
      .from('redistribution_recommendations')
      .update({ status: 'dismissed', updated_at: new Date().toISOString() })
      .eq('recommendation_key', recommendationKey);
  } else if (recommendationKey && Array.isArray(demoStore.redistributionRecommendations)) {
    const rIdx = demoStore.redistributionRecommendations.findIndex(
      (r) => r.id === recommendationId || r.recommendationKey === recommendationKey
    );
    if (rIdx >= 0) {
      demoStore.redistributionRecommendations[rIdx].status = 'dismissed';
      demoStore.redistributionRecommendations[rIdx].updatedAt = new Date().toISOString();
    }
  }

  return recordTransferLog({
    recommendationId,
    recommendationKey,
    fromPhcId,
    toPhcId,
    medicineId,
    batchNumber,
    quantity: Number(quantity) || 1,
    status: 'Dismissed',
    reason,
    actorUserId,
  });
}
