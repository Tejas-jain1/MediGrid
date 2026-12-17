import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { hasSupabaseConfig } from '../config/env.js';
import { getSupabaseClient } from './supabase.js';
import { createSeedData } from './seedData.js';
import { emitNotificationEvent } from './notificationBus.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const STORE_DIR = process.env.VERCEL
  ? path.join(os.tmpdir(), 'medigrid-data')
  : path.resolve(__dirname, '../../data');
const STORE_FILE = path.join(STORE_DIR, 'medigrid-store.json');

let activeDataSource = hasSupabaseConfig ? 'supabase' : 'synthetic_demo';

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

function loadOrCreateDemoStore() {
  try {
    if (fs.existsSync(STORE_FILE)) {
      const raw = fs.readFileSync(STORE_FILE, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.phcs) && Array.isArray(parsed.users)) {
        const seeded = createSeedData();
        const store = {
          requirements: [],
          surplusOffers: [],
          matches: [],
          exchanges: [],
          notifications: [],
          userApprovals: [],
          adminAuditLogs: [],
          auditLogs: [],
          transferLogs: [],
          ...parsed,
        };
        store.users = store.users.map(normalizeStoredUser);
        // Ensure demo Super Admin exists idempotently without duplicating users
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
    console.warn('[MediGrid] Failed to read persisted store, re-seeding:', err.message);
  }
  const seeded = createSeedData();
  saveDemoStore(seeded);
  return seeded;
}

function saveDemoStore(store) {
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
    phcId: row.phc_id,
    medicineId: row.medicine_id,
    logDate: row.log_date,
    unitsConsumed: Number(row.units_consumed),
  };
}

function mapTransferRow(row) {
  return {
    id: row.id,
    recommendationKey: row.recommendation_key,
    fromPhcId: row.from_phc_id,
    toPhcId: row.to_phc_id,
    medicineId: row.medicine_id,
    batchNumber: row.batch_number,
    quantity: Number(row.quantity),
    status: row.status,
    reason: row.reason || '',
    actorUserId: row.actor_user_id || null,
    createdAt: row.created_at,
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
  ] = await Promise.all([
    supabase.from('phcs').select('*').order('id'),
    supabase.from('medicines').select('*').order('id'),
    supabase.from('batches').select('*').order('expiry_date'),
    supabase.from('consumption_history').select('*').order('log_date', { ascending: true }),
    supabase.from('transfer_logs').select('*').order('created_at', { ascending: false }),
    supabase.from('profiles').select('*').order('created_at', { ascending: false }),
    supabase.from('medicine_requirements').select('*').order('created_at', { ascending: false }),
    supabase.from('surplus_offers').select('*').order('created_at', { ascending: false }),
    supabase.from('medicine_matches').select('*').order('created_at', { ascending: false }),
    supabase.from('exchange_connections').select('*').order('created_at', { ascending: false }),
    supabase.from('notifications').select('*').order('created_at', { ascending: false }),
    supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(200),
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
  };
}

export async function getAllData() {
  if (hasSupabaseConfig && getSupabaseClient()) {
    try {
      const data = await fetchAllFromSupabase();
      activeDataSource = 'supabase';
      return { ...data, dataSource: 'supabase' };
    } catch (err) {
      console.warn('[MediGrid] Supabase query failed, using demo store:', err.message);
      activeDataSource = 'synthetic_demo';
    }
  } else {
    activeDataSource = 'synthetic_demo';
  }

  return {
    ...demoStore,
    dataSource: activeDataSource,
  };
}

export function getDataSourceStatus() {
  return {
    dataSource: activeDataSource,
    isDemoData: activeDataSource === 'synthetic_demo',
    supabaseConfigured: hasSupabaseConfig,
  };
}

export function resetDemoData() {
  demoStore = createSeedData();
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
// MEDICINES & BATCHES
// =========================================================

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

export async function createBatch(payload) {
  const newBatch = {
    id: `b-${crypto.randomUUID().slice(0, 8)}`,
    batchNumber: payload.batchNumber.trim(),
    phcId: payload.phcId,
    medicineId: payload.medicineId,
    quantity: Number(payload.quantity),
    reservedQuantity: 0,
    manufacturingDate: payload.manufacturingDate,
    expiryDate: payload.expiryDate,
  };

  if (newBatch.quantity < 0) {
    throw new Error('Batch quantity cannot be negative');
  }

  if (activeDataSource === 'supabase' && getSupabaseClient()) {
    const { data, error } = await getSupabaseClient()
      .from('batches')
      .insert({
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

  if (demoStore.batches.some((b) => b.batchNumber.toLowerCase() === newBatch.batchNumber.toLowerCase())) {
    throw new Error(`Batch number ${newBatch.batchNumber} already exists`);
  }
  demoStore.batches.push(newBatch);
  saveDemoStore(demoStore);
  return newBatch;
}

export async function updateBatch(id, updates) {
  if (activeDataSource === 'supabase' && getSupabaseClient()) {
    const patch = {};
    if (updates.quantity !== undefined) patch.quantity = Math.max(0, Number(updates.quantity));
    if (updates.reservedQuantity !== undefined) patch.reserved_quantity = Math.max(0, Number(updates.reservedQuantity));
    if (updates.expiryDate !== undefined) patch.expiry_date = updates.expiryDate;
    if (updates.manufacturingDate !== undefined) patch.manufacturing_date = updates.manufacturingDate;
    if (updates.phcId !== undefined) patch.phc_id = updates.phcId;
    patch.updated_at = new Date().toISOString();

    const { data, error } = await getSupabaseClient()
      .from('batches')
      .update(patch)
      .eq('id', id)
      .select()
      .single();
    if (error) throw error;
    return mapBatchRow(data);
  }

  const idx = demoStore.batches.findIndex((b) => b.id === id);
  if (idx === -1) throw new Error(`Batch ${id} not found`);
  const nextQty =
    updates.quantity !== undefined ? Math.max(0, Number(updates.quantity)) : demoStore.batches[idx].quantity;
  const nextReserved =
    updates.reservedQuantity !== undefined
      ? Math.max(0, Number(updates.reservedQuantity))
      : demoStore.batches[idx].reservedQuantity || 0;
  if (nextReserved > nextQty) {
    throw new Error('Cannot set batch quantity below currently reserved exchange stock');
  }
  demoStore.batches[idx] = {
    ...demoStore.batches[idx],
    ...updates,
    quantity: nextQty,
    reservedQuantity: nextReserved,
  };
  saveDemoStore(demoStore);
  return demoStore.batches[idx];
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
  if (activeDataSource === 'supabase' && getSupabaseClient()) {
    const { error } = await getSupabaseClient()
      .from('notifications')
      .update({ is_read: true })
      .or(`recipient_user_id.eq.${user.id},recipient_phc_id.eq.${user.phcId}`);
    if (error) throw error;
    return { ok: true };
  }

  for (const n of demoStore.notifications) {
    if (n.recipientUserId === user.id || n.recipientPhcId === user.phcId) {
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
// LEGACY REDISTRIBUTION EXECUTION (PRESERVED & SECURED)
// =========================================================

export async function executeRedistributionTransfer({
  recommendationKey,
  fromPhcId,
  toPhcId,
  medicineId,
  batchId,
  batchNumber,
  quantity,
  reason,
  actorUserId = null,
}) {
  const transferQty = Number(quantity);
  if (!transferQty || transferQty <= 0) {
    throw new Error('Transfer quantity must be positive');
  }

  const data = await getAllData();
  const sourceBatch = data.batches.find(
    (b) => (batchId && b.id === batchId) || (b.batchNumber === batchNumber && b.phcId === fromPhcId)
  );
  if (!sourceBatch) {
    throw new Error(`Source batch ${batchNumber} at ${fromPhcId} not found`);
  }

  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const expiry = new Date(sourceBatch.expiryDate);
  expiry.setHours(0, 0, 0, 0);
  const daysRemaining = Math.ceil((expiry - today) / 86400000);
  if (daysRemaining <= 0) {
    throw new Error('Cannot transfer expired medicine batches');
  }

  const availableUnreserved = sourceBatch.quantity - (sourceBatch.reservedQuantity || 0);
  if (availableUnreserved < transferQty) {
    throw new Error(
      `Insufficient unreserved stock in batch ${sourceBatch.batchNumber} (${availableUnreserved} available)`
    );
  }

  const newSourceQty = sourceBatch.quantity - transferQty;
  const destBatchNumber = `${sourceBatch.batchNumber}-TR-${toPhcId.replace('PHC-', '')}`;

  if (activeDataSource === 'supabase' && getSupabaseClient()) {
    const supabase = getSupabaseClient();
    const { error: updErr } = await supabase
      .from('batches')
      .update({ quantity: newSourceQty, updated_at: new Date().toISOString() })
      .eq('id', sourceBatch.id);
    if (updErr) throw updErr;

    const existingDest = data.batches.find(
      (b) => b.phcId === toPhcId && b.batchNumber === destBatchNumber
    );
    if (existingDest) {
      await supabase
        .from('batches')
        .update({ quantity: existingDest.quantity + transferQty, updated_at: new Date().toISOString() })
        .eq('id', existingDest.id);
    } else {
      await supabase.from('batches').insert({
        batch_number: destBatchNumber,
        phc_id: toPhcId,
        medicine_id: medicineId,
        quantity: transferQty,
        reserved_quantity: 0,
        manufacturing_date: sourceBatch.manufacturingDate,
        expiry_date: sourceBatch.expiryDate,
      });
    }

    const { data: logRow, error: logErr } = await supabase
      .from('transfer_logs')
      .insert({
        recommendation_key: recommendationKey,
        from_phc_id: fromPhcId,
        to_phc_id: toPhcId,
        medicine_id: medicineId,
        batch_number: sourceBatch.batchNumber,
        quantity: transferQty,
        status: 'Executed',
        reason,
        actor_user_id: actorUserId,
      })
      .select()
      .single();
    if (logErr) throw logErr;
    return mapTransferRow(logRow);
  }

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

  const logEntry = {
    id: `tr-${crypto.randomUUID().slice(0, 8)}`,
    recommendationKey,
    fromPhcId,
    toPhcId,
    medicineId,
    batchNumber: sourceBatch.batchNumber,
    quantity: transferQty,
    status: 'Executed',
    reason,
    actorUserId,
    createdAt: new Date().toISOString(),
  };
  demoStore.transferLogs.unshift(logEntry);
  saveDemoStore(demoStore);
  return logEntry;
}

export async function dismissRedistributionRecommendation({
  recommendationKey,
  fromPhcId,
  toPhcId,
  medicineId,
  batchNumber,
  quantity,
  reason,
  actorUserId = null,
}) {
  if (activeDataSource === 'supabase' && getSupabaseClient()) {
    const { data, error } = await getSupabaseClient()
      .from('transfer_logs')
      .insert({
        recommendation_key: recommendationKey,
        from_phc_id: fromPhcId,
        to_phc_id: toPhcId,
        medicine_id: medicineId,
        batch_number: batchNumber,
        quantity: Number(quantity) || 1,
        status: 'Dismissed',
        reason,
        actor_user_id: actorUserId,
      })
      .select()
      .single();
    if (error) throw error;
    return mapTransferRow(data);
  }

  const logEntry = {
    id: `tr-${crypto.randomUUID().slice(0, 8)}`,
    recommendationKey,
    fromPhcId,
    toPhcId,
    medicineId,
    batchNumber,
    quantity: Number(quantity) || 1,
    status: 'Dismissed',
    reason,
    actorUserId,
    createdAt: new Date().toISOString(),
  };
  demoStore.transferLogs.unshift(logEntry);
  saveDemoStore(demoStore);
  return logEntry;
}
