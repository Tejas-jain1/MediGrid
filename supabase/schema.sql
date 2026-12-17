-- MediGrid Production Relational PostgreSQL Migration (001_production_schema.sql)
-- Covers all 11 core tables + MediGrid 2.0 exchange tables, constraints, indexes,
-- updated_at triggers, RLS policies, and atomic stock transfer RPC functions.

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Shared updated_at trigger function
CREATE OR REPLACE FUNCTION set_updated_at()
RETURNS TRIGGER AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- =========================================================
-- 1. PHCS
-- =========================================================
CREATE TABLE IF NOT EXISTS phcs (
  id TEXT PRIMARY KEY,
  uid UUID NOT NULL DEFAULT uuid_generate_v4() UNIQUE,
  name TEXT NOT NULL,
  district TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'Maharashtra',
  address TEXT NOT NULL,
  latitude DOUBLE PRECISION NOT NULL,
  longitude DOUBLE PRECISION NOT NULL,
  contact_person TEXT NOT NULL,
  contact_phone TEXT NOT NULL,
  contact_email TEXT NOT NULL,
  population_served INTEGER NOT NULL DEFAULT 25000 CHECK (population_served >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE phcs ADD COLUMN IF NOT EXISTS uid UUID NOT NULL DEFAULT uuid_generate_v4();
ALTER TABLE phcs ADD COLUMN IF NOT EXISTS state TEXT NOT NULL DEFAULT 'Maharashtra';
ALTER TABLE phcs ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

DROP TRIGGER IF EXISTS trg_phcs_updated_at ON phcs;
CREATE TRIGGER trg_phcs_updated_at BEFORE UPDATE ON phcs
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- =========================================================
-- 2. MEDICINES
-- =========================================================
CREATE TABLE IF NOT EXISTS medicines (
  id TEXT PRIMARY KEY,
  uid UUID NOT NULL DEFAULT uuid_generate_v4() UNIQUE,
  name TEXT NOT NULL,
  generic_name TEXT NOT NULL,
  strength TEXT NOT NULL DEFAULT '500 mg',
  dosage_form TEXT NOT NULL DEFAULT 'Tablet',
  equivalent_group TEXT,
  category TEXT NOT NULL,
  unit TEXT NOT NULL DEFAULT 'tablets',
  min_stock_threshold INTEGER NOT NULL DEFAULT 100 CHECK (min_stock_threshold >= 0),
  supplier TEXT NOT NULL,
  seasonal_tag TEXT DEFAULT 'General',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE medicines ADD COLUMN IF NOT EXISTS uid UUID NOT NULL DEFAULT uuid_generate_v4();
ALTER TABLE medicines ADD COLUMN IF NOT EXISTS strength TEXT NOT NULL DEFAULT '500 mg';
ALTER TABLE medicines ADD COLUMN IF NOT EXISTS dosage_form TEXT NOT NULL DEFAULT 'Tablet';
ALTER TABLE medicines ADD COLUMN IF NOT EXISTS equivalent_group TEXT;
ALTER TABLE medicines ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

DROP TRIGGER IF EXISTS trg_medicines_updated_at ON medicines;
CREATE TRIGGER trg_medicines_updated_at BEFORE UPDATE ON medicines
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- =========================================================
-- 3. PROFILES (RBAC & Approval Workflow)
-- =========================================================
CREATE TABLE IF NOT EXISTS profiles (
  id UUID PRIMARY KEY,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  mobile TEXT DEFAULT '',
  designation TEXT DEFAULT '',
  role TEXT NOT NULL DEFAULT 'phc_staff'
    CHECK (role IN ('super_admin', 'phc_admin', 'inventory_manager', 'phc_staff')),
  requested_role TEXT NOT NULL DEFAULT 'phc_staff'
    CHECK (requested_role IN ('super_admin', 'phc_admin', 'inventory_manager', 'phc_staff')),
  phc_id TEXT REFERENCES phcs(id) ON DELETE SET NULL,
  phc_name TEXT NOT NULL DEFAULT '',
  district TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT 'Rajasthan',
  staff_id TEXT DEFAULT '',
  approval_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (approval_status IN ('pending', 'approved', 'rejected', 'suspended')),
  approved_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  rejection_reason TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON profiles;
CREATE TRIGGER trg_profiles_updated_at BEFORE UPDATE ON profiles
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- =========================================================
-- 4. MEDICINE BATCHES (Primary Batch Ledger)
-- =========================================================
CREATE TABLE IF NOT EXISTS medicine_batches (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  batch_number TEXT NOT NULL UNIQUE,
  phc_id TEXT NOT NULL REFERENCES phcs(id) ON DELETE CASCADE,
  medicine_id TEXT NOT NULL REFERENCES medicines(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL CHECK (quantity >= 0),
  reserved_quantity INTEGER NOT NULL DEFAULT 0 CHECK (reserved_quantity >= 0),
  manufacturing_date DATE NOT NULL,
  expiry_date DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_med_batch_dates CHECK (expiry_date >= manufacturing_date),
  CONSTRAINT chk_med_batch_reserved_lte_qty CHECK (reserved_quantity <= quantity)
);

DROP TRIGGER IF EXISTS trg_medicine_batches_updated_at ON medicine_batches;
CREATE TRIGGER trg_medicine_batches_updated_at BEFORE UPDATE ON medicine_batches
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- Migrate any legacy rows from `batches` if upgrading
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_schema = 'public' AND table_name = 'batches') THEN
    INSERT INTO medicine_batches (id, batch_number, phc_id, medicine_id, quantity, reserved_quantity, manufacturing_date, expiry_date, updated_at)
    SELECT id, batch_number, phc_id, medicine_id, quantity, COALESCE(reserved_quantity, 0), manufacturing_date, expiry_date, updated_at
    FROM batches
    ON CONFLICT (batch_number) DO NOTHING;
  END IF;
END $$;

-- =========================================================
-- 5. CONSUMPTION HISTORY
-- =========================================================
CREATE TABLE IF NOT EXISTS consumption_history (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  phc_id TEXT NOT NULL REFERENCES phcs(id) ON DELETE CASCADE,
  medicine_id TEXT NOT NULL REFERENCES medicines(id) ON DELETE CASCADE,
  log_date DATE NOT NULL,
  units_consumed INTEGER NOT NULL CHECK (units_consumed >= 0),
  is_synthetic_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (phc_id, medicine_id, log_date)
);

ALTER TABLE consumption_history ADD COLUMN IF NOT EXISTS is_synthetic_demo BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE consumption_history ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE consumption_history ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

DROP TRIGGER IF EXISTS trg_consumption_updated_at ON consumption_history;
CREATE TRIGGER trg_consumption_updated_at BEFORE UPDATE ON consumption_history
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- =========================================================
-- 6. INVENTORY ALERTS
-- =========================================================
CREATE TABLE IF NOT EXISTS inventory_alerts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  alert_key TEXT NOT NULL UNIQUE,
  phc_id TEXT NOT NULL REFERENCES phcs(id) ON DELETE CASCADE,
  medicine_id TEXT NOT NULL REFERENCES medicines(id) ON DELETE CASCADE,
  batch_id UUID REFERENCES medicine_batches(id) ON DELETE CASCADE,
  alert_type TEXT NOT NULL CHECK (alert_type IN ('EXPIRY_EXPIRED', 'EXPIRY_CRITICAL', 'EXPIRY_WARNING', 'STOCK_CRITICAL', 'STOCK_LOW')),
  severity TEXT NOT NULL CHECK (severity IN ('Critical', 'Warning', 'Safe')),
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  quantity_at_risk INTEGER NOT NULL DEFAULT 0 CHECK (quantity_at_risk >= 0),
  days_remaining INTEGER,
  is_resolved BOOLEAN NOT NULL DEFAULT FALSE,
  is_synthetic_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_inventory_alerts_updated_at ON inventory_alerts;
CREATE TRIGGER trg_inventory_alerts_updated_at BEFORE UPDATE ON inventory_alerts
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- =========================================================
-- 7. FORECASTS
-- =========================================================
CREATE TABLE IF NOT EXISTS forecasts (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  phc_id TEXT NOT NULL REFERENCES phcs(id) ON DELETE CASCADE,
  medicine_id TEXT NOT NULL REFERENCES medicines(id) ON DELETE CASCADE,
  scenario TEXT NOT NULL DEFAULT 'baseline' CHECK (scenario IN ('baseline', 'dengue', 'malaria', 'monsoon')),
  usable_stock INTEGER NOT NULL DEFAULT 0,
  avg_daily_consumption DOUBLE PRECISION NOT NULL DEFAULT 0,
  adjusted_daily_consumption DOUBLE PRECISION NOT NULL DEFAULT 0,
  days_until_stockout DOUBLE PRECISION,
  estimated_stockout_date DATE,
  risk_level TEXT NOT NULL,
  data_quality TEXT NOT NULL DEFAULT 'Sufficient',
  explanation TEXT NOT NULL,
  is_synthetic_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (phc_id, medicine_id, scenario)
);

DROP TRIGGER IF EXISTS trg_forecasts_updated_at ON forecasts;
CREATE TRIGGER trg_forecasts_updated_at BEFORE UPDATE ON forecasts
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

-- =========================================================
-- 8. REDISTRIBUTION RECOMMENDATIONS & TRANSFERS
-- =========================================================
CREATE TABLE IF NOT EXISTS redistribution_recommendations (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  recommendation_key TEXT NOT NULL UNIQUE,
  from_phc_id TEXT NOT NULL REFERENCES phcs(id) ON DELETE CASCADE,
  to_phc_id TEXT NOT NULL REFERENCES phcs(id) ON DELETE CASCADE,
  medicine_id TEXT NOT NULL REFERENCES medicines(id) ON DELETE CASCADE,
  batch_id UUID REFERENCES medicine_batches(id) ON DELETE SET NULL,
  batch_number TEXT NOT NULL,
  suggested_quantity INTEGER NOT NULL CHECK (suggested_quantity > 0),
  priority TEXT NOT NULL DEFAULT 'High' CHECK (priority IN ('Urgent', 'High', 'Moderate')),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'executed', 'dismissed')),
  rationale TEXT NOT NULL DEFAULT '',
  reviewed_by UUID REFERENCES profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  rejection_reason TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_diff_phc CHECK (from_phc_id <> to_phc_id)
);

DROP TRIGGER IF EXISTS trg_red_rec_updated_at ON redistribution_recommendations;
CREATE TRIGGER trg_red_rec_updated_at BEFORE UPDATE ON redistribution_recommendations
FOR EACH ROW EXECUTE FUNCTION set_updated_at();

CREATE TABLE IF NOT EXISTS redistribution_transfers (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  recommendation_id UUID REFERENCES redistribution_recommendations(id) ON DELETE SET NULL,
  recommendation_key TEXT NOT NULL,
  from_phc_id TEXT NOT NULL REFERENCES phcs(id),
  to_phc_id TEXT NOT NULL REFERENCES phcs(id),
  medicine_id TEXT NOT NULL REFERENCES medicines(id),
  source_batch_id UUID REFERENCES medicine_batches(id) ON DELETE SET NULL,
  batch_number TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'dismissed', 'failed', 'cancelled')),
  reason TEXT DEFAULT '',
  actor_user_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =========================================================
-- 9. NOTIFICATIONS & AUDIT LOGS
-- =========================================================
CREATE TABLE IF NOT EXISTS notifications (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  recipient_user_id UUID REFERENCES profiles(id) ON DELETE CASCADE,
  recipient_phc_id TEXT REFERENCES phcs(id) ON DELETE CASCADE,
  sender_phc_id TEXT REFERENCES phcs(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  notification_type TEXT NOT NULL,
  related_requirement_id TEXT,
  related_offer_id TEXT,
  related_match_id TEXT,
  related_exchange_id TEXT,
  related_recommendation_id UUID REFERENCES redistribution_recommendations(id) ON DELETE SET NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE notifications ADD COLUMN IF NOT EXISTS related_recommendation_id UUID;

CREATE TABLE IF NOT EXISTS audit_logs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  actor_user_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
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

CREATE TABLE IF NOT EXISTS admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  admin_user_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  target_user_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  details JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS user_approvals (
  id UUID PRIMARY KEY DEFAULT uuid_generate_v4(),
  target_user_id UUID NOT NULL REFERENCES profiles(id) ON DELETE CASCADE,
  reviewer_user_id UUID REFERENCES profiles(id) ON DELETE SET NULL,
  action TEXT NOT NULL CHECK (action IN ('APPROVED', 'REJECTED', 'SUSPENDED', 'REACTIVATED', 'ROLE_UPDATED')),
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =========================================================
-- 10. EXCHANGE WORKFLOW TABLES (MediGrid 2.0 Preserved)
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
  batch_id UUID REFERENCES medicine_batches(id),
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
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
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
  batch_id UUID REFERENCES medicine_batches(id),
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
-- 11. INDEXES
-- =========================================================
CREATE INDEX IF NOT EXISTS idx_med_batches_phc ON medicine_batches(phc_id);
CREATE INDEX IF NOT EXISTS idx_med_batches_med ON medicine_batches(medicine_id);
CREATE INDEX IF NOT EXISTS idx_med_batches_expiry ON medicine_batches(expiry_date);
CREATE INDEX IF NOT EXISTS idx_consumption_phc_med_date ON consumption_history(phc_id, medicine_id, log_date DESC);
CREATE INDEX IF NOT EXISTS idx_alerts_phc_resolved ON inventory_alerts(phc_id, is_resolved, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_forecasts_phc_med ON forecasts(phc_id, medicine_id, scenario);
CREATE INDEX IF NOT EXISTS idx_red_rec_status ON redistribution_recommendations(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_red_transfers_created ON redistribution_transfers(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON notifications(recipient_user_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_phc ON notifications(recipient_phc_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON audit_logs(created_at DESC);

-- =========================================================
-- 12. ATOMIC TRANSACTIONAL POSTGRESQL RPC FUNCTIONS
-- =========================================================

-- Atomic Stock Adjustment (prevents negative quantity or undercutting reserved stock)
CREATE OR REPLACE FUNCTION adjust_batch_stock_atomic(
  p_batch_id UUID,
  p_delta INTEGER
) RETURNS medicine_batches AS $$
DECLARE
  v_batch medicine_batches;
BEGIN
  SELECT * INTO v_batch FROM medicine_batches WHERE id = p_batch_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Batch % not found', p_batch_id;
  END IF;

  IF (v_batch.quantity + p_delta) < 0 THEN
    RAISE EXCEPTION 'Insufficient batch quantity (available: %)', v_batch.quantity;
  END IF;

  IF (v_batch.quantity + p_delta) < v_batch.reserved_quantity THEN
    RAISE EXCEPTION 'Cannot reduce batch quantity below reserved stock (%)', v_batch.reserved_quantity;
  END IF;

  UPDATE medicine_batches
  SET quantity = quantity + p_delta, updated_at = NOW()
  WHERE id = p_batch_id
  RETURNING * INTO v_batch;

  RETURN v_batch;
END;
$$ LANGUAGE plpgsql;

-- Atomic Redistribution Transfer (prevents double execution & race deductions)
CREATE OR REPLACE FUNCTION execute_redistribution_transfer_atomic(
  p_recommendation_id UUID,
  p_recommendation_key TEXT,
  p_from_phc_id TEXT,
  p_to_phc_id TEXT,
  p_medicine_id TEXT,
  p_batch_id UUID,
  p_quantity INTEGER,
  p_reason TEXT,
  p_actor_user_id UUID
) RETURNS redistribution_transfers AS $$
DECLARE
  v_batch medicine_batches;
  v_rec redistribution_recommendations;
  v_dest_batch_num TEXT;
  v_transfer redistribution_transfers;
  v_unreserved INTEGER;
BEGIN
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Transfer quantity must be positive';
  END IF;
  IF p_from_phc_id = p_to_phc_id THEN
    RAISE EXCEPTION 'Donor and recipient PHCs must be different';
  END IF;

  -- Lock recommendation row if provided to prevent duplicate concurrent execution
  IF p_recommendation_id IS NOT NULL THEN
    SELECT * INTO v_rec FROM redistribution_recommendations WHERE id = p_recommendation_id FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Recommendation % not found', p_recommendation_id;
    END IF;
    IF v_rec.status = 'executed' THEN
      RAISE EXCEPTION 'Duplicate transfer blocked: recommendation % already executed', p_recommendation_id;
    END IF;
    IF v_rec.status = 'rejected' OR v_rec.status = 'dismissed' THEN
      RAISE EXCEPTION 'Cannot execute a % recommendation', v_rec.status;
    END IF;
  END IF;

  -- Also check key uniqueness in executed transfers
  IF EXISTS (
    SELECT 1 FROM redistribution_transfers
    WHERE recommendation_key = p_recommendation_key AND status = 'completed'
  ) THEN
    RAISE EXCEPTION 'Duplicate transfer blocked for key %', p_recommendation_key;
  END IF;

  -- Lock source batch
  SELECT * INTO v_batch FROM medicine_batches WHERE id = p_batch_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Source batch % not found', p_batch_id;
  END IF;
  IF v_batch.phc_id <> p_from_phc_id THEN
    RAISE EXCEPTION 'Source batch does not belong to donor PHC %', p_from_phc_id;
  END IF;
  IF v_batch.expiry_date <= CURRENT_DATE THEN
    RAISE EXCEPTION 'Cannot transfer expired batch % (expired %)', v_batch.batch_number, v_batch.expiry_date;
  END IF;

  v_unreserved := v_batch.quantity - v_batch.reserved_quantity;
  IF v_unreserved < p_quantity THEN
    RAISE EXCEPTION 'Insufficient unreserved stock in batch % (% available)', v_batch.batch_number, v_unreserved;
  END IF;

  -- Deduct from donor batch
  UPDATE medicine_batches
  SET quantity = quantity - p_quantity, updated_at = NOW()
  WHERE id = v_batch.id;

  -- Credit recipient batch (upsert destination batch)
  v_dest_batch_num := v_batch.batch_number || '-TR-' || REPLACE(p_to_phc_id, 'PHC-', '');
  INSERT INTO medicine_batches (batch_number, phc_id, medicine_id, quantity, reserved_quantity, manufacturing_date, expiry_date)
  VALUES (v_dest_batch_num, p_to_phc_id, p_medicine_id, p_quantity, 0, v_batch.manufacturing_date, v_batch.expiry_date)
  ON CONFLICT (batch_number) DO UPDATE
    SET quantity = medicine_batches.quantity + EXCLUDED.quantity,
        updated_at = NOW();

  -- Mark recommendation executed if present
  IF p_recommendation_id IS NOT NULL THEN
    UPDATE redistribution_recommendations
    SET status = 'executed', reviewed_by = COALESCE(reviewed_by, p_actor_user_id), reviewed_at = COALESCE(reviewed_at, NOW()), updated_at = NOW()
    WHERE id = p_recommendation_id;
  END IF;

  -- Record transfer audit row
  INSERT INTO redistribution_transfers (
    recommendation_id, recommendation_key, from_phc_id, to_phc_id, medicine_id,
    source_batch_id, batch_number, quantity, status, reason, actor_user_id
  ) VALUES (
    p_recommendation_id, p_recommendation_key, p_from_phc_id, p_to_phc_id, p_medicine_id,
    v_batch.id, v_batch.batch_number, p_quantity, 'completed', p_reason, p_actor_user_id
  ) RETURNING * INTO v_transfer;

  RETURN v_transfer;
END;
$$ LANGUAGE plpgsql;

-- =========================================================
-- 13. ROW LEVEL SECURITY (RLS) POLICIES
-- =========================================================
ALTER TABLE phcs ENABLE ROW LEVEL SECURITY;
ALTER TABLE medicines ENABLE ROW LEVEL SECURITY;
ALTER TABLE medicine_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE consumption_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE forecasts ENABLE ROW LEVEL SECURITY;
ALTER TABLE redistribution_recommendations ENABLE ROW LEVEL SECURITY;
ALTER TABLE redistribution_transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE admin_audit_logs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "profiles_self_or_super_admin" ON profiles;
CREATE POLICY "profiles_self_or_super_admin" ON profiles
  FOR SELECT USING (
    auth.uid() = id
    OR EXISTS (
      SELECT 1 FROM profiles me
      WHERE me.id = auth.uid() AND me.role = 'super_admin' AND me.approval_status = 'approved'
    )
  );

DROP POLICY IF EXISTS "batches_own_phc_or_super_admin" ON medicine_batches;
CREATE POLICY "batches_own_phc_or_super_admin" ON medicine_batches
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM profiles me
      WHERE me.id = auth.uid() AND me.approval_status = 'approved'
        AND (me.role = 'super_admin' OR me.phc_id = medicine_batches.phc_id)
    )
  );

DROP POLICY IF EXISTS "alerts_own_phc_or_super_admin" ON inventory_alerts;
CREATE POLICY "alerts_own_phc_or_super_admin" ON inventory_alerts
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM profiles me
      WHERE me.id = auth.uid() AND me.approval_status = 'approved'
        AND (me.role = 'super_admin' OR me.phc_id = inventory_alerts.phc_id)
    )
  );

DROP POLICY IF EXISTS "notifications_recipient_only" ON notifications;
CREATE POLICY "notifications_recipient_only" ON notifications
  FOR SELECT USING (
    recipient_user_id = auth.uid()
    OR EXISTS (
      SELECT 1 FROM profiles me
      WHERE me.id = auth.uid() AND me.approval_status = 'approved'
        AND (me.role = 'super_admin' OR me.phc_id = notifications.recipient_phc_id)
    )
  );

-- Enable Realtime on key tables
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE notifications;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE inventory_alerts;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE redistribution_transfers;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- =========================================================
-- 14. INITIAL REFERENCE PHCs & MEDICINES SEED DATA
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