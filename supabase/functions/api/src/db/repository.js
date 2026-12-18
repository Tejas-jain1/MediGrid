import { getSupabaseClient } from './supabase.js';
import { hasSupabaseConfig } from '../config/env.js';
import { emitNotificationEvent } from './notificationBus.js';

function requireSupabase() {
  const client = getSupabaseClient();
  if (!client) {
    const err = new Error('Supabase PostgreSQL is not configured in Edge Function environment.');
    err.status = 503;
    throw err;
  }
  return client;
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

function mapAdminAuditRow(row) {
  return {
    id: row.id,
    adminUserId: row.admin_user_id,
    targetUserId: row.target_user_id,
    action: row.action,
    details: row.details || {},
    createdAt: row.created_at,
  };
}

export async function getAllData() {
  const supabase = requireSupabase();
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
    adminAuditRes,
    redRecRes,
    alertsRes,
    forecastsRes,
  ] = await Promise.all([
    supabase.from('phcs').select('*').order('id'),
    supabase.from('medicines').select('*').order('id'),
    supabase.from('medicine_batches').select('*').order('expiry_date'),
    supabase.from('consumption_history').select('*').order('log_date', { ascending: true }),
    supabase.from('redistribution_transfers').select('*').order('created_at', { ascending: false }),
    supabase.from('profiles').select('*').order('created_at', { ascending: false }),
    supabase.from('medicine_requirements').select('*').order('created_at', { ascending: false }),
    supabase.from('surplus_offers').select('*').order('created_at', { ascending: false }),
    supabase.from('medicine_matches').select('*').order('created_at', { ascending: false }),
    supabase.from('exchange_connections').select('*').order('created_at', { ascending: false }),
    supabase.from('notifications').select('*').order('created_at', { ascending: false }),
    supabase.from('audit_logs').select('*').order('created_at', { ascending: false }).limit(200),
    supabase.from('admin_audit_logs').select('*').order('created_at', { ascending: false }).limit(200),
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
    adminAuditLogs: adminAuditRes.error ? [] : (adminAuditRes.data || []).map(mapAdminAuditRow),
    redistributionRecommendations: redRecRes.error
      ? []
      : (redRecRes.data || []).map(mapRecommendationRow),
    inventoryAlerts: alertsRes.error ? [] : alertsRes.data || [],
    storedForecasts: forecastsRes.error ? [] : forecastsRes.data || [],
    dataSource: 'supabase',
    isDemoData: false,
  };
}

export function getDataSourceStatus() {
  return {
    dataSource: 'supabase',
    isDemoData: false,
    supabaseConfigured: hasSupabaseConfig,
    storageMode: 'supabase_postgres',
  };
}

export function resetDemoData() {
  const err = new Error('Cannot reset synthetic demo data when connected to live Supabase');
  err.status = 400;
  throw err;
}

export async function findUserByEmail(email) {
  const cleanEmail = String(email || '').trim().toLowerCase();
  const { data, error } = await requireSupabase()
    .from('profiles')
    .select('*')
    .ilike('email', cleanEmail)
    .maybeSingle();
  if (error) throw error;
  return data ? mapProfileRow(data) : null;
}

export async function findUserById(id) {
  const { data, error } = await requireSupabase()
    .from('profiles')
    .select('*')
    .eq('id', id)
    .maybeSingle();
  if (error) throw error;
  return data ? mapProfileRow(data) : null;
}

export async function createUserProfile(profile) {
  const supabase = requireSupabase();
  const approvalStatus = String(profile.approvalStatus || profile.verificationStatus || 'pending').toLowerCase();
  const role = String(profile.role || 'phc_staff').toLowerCase();
  const requestedRole = String(profile.requestedRole || role).toLowerCase();
  const userObj = {
    id: profile.id || crypto.randomUUID(),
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
    approvedBy: profile.approvedBy || null,
    approvedAt: profile.approvedAt || null,
    rejectionReason: profile.rejectionReason || '',
  };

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

export async function updateUserProfile(userId, updates) {
  const nowIso = new Date().toISOString();
  const nextStatus =
    updates.approvalStatus !== undefined
      ? String(updates.approvalStatus).toLowerCase()
      : updates.verificationStatus !== undefined
        ? String(updates.verificationStatus).toLowerCase()
        : undefined;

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

  const { data, error } = await requireSupabase()
    .from('profiles')
    .update(patch)
    .eq('id', userId)
    .select()
    .single();
  if (error) throw error;
  return mapProfileRow(data);
}

export async function addAdminAuditLog({ adminUserId, targetUserId, action, details = {} }) {
  const { data, error } = await requireSupabase()
    .from('admin_audit_logs')
    .insert({
      admin_user_id: adminUserId,
      target_user_id: targetUserId,
      action,
      details,
    })
    .select()
    .single();
  if (error) throw error;
  return mapAdminAuditRow(data);
}

export async function recordUserApprovalAction({ targetUserId, reviewerUserId, action, reason }) {
  await requireSupabase().from('user_approvals').insert({
    target_user_id: targetUserId,
    reviewer_user_id: reviewerUserId,
    action,
    reason: reason || '',
  });
}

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

  const { data, error } = await requireSupabase()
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

export async function updatePhc(id, updates) {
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

  const { data, error } = await requireSupabase()
    .from('phcs')
    .update(patch)
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return mapPhcRow(data);
}

export async function deletePhc(id) {
  const { data, error } = await requireSupabase()
    .from('phcs')
    .delete()
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return mapPhcRow(data);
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

  const { data, error } = await requireSupabase()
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

export async function updateMedicine(id, updates) {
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

  const { data, error } = await requireSupabase()
    .from('medicines')
    .update(patch)
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return mapMedicineRow(data);
}

export async function deleteMedicine(id) {
  const { data, error } = await requireSupabase()
    .from('medicines')
    .delete()
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return mapMedicineRow(data);
}

export async function createBatch(payload) {
  const quantity = Number(payload.quantity);
  if (Number.isNaN(quantity) || quantity < 0) {
    const err = new Error('Batch quantity cannot be negative');
    err.status = 400;
    throw err;
  }
  if (new Date(payload.expiryDate) < new Date(payload.manufacturingDate)) {
    const err = new Error('Expiry date cannot precede manufacturing date');
    err.status = 400;
    throw err;
  }

  const { data, error } = await requireSupabase()
    .from('medicine_batches')
    .insert({
      id: crypto.randomUUID(),
      batch_number: payload.batchNumber.trim(),
      phc_id: payload.phcId,
      medicine_id: payload.medicineId,
      quantity,
      reserved_quantity: 0,
      manufacturing_date: payload.manufacturingDate,
      expiry_date: payload.expiryDate,
    })
    .select()
    .single();
  if (error) throw error;
  return mapBatchRow(data);
}

export async function updateBatch(id, updates) {
  if (updates.quantity !== undefined && Number(updates.quantity) < 0) {
    const err = new Error('Batch quantity cannot be negative');
    err.status = 400;
    throw err;
  }
  const supabase = requireSupabase();

  if (updates.delta !== undefined && Number(updates.delta) !== 0) {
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

  const patch = { updated_at: new Date().toISOString() };
  if (updates.quantity !== undefined) patch.quantity = Number(updates.quantity);
  if (updates.reservedQuantity !== undefined) {
    patch.reserved_quantity = Math.max(0, Number(updates.reservedQuantity));
  }
  if (updates.expiryDate !== undefined) patch.expiry_date = updates.expiryDate;
  if (updates.manufacturingDate !== undefined) patch.manufacturing_date = updates.manufacturingDate;
  if (updates.phcId !== undefined) patch.phc_id = updates.phcId;

  const { data, error } = await supabase
    .from('medicine_batches')
    .update(patch)
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return mapBatchRow(data);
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

  const { data, error } = await requireSupabase()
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

export async function syncComputedRecommendations(recommendations = []) {
  if (!Array.isArray(recommendations) || recommendations.length === 0) return;
  const supabase = requireSupabase();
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
  const supabase = requireSupabase();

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
  const { data, error } = await requireSupabase()
    .from('redistribution_transfers')
    .insert({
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
    })
    .select()
    .single();
  if (error) throw error;
  return mapTransferRow(data);
}

export async function createRequirementRecord(reqData) {
  const id = reqData.id || `REQ-${new Date().getFullYear()}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`;
  const { data, error } = await requireSupabase()
    .from('medicine_requirements')
    .insert({
      id,
      phc_id: reqData.phcId,
      phc_name: reqData.phcName,
      district: reqData.district,
      created_by: reqData.createdBy,
      medicine_id: reqData.medicineId,
      medicine_name: reqData.medicineName,
      generic_name: reqData.genericName,
      strength: reqData.strength,
      dosage_form: reqData.dosageForm,
      required_quantity: reqData.requiredQuantity,
      fulfilled_quantity: 0,
      unit: reqData.unit,
      current_stock: reqData.currentStock,
      min_required_stock: reqData.minRequiredStock,
      required_by_date: reqData.requiredByDate,
      priority: reqData.priority,
      reason: reqData.reason,
      notes: reqData.notes,
      status: reqData.status,
    })
    .select()
    .single();
  if (error) throw error;
  return mapRequirementRow(data);
}

export async function updateRequirementRecord(id, updates) {
  const patch = { updated_at: new Date().toISOString() };
  if (updates.status !== undefined) patch.status = updates.status;
  if (updates.fulfilledQuantity !== undefined) patch.fulfilled_quantity = updates.fulfilledQuantity;
  if (updates.requiredQuantity !== undefined) patch.required_quantity = updates.requiredQuantity;
  if (updates.priority !== undefined) patch.priority = updates.priority;
  if (updates.requiredByDate !== undefined) patch.required_by_date = updates.requiredByDate;
  if (updates.reason !== undefined) patch.reason = updates.reason;
  if (updates.notes !== undefined) patch.notes = updates.notes;

  const { data, error } = await requireSupabase()
    .from('medicine_requirements')
    .update(patch)
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return mapRequirementRow(data);
}

export async function createSurplusOfferRecord(offerData) {
  const id = offerData.id || `OFR-${new Date().getFullYear()}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`;
  const { data, error } = await requireSupabase()
    .from('surplus_offers')
    .insert({
      id,
      phc_id: offerData.phcId,
      phc_name: offerData.phcName,
      district: offerData.district,
      created_by: offerData.createdBy,
      medicine_id: offerData.medicineId,
      medicine_name: offerData.medicineName,
      generic_name: offerData.genericName,
      strength: offerData.strength,
      dosage_form: offerData.dosageForm,
      surplus_quantity: offerData.surplusQuantity,
      reserved_quantity: 0,
      unit: offerData.unit,
      batch_id: offerData.batchId,
      batch_number: offerData.batchNumber,
      manufacturing_date: offerData.manufacturingDate,
      expiry_date: offerData.expiryDate,
      min_stock_retain: offerData.minStockRetain,
      offer_valid_until: offerData.offerValidUntil,
      priority: offerData.priority,
      notes: offerData.notes,
      status: offerData.status,
    })
    .select()
    .single();
  if (error) throw error;
  return mapOfferRow(data);
}

export async function updateSurplusOfferRecord(id, updates) {
  const patch = { updated_at: new Date().toISOString() };
  if (updates.status !== undefined) patch.status = updates.status;
  if (updates.reservedQuantity !== undefined) patch.reserved_quantity = updates.reservedQuantity;
  if (updates.surplusQuantity !== undefined) patch.surplus_quantity = updates.surplusQuantity;
  if (updates.offerValidUntil !== undefined) patch.offer_valid_until = updates.offerValidUntil;
  if (updates.priority !== undefined) patch.priority = updates.priority;
  if (updates.notes !== undefined) patch.notes = updates.notes;

  const { data, error } = await requireSupabase()
    .from('surplus_offers')
    .update(patch)
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return mapOfferRow(data);
}

export async function upsertMatchRecord(matchData) {
  const supabase = requireSupabase();
  const { data: existing } = await supabase
    .from('medicine_matches')
    .select('*')
    .eq('requirement_id', matchData.requirementId)
    .eq('offer_id', matchData.offerId)
    .maybeSingle();

  if (existing) {
    const { data, error } = await supabase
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
  const { data, error } = await supabase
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

export async function updateMatchRecord(id, updates) {
  const { data, error } = await requireSupabase()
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

export async function createExchangeRecord(exchangeData) {
  const id = `EXC-${new Date().getFullYear()}-${crypto.randomUUID().slice(0, 4).toUpperCase()}`;
  const { data, error } = await requireSupabase()
    .from('exchange_connections')
    .insert({
      id,
      match_id: exchangeData.matchId,
      requirement_id: exchangeData.requirementId,
      offer_id: exchangeData.offerId,
      buyer_phc_id: exchangeData.buyerPhcId,
      seller_phc_id: exchangeData.sellerPhcId,
      medicine_id: exchangeData.medicineId,
      batch_id: exchangeData.batchId,
      batch_number: exchangeData.batchNumber,
      requested_quantity: exchangeData.requestedQuantity,
      offered_quantity: exchangeData.offeredQuantity,
      reserved_quantity: exchangeData.reservedQuantity || 0,
      requires_district_approval: Boolean(exchangeData.requiresDistrictApproval),
      status: exchangeData.status,
      requested_by: exchangeData.requestedBy,
    })
    .select()
    .single();
  if (error) throw error;
  return mapExchangeRow(data);
}

export async function updateExchangeRecord(id, updates) {
  const patch = { updated_at: new Date().toISOString() };
  if (updates.status !== undefined) patch.status = updates.status;
  if (updates.reservedQuantity !== undefined) patch.reserved_quantity = updates.reservedQuantity;
  if (updates.requiresDistrictApproval !== undefined) patch.requires_district_approval = updates.requiresDistrictApproval;
  if (updates.approvedBy !== undefined) patch.approved_by = updates.approvedBy;
  if (updates.dispatchedAt !== undefined) patch.dispatched_at = updates.dispatchedAt;
  if (updates.receivedAt !== undefined) patch.received_at = updates.receivedAt;
  if (updates.completedAt !== undefined) patch.completed_at = updates.completedAt;
  if (updates.rejectionReason !== undefined) patch.rejection_reason = updates.rejectionReason;

  const { data, error } = await requireSupabase()
    .from('exchange_connections')
    .update(patch)
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return mapExchangeRow(data);
}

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
  const { data, error } = await requireSupabase()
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

export async function markNotificationRead(id, user) {
  const supabase = requireSupabase();
  const { data: existing, error: fetchErr } = await supabase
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

  const { data, error } = await supabase
    .from('notifications')
    .update({ is_read: true })
    .eq('id', id)
    .select()
    .single();
  if (error) throw error;
  return mapNotificationRow(data);
}

export async function markAllNotificationsRead(user) {
  const isSuperAdmin = String(user.role || '').toLowerCase() === 'super_admin';
  const filter = isSuperAdmin
    ? `recipient_user_id.eq.${user.id},recipient_phc_id.eq.${user.phcId},recipient_user_id.is.null`
    : `recipient_user_id.eq.${user.id},recipient_phc_id.eq.${user.phcId}`;
  const { error } = await requireSupabase()
    .from('notifications')
    .update({ is_read: true })
    .or(filter);
  if (error) throw error;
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
  const { data, error } = await requireSupabase()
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
  return {
    id: crypto.randomUUID(),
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
}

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

  const data = await getAllData();
  const recRecord = (data.redistributionRecommendations || []).find(
    (r) =>
      (recommendationId && r.id === recommendationId) ||
      (recommendationKey && r.recommendationKey === recommendationKey)
  );
  const sourceBatch = data.batches.find(
    (b) => (batchId && b.id === batchId) || (b.batchNumber === batchNumber && b.phcId === fromPhcId)
  );
  if (!sourceBatch) {
    const err = new Error(`Source batch ${batchNumber || batchId} at ${fromPhcId} not found`);
    err.status = 404;
    throw err;
  }

  const effKey = recommendationKey || `${sourceBatch.batchNumber}::${fromPhcId}::${toPhcId}`;
  const { data: rpcRow, error: rpcErr } = await requireSupabase().rpc(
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
  if (rpcErr) {
    const err = new Error(rpcErr.message);
    err.status = rpcErr.message.includes('Duplicate') ? 409 : 400;
    throw err;
  }

  const logEntry = mapTransferRow(rpcRow);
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
  if (recommendationKey) {
    await requireSupabase()
      .from('redistribution_recommendations')
      .update({ status: 'dismissed', updated_at: new Date().toISOString() })
      .eq('recommendation_key', recommendationKey);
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
