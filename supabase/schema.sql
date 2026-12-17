-- MediGrid 2.0 Supabase PostgreSQL Schema
-- Safe, idempotent migration preserving all existing MediGrid inventory, expiry,
-- forecasting, redistribution, exchange, and notification tables.

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- =========================================================
-- 1. CORE HEALTHCARE & INVENTORY TABLES
-- =========================================================

CREATE TABLE IF NOT EXISTS phcs (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  district TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'Maharashtra',
  address TEXT NOT NULL,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  contact_person TEXT NOT NULL,
  contact_phone TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  population_served INTEGER NOT NULL DEFAULT 25000,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE phcs ADD COLUMN IF NOT EXISTS state TEXT NOT NULL DEFAULT 'Maharashtra';

CREATE TABLE IF NOT EXISTS medicines (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  generic_name TEXT NOT NULL,
  strength TEXT NOT NULL DEFAULT '500 mg',
  dosage_form TEXT NOT NULL DEFAULT 'Tablet',
  equivalent_group TEXT,
  category TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT 'tablets',
  min_stock_threshold INTEGER NOT NULL DEFAULT 100,
  supplier TEXT NOT NULL,
  seasonal_tag TEXT DEFAULT 'General',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE medicines ADD COLUMN IF NOT EXISTS strength TEXT NOT NULL DEFAULT '500 mg';
ALTER TABLE medicines ADD COLUMN IF NOT EXISTS dosage_form TEXT NOT NULL DEFAULT 'Tablet';
ALTER TABLE medicines ADD COLUMN IF NOT EXISTS equivalent_group TEXT;

CREATE TABLE IF NOT EXISTS batches (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  batch_number TEXT NOT NULL UNIQUE,
  phc_id TEXT NOT NULL REFERENCES phcs(id) ON DELETE CASCADE,
  medicine_id TEXT NOT NULL REFERENCES medicines(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL CHECK (quantity >= 0),
  reserved_quantity INTEGER NOT NULL DEFAULT 0 CHECK (reserved_quantity >= 0),
  manufacturing_date DATE NOT NULL,
  expiry_date DATE NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_batch_reserved_lte_qty CHECK (reserved_quantity <= quantity)
);

ALTER TABLE batches ADD COLUMN IF NOT EXISTS reserved_quantity INTEGER NOT NULL DEFAULT 0;

CREATE TABLE IF NOT EXISTS consumption_history (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  phc_id TEXT NOT NULL REFERENCES phcs(id) ON DELETE CASCADE,
  medicine_id TEXT NOT NULL REFERENCES medicines(id) ON DELETE CASCADE,
  log_date DATE NOT NULL,
  units_consumed INTEGER NOT NULL CHECK (units_consumed >= 0),
  UNIQUE (phc_id, medicine_id, log_date)
);

CREATE TABLE IF NOT EXISTS transfer_logs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  recommendation_key TEXT NOT NULL,
  from_phc_id TEXT NOT NULL REFERENCES phcs(id),
  to_phc_id TEXT NOT NULL REFERENCES phcs(id),
  medicine_id TEXT NOT NULL REFERENCES medicines(id),
  batch_number TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  status TEXT NOT NULL CHECK (status IN ('Executed', 'Dismissed')),
  reason TEXT,
  actor_user_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =========================================================
-- 2. AUTHENTICATION, PROFILES & SUPER ADMIN AUDIT TABLES
-- =========================================================

CREATE TABLE IF NOT EXISTS profiles (
  id UUID PRIMARY KEY, -- References auth.users(id) when using Supabase Auth
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  mobile TEXT DEFAULT '',
  designation TEXT DEFAULT '',
  role TEXT NOT NULL DEFAULT 'phc_staff'
    CHECK (role IN ('super_admin', 'phc_admin', 'phc_staff')),
  requested_role TEXT NOT NULL DEFAULT 'phc_staff'
    CHECK (requested_role IN ('super_admin', 'phc_admin', 'phc_staff')),
  phc_id TEXT REFERENCES phcs(id),
  phc_name TEXT NOT NULL DEFAULT '',
  district TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT 'Rajasthan',
  staff_id TEXT DEFAULT '',
  approval_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (approval_status IN ('pending', 'approved', 'rejected', 'suspended')),
  approved_by UUID REFERENCES profiles(id),
  approved_at TIMESTAMPTZ,
  rejection_reason TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Safe additive columns if upgrading from an earlier MediGrid profiles table
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS requested_role TEXT NOT NULL DEFAULT 'phc_staff';
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS approval_status TEXT NOT NULL DEFAULT 'pending';
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS approved_by UUID;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ;
ALTER TABLE profiles ADD COLUMN IF NOT EXISTS rejection_reason TEXT DEFAULT '';

CREATE TABLE IF NOT EXISTS phc_users (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  phc_id TEXT NOT NULL REFERENCES phcs(id) ON DELETE CASCADE,
  role TEXT NOT NULL CHECK (role IN ('super_admin', 'phc_admin', 'phc_staff')),
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  assigned_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (user_id, phc_id)
);

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  admin_user_id UUID REFERENCES profiles(id),
  target_user_id UUID REFERENCES profiles(id),
  action TEXT NOT NULL,
  details JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_approvals (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  target_user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  reviewer_user_id UUID REFERENCES profiles(id),
  action TEXT NOT NULL CHECK (action IN ('APPROVED', 'REJECTED', 'SUSPENDED', 'REACTIVATED', 'ROLE_UPDATED')),
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =========================================================
-- 3. MEDICINE REQUIREMENTS, SURPLUS OFFERS, MATCHING & EXCHANGE
-- =========================================================

CREATE TABLE IF NOT EXISTS medicine_requirements (
  id TEXT PRIMARY KEY,
  phc_id TEXT NOT NULL REFERENCES phcs(id) ON DELETE CASCADE,
  phc_name TEXT NOT NULL,
  district TEXT NOT NULL,
  created_by UUID REFERENCES profiles(id),
  medicine_id TEXT NOT NULL REFERENCES medicines(id),
  medicine_name TEXT NOT NULL,
  generic_name TEXT NOT NULL,
  strength TEXT NOT NULL,
  dosage_form TEXT NOT NULL,
  required_quantity INTEGER NOT NULL CHECK (required_quantity > 0),
  fulfilled_quantity INTEGER NOT NULL DEFAULT 0 CHECK (fulfilled_quantity >= 0),
  unit TEXT NOT NULL,
  current_stock INTEGER NOT NULL DEFAULT 0,
  min_required_stock INTEGER NOT NULL DEFAULT 0,
  required_by_date DATE NOT NULL,
  priority TEXT NOT NULL CHECK (priority IN ('Low', 'Medium', 'High', 'Critical')),
  reason TEXT NOT NULL,
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'Open'
    CHECK (status IN ('Draft', 'Open', 'Matching Found', 'Request Sent', 'Partially Fulfilled', 'Fulfilled', 'Cancelled', 'Expired')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS surplus_offers (
  id TEXT PRIMARY KEY,
  phc_id TEXT NOT NULL REFERENCES phcs(id) ON DELETE CASCADE,
  phc_name TEXT NOT NULL,
  district TEXT NOT NULL,
  created_by UUID REFERENCES profiles(id),
  medicine_id TEXT NOT NULL REFERENCES medicines(id),
  medicine_name TEXT NOT NULL,
  generic_name TEXT NOT NULL,
  strength TEXT NOT NULL,
  dosage_form TEXT NOT NULL,
  surplus_quantity INTEGER NOT NULL CHECK (surplus_quantity > 0),
  reserved_quantity INTEGER NOT NULL DEFAULT 0 CHECK (reserved_quantity >= 0),
  unit TEXT NOT NULL,
  batch_id UUID REFERENCES batches(id),
  batch_number TEXT NOT NULL,
  manufacturing_date DATE NOT NULL,
  expiry_date DATE NOT NULL,
  min_stock_retain INTEGER NOT NULL DEFAULT 0,
  offer_valid_until DATE NOT NULL,
  priority TEXT NOT NULL CHECK (priority IN ('Low', 'Medium', 'High', 'Critical')),
  notes TEXT,
  status TEXT NOT NULL DEFAULT 'Available'
    CHECK (status IN ('Draft', 'Available', 'Partially Reserved', 'Fully Reserved', 'Transfer Pending', 'Completed', 'Cancelled', 'Expired')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_offer_reserved_lte_qty CHECK (reserved_quantity <= surplus_quantity)
);

CREATE TABLE IF NOT EXISTS medicine_matches (
  id TEXT PRIMARY KEY,
  requirement_id TEXT NOT NULL REFERENCES medicine_requirements(id) ON DELETE CASCADE,
  offer_id TEXT NOT NULL REFERENCES surplus_offers(id) ON DELETE CASCADE,
  buyer_phc_id TEXT NOT NULL REFERENCES phcs(id),
  seller_phc_id TEXT NOT NULL REFERENCES phcs(id),
  medicine_id TEXT NOT NULL REFERENCES medicines(id),
  eligible_quantity INTEGER NOT NULL CHECK (eligible_quantity > 0),
  distance_km DOUBLE PRECISION NOT NULL DEFAULT 0,
  match_score INTEGER NOT NULL DEFAULT 90,
  match_type TEXT NOT NULL DEFAULT 'Exact Identity',
  status TEXT NOT NULL DEFAULT 'MATCHED'
    CHECK (status IN ('MATCHED', 'REQUEST_SENT', 'ACCEPTED', 'REJECTED', 'CANCELLED', 'EXPIRED', 'COMPLETED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (requirement_id, offer_id)
);

CREATE TABLE IF NOT EXISTS exchange_connections (
  id TEXT PRIMARY KEY,
  match_id TEXT REFERENCES medicine_matches(id),
  requirement_id TEXT NOT NULL REFERENCES medicine_requirements(id),
  offer_id TEXT NOT NULL REFERENCES surplus_offers(id),
  buyer_phc_id TEXT NOT NULL REFERENCES phcs(id),
  seller_phc_id TEXT NOT NULL REFERENCES phcs(id),
  medicine_id TEXT NOT NULL REFERENCES medicines(id),
  batch_id UUID REFERENCES batches(id),
  batch_number TEXT NOT NULL,
  requested_quantity INTEGER NOT NULL CHECK (requested_quantity > 0),
  offered_quantity INTEGER NOT NULL CHECK (offered_quantity > 0),
  reserved_quantity INTEGER NOT NULL DEFAULT 0,
  requires_district_approval BOOLEAN NOT NULL DEFAULT FALSE,
  status TEXT NOT NULL DEFAULT 'REQUEST_SENT'
    CHECK (status IN (
      'MATCHED', 'REQUEST_SENT', 'ACCEPTED', 'APPROVAL_PENDING',
      'APPROVED', 'DISPATCHED', 'RECEIVED', 'COMPLETED',
      'REJECTED', 'CANCELLED', 'EXPIRED'
    )),
  requested_by UUID REFERENCES profiles(id),
  approved_by UUID REFERENCES profiles(id),
  dispatched_at TIMESTAMPTZ,
  received_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  rejection_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =========================================================
-- 4. REAL-TIME NOTIFICATIONS & AUDIT LOGS
-- =========================================================

CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  recipient_user_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
  recipient_phc_id TEXT REFERENCES phcs(id) ON DELETE CASCADE,
  sender_phc_id TEXT REFERENCES phcs(id),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  notification_type TEXT NOT NULL,
  related_requirement_id TEXT,
  related_offer_id TEXT,
  related_match_id TEXT,
  related_exchange_id TEXT,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  actor_user_id UUID REFERENCES profiles(id),
  actor_email TEXT,
  actor_role TEXT,
  phc_id TEXT,
  district TEXT,
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT,
  details JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Indexes
CREATE INDEX IF NOT EXISTS idx_batches_phc ON batches(phc_id);
CREATE INDEX IF NOT EXISTS idx_batches_medicine ON batches(medicine_id);
CREATE INDEX IF NOT EXISTS idx_batches_expiry ON batches(expiry_date);
CREATE INDEX IF NOT EXISTS idx_consumption_phc_med ON consumption_history(phc_id, medicine_id, log_date DESC);
CREATE INDEX IF NOT EXISTS idx_profiles_status ON profiles(approval_status, role);
CREATE INDEX IF NOT EXISTS idx_admin_audit_logs ON admin_audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_requirements_phc_status ON medicine_requirements(phc_id, status);
CREATE INDEX IF NOT EXISTS idx_offers_phc_status ON surplus_offers(phc_id, status);
CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications(recipient_user_id, is_read, created_at DESC);

-- =========================================================
-- 5. ROW LEVEL SECURITY (RLS) POLICIES
-- =========================================================

ALTER TABLE phcs ENABLE ROW LEVEL SECURITY;
ALTER TABLE medicines ENABLE ROW LEVEL SECURITY;
ALTER TABLE batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profiles_self_or_super_admin" ON profiles;
CREATE POLICY "profiles_self_or_super_admin" ON profiles
  FOR SELECT USING (
    auth.uid() = id
    OR EXISTS (
      SELECT 1 FROM profiles me
      WHERE me.id = auth.uid()
        AND me.role = 'super_admin'
        AND me.approval_status = 'approved'
    )
  );

DROP POLICY IF EXISTS "batches_own_phc_or_super_admin" ON batches;
CREATE POLICY "batches_own_phc_or_super_admin" ON batches
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM profiles me
      WHERE me.id = auth.uid()
        AND me.approval_status = 'approved'
        AND (me.role = 'super_admin' OR me.phc_id = batches.phc_id)
    )
  );

DROP POLICY IF EXISTS "admin_audit_super_admin_only" ON admin_audit_logs;
CREATE POLICY "admin_audit_super_admin_only" ON admin_audit_logs
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM profiles me
      WHERE me.id = auth.uid()
        AND me.role = 'super_admin'
        AND me.approval_status = 'approved'
    )
  );

DROP POLICY IF EXISTS "notifications_recipient_only" ON notifications;
CREATE POLICY "notifications_recipient_only" ON notifications
  FOR SELECT USING (
    recipient_user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM profiles me
      WHERE me.id = auth.uid()
        AND me.approval_status = 'approved'
        AND (me.role = 'super_admin' OR me.phc_id = notifications.recipient_phc_id)
    )
  );

-- =========================================================
-- 6. SEED DATA (PHCs & Essential Medicines)
-- =========================================================

INSERT INTO phcs (id, name, district, state, address, latitude, longitude, contact_person, contact_phone, contact_email, population_served)
VALUES
  ('PHC-JPR', 'PHC Jaipur Central', 'Jaipur', 'Rajasthan', 'Tonk Road, Bapu Nagar, Jaipur 302015', 26.8851, 75.8069, 'Dr. Aarav Rathore', '+91-141-2704101', 'phc.jaipur@medigrid.demo', 54000),
  ('PHC-AJM', 'PHC Ajmer Nodal', 'Ajmer', 'Rajasthan', 'Station Road, Civil Lines, Ajmer 305001', 26.4499, 74.6399, 'Dr. Priya Shekhawat', '+91-145-2628202', 'phc.ajmer@medigrid.demo', 42000),
  ('PHC-001', 'Shivajinagar Urban PHC', 'Pune Central', 'Maharashtra', 'JM Road, Shivajinagar, Pune 411005', 18.5308, 73.8475, 'Dr. Ananya Deshmukh', '+91-20-25531101', 'phc.shivajinagar@medigrid.demo', 48000),
  ('PHC-002', 'Hinjewadi Rural Health Centre', 'Pune West', 'Maharashtra', 'Phase 2 Road, Hinjewadi, Pune 411057', 18.5913, 73.7389, 'Dr. Rajesh Kulkarni', '+91-20-22931402', 'phc.hinjewadi@medigrid.demo', 36500),
  ('PHC-003', 'Hadapsar Community PHC', 'Pune East', 'Maharashtra', 'Solapur Highway, Hadapsar, Pune 411028', 18.5089, 73.9260, 'Dr. Meera Joshi', '+91-20-26871903', 'phc.hadapsar@medigrid.demo', 52000),
  ('PHC-004', 'Wagholi Nodal PHC', 'Pune Northeast', 'Maharashtra', 'Nagar Road, Wagholi, Pune 412207', 18.5808, 73.9787, 'Dr. Vikram Patil', '+91-20-27051204', 'phc.wagholi@medigrid.demo', 31000),
  ('PHC-005', 'Khadakwasla Peripheral PHC', 'Pune South', 'Maharashtra', 'Sinhagad Road, Khadakwasla, Pune 411024', 18.4422, 73.7745, 'Dr. Snehalata More', '+91-20-24391805', 'phc.khadakwasla@medigrid.demo', 22500),
  ('PHC-006', 'Chakan Industrial PHC', 'Pune North', 'Maharashtra', 'Nashik Highway, Chakan, Pune 410501', 18.7606, 73.8636, 'Dr. Arvind Gokhale', '+91-2135-249106', 'phc.chakan@medigrid.demo', 41000)
ON CONFLICT (id) DO NOTHING;

INSERT INTO medicines (id, name, generic_name, strength, dosage_form, equivalent_group, category, unit, min_stock_threshold, supplier, seasonal_tag)
VALUES
  ('MED-101', 'Paracetamol 500mg', 'Acetaminophen', '500 mg', 'Tablet', 'ACETAMINOPHEN_500_TAB', 'Antipyretic & Analgesic', 'tablets', 250, 'Jan Aushadhi Central Depot', 'Dengue / Viral Surge'),
  ('MED-102', 'ORS Sachets (WHO Formula)', 'Oral Rehydration Salts', '20.5 g', 'Powder Sachet', 'WHO_ORS_20_5G', 'Hydration & Electrolytes', 'sachets', 250, 'Maharashtra Medical Supplies Corp', 'Dengue / Monsoon Surge'),
  ('MED-103', 'Artemether-Lumefantrine 20/120mg', 'Artemether + Lumefantrine', '20/120 mg', 'Tablet', 'ART_LUM_20_120_TAB', 'Antimalarial', 'tablets', 180, 'National Vector Control Supply', 'Malaria Surge'),
  ('MED-104', 'Amoxicillin 500mg', 'Amoxicillin Trihydrate', '500 mg', 'Capsule', 'AMOX_500_CAP', 'Antibiotic', 'capsules', 200, 'Cipla Public Health Division', 'Respiratory / Monsoon'),
  ('MED-105', 'Doxycycline 100mg', 'Doxycycline Hyclate', '100 mg', 'Capsule', 'DOXY_100_CAP', 'Antibiotic', 'capsules', 150, 'HLL Lifecare Ltd', 'Leptospirosis / Monsoon'),
  ('MED-106', 'Chloroquine Phosphate 250mg', 'Chloroquine', '250 mg', 'Tablet', 'CHQ_250_TAB', 'Antimalarial', 'tablets', 160, 'National Vector Control Supply', 'Malaria Surge'),
  ('MED-107', 'Azithromycin 500mg', 'Azithromycin', '500 mg', 'Tablet', 'AZM_500_TAB', 'Antibiotic', 'tablets', 140, 'Jan Aushadhi Central Depot', 'General'),
  ('MED-108', 'Metformin 500mg', 'Metformin HCl', '500 mg', 'Tablet', 'MET_500_TAB', 'Chronic Care (Diabetes)', 'tablets', 220, 'State NCD Drug Warehouse', 'General'),
  ('MED-109', 'Paracetamol 650mg', 'Acetaminophen', '650 mg', 'Tablet', 'ACETAMINOPHEN_650_TAB', 'Antipyretic & Analgesic', 'tablets', 180, 'Jan Aushadhi Central Depot', 'Dengue / Viral Surge')
ON CONFLICT (id) DO NOTHING;
