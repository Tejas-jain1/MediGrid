-- MediGrid Production Relational PostgreSQL Migration (001_production_schema.sql)
-- Non-destructive, idempotent schema for a fresh or existing Supabase PostgreSQL project.
-- Security & Integrity Guarantees:
--   1. Privileged inventory mutation RPCs revoke EXECUTE from PUBLIC, anon, and authenticated (service_role only).
--   2. SECURITY DEFINER RLS helpers pin SET search_path = public and restrict execution.
--   3. Redistribution RPC validates recommendation/batch/PHC/medicine/quantity consistency and uses row + advisory locks.
--   4. Destination batch collisions verify matching PHC, medicine, manufacturing_date, and expiry_date before credit.
--   5. RLS policies prevent recursion, block unapproved/anonymous access to operational data, and enforce role/PHC scope.

CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Shared updated_at trigger function
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  NEW.updated_at = NOW();
  RETURN NEW;
END;
$$;

REVOKE ALL ON FUNCTION public.set_updated_at() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_updated_at() TO service_role;

-- =========================================================
-- 1. PHCS
-- =========================================================
CREATE TABLE IF NOT EXISTS public.phcs (
  id TEXT PRIMARY KEY,
  uid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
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

ALTER TABLE public.phcs ADD COLUMN IF NOT EXISTS uid UUID NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE public.phcs ADD COLUMN IF NOT EXISTS state TEXT NOT NULL DEFAULT 'Maharashtra';
ALTER TABLE public.phcs ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

DROP TRIGGER IF EXISTS trg_phcs_updated_at ON public.phcs;
CREATE TRIGGER trg_phcs_updated_at BEFORE UPDATE ON public.phcs
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- =========================================================
-- 2. MEDICINES
-- =========================================================
CREATE TABLE IF NOT EXISTS public.medicines (
  id TEXT PRIMARY KEY,
  uid UUID NOT NULL DEFAULT gen_random_uuid() UNIQUE,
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

ALTER TABLE public.medicines ADD COLUMN IF NOT EXISTS uid UUID NOT NULL DEFAULT gen_random_uuid();
ALTER TABLE public.medicines ADD COLUMN IF NOT EXISTS strength TEXT NOT NULL DEFAULT '500 mg';
ALTER TABLE public.medicines ADD COLUMN IF NOT EXISTS dosage_form TEXT NOT NULL DEFAULT 'Tablet';
ALTER TABLE public.medicines ADD COLUMN IF NOT EXISTS equivalent_group TEXT;
ALTER TABLE public.medicines ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

DROP TRIGGER IF EXISTS trg_medicines_updated_at ON public.medicines;
CREATE TRIGGER trg_medicines_updated_at BEFORE UPDATE ON public.medicines
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- =========================================================
-- 3. PROFILES & PHC USER ASSIGNMENTS (RBAC & Approval Workflow)
-- =========================================================
CREATE TABLE IF NOT EXISTS public.profiles (
  id UUID PRIMARY KEY,
  full_name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  mobile TEXT DEFAULT '',
  designation TEXT DEFAULT '',
  role TEXT NOT NULL DEFAULT 'phc_staff'
    CHECK (role IN ('super_admin', 'phc_admin', 'inventory_manager', 'phc_staff')),
  requested_role TEXT NOT NULL DEFAULT 'phc_staff'
    CHECK (requested_role IN ('super_admin', 'phc_admin', 'inventory_manager', 'phc_staff')),
  phc_id TEXT REFERENCES public.phcs(id) ON DELETE SET NULL,
  phc_name TEXT NOT NULL DEFAULT '',
  district TEXT NOT NULL DEFAULT '',
  state TEXT NOT NULL DEFAULT 'Rajasthan',
  staff_id TEXT DEFAULT '',
  approval_status TEXT NOT NULL DEFAULT 'pending'
    CHECK (approval_status IN ('pending', 'approved', 'rejected', 'suspended')),
  approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  rejection_reason TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at BEFORE UPDATE ON public.profiles
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.phc_users (
  user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  phc_id TEXT NOT NULL REFERENCES public.phcs(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'phc_staff'
    CHECK (role IN ('super_admin', 'phc_admin', 'inventory_manager', 'phc_staff')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, phc_id)
);

-- =========================================================
-- 4. MEDICINE BATCHES (Primary Batch Ledger)
-- =========================================================
CREATE TABLE IF NOT EXISTS public.medicine_batches (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_number TEXT NOT NULL UNIQUE,
  phc_id TEXT NOT NULL REFERENCES public.phcs(id) ON DELETE CASCADE,
  medicine_id TEXT NOT NULL REFERENCES public.medicines(id) ON DELETE CASCADE,
  quantity INTEGER NOT NULL CHECK (quantity >= 0),
  reserved_quantity INTEGER NOT NULL DEFAULT 0 CHECK (reserved_quantity >= 0),
  manufacturing_date DATE NOT NULL,
  expiry_date DATE NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_med_batch_dates CHECK (expiry_date >= manufacturing_date),
  CONSTRAINT chk_med_batch_reserved_lte_qty CHECK (reserved_quantity <= quantity)
);

DROP TRIGGER IF EXISTS trg_medicine_batches_updated_at ON public.medicine_batches;
CREATE TRIGGER trg_medicine_batches_updated_at BEFORE UPDATE ON public.medicine_batches
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Migrate any legacy rows from `batches` if upgrading
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'batches'
  ) THEN
    INSERT INTO public.medicine_batches (
      id, batch_number, phc_id, medicine_id, quantity, reserved_quantity,
      manufacturing_date, expiry_date, updated_at
    )
    SELECT
      id, batch_number, phc_id, medicine_id, quantity,
      COALESCE(reserved_quantity, 0), manufacturing_date, expiry_date,
      COALESCE(updated_at, NOW())
    FROM public.batches
    ON CONFLICT (batch_number) DO NOTHING;
  END IF;
END $$;

-- =========================================================
-- 5. CONSUMPTION HISTORY
-- =========================================================
CREATE TABLE IF NOT EXISTS public.consumption_history (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phc_id TEXT NOT NULL REFERENCES public.phcs(id) ON DELETE CASCADE,
  medicine_id TEXT NOT NULL REFERENCES public.medicines(id) ON DELETE CASCADE,
  log_date DATE NOT NULL,
  units_consumed INTEGER NOT NULL CHECK (units_consumed >= 0),
  is_synthetic_demo BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (phc_id, medicine_id, log_date)
);

ALTER TABLE public.consumption_history ADD COLUMN IF NOT EXISTS is_synthetic_demo BOOLEAN NOT NULL DEFAULT FALSE;
ALTER TABLE public.consumption_history ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
ALTER TABLE public.consumption_history ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

DROP TRIGGER IF EXISTS trg_consumption_updated_at ON public.consumption_history;
CREATE TRIGGER trg_consumption_updated_at BEFORE UPDATE ON public.consumption_history
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- =========================================================
-- 6. INVENTORY ALERTS
-- =========================================================
CREATE TABLE IF NOT EXISTS public.inventory_alerts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  alert_key TEXT NOT NULL UNIQUE,
  phc_id TEXT NOT NULL REFERENCES public.phcs(id) ON DELETE CASCADE,
  medicine_id TEXT NOT NULL REFERENCES public.medicines(id) ON DELETE CASCADE,
  batch_id UUID REFERENCES public.medicine_batches(id) ON DELETE CASCADE,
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

DROP TRIGGER IF EXISTS trg_inventory_alerts_updated_at ON public.inventory_alerts;
CREATE TRIGGER trg_inventory_alerts_updated_at BEFORE UPDATE ON public.inventory_alerts
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- =========================================================
-- 7. FORECASTS
-- =========================================================
CREATE TABLE IF NOT EXISTS public.forecasts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phc_id TEXT NOT NULL REFERENCES public.phcs(id) ON DELETE CASCADE,
  medicine_id TEXT NOT NULL REFERENCES public.medicines(id) ON DELETE CASCADE,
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

DROP TRIGGER IF EXISTS trg_forecasts_updated_at ON public.forecasts;
CREATE TRIGGER trg_forecasts_updated_at BEFORE UPDATE ON public.forecasts
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- =========================================================
-- 8. REDISTRIBUTION RECOMMENDATIONS & TRANSFERS
-- =========================================================
CREATE TABLE IF NOT EXISTS public.redistribution_recommendations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recommendation_key TEXT NOT NULL UNIQUE,
  from_phc_id TEXT NOT NULL REFERENCES public.phcs(id) ON DELETE CASCADE,
  to_phc_id TEXT NOT NULL REFERENCES public.phcs(id) ON DELETE CASCADE,
  medicine_id TEXT NOT NULL REFERENCES public.medicines(id) ON DELETE CASCADE,
  batch_id UUID REFERENCES public.medicine_batches(id) ON DELETE SET NULL,
  batch_number TEXT NOT NULL,
  suggested_quantity INTEGER NOT NULL CHECK (suggested_quantity > 0),
  priority TEXT NOT NULL DEFAULT 'High' CHECK (priority IN ('Urgent', 'High', 'Moderate')),
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'approved', 'rejected', 'executed', 'dismissed')),
  rationale TEXT NOT NULL DEFAULT '',
  reviewed_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  reviewed_at TIMESTAMPTZ,
  rejection_reason TEXT DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_diff_phc CHECK (from_phc_id <> to_phc_id)
);

DROP TRIGGER IF EXISTS trg_red_rec_updated_at ON public.redistribution_recommendations;
CREATE TRIGGER trg_red_rec_updated_at BEFORE UPDATE ON public.redistribution_recommendations
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.redistribution_transfers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recommendation_id UUID REFERENCES public.redistribution_recommendations(id) ON DELETE SET NULL,
  recommendation_key TEXT NOT NULL,
  from_phc_id TEXT NOT NULL REFERENCES public.phcs(id),
  to_phc_id TEXT NOT NULL REFERENCES public.phcs(id),
  medicine_id TEXT NOT NULL REFERENCES public.medicines(id),
  source_batch_id UUID REFERENCES public.medicine_batches(id) ON DELETE SET NULL,
  batch_number TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK (quantity > 0),
  status TEXT NOT NULL DEFAULT 'completed' CHECK (status IN ('completed', 'dismissed', 'failed', 'cancelled')),
  reason TEXT DEFAULT '',
  actor_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT chk_transfer_diff_phc CHECK (from_phc_id <> to_phc_id)
);

-- =========================================================
-- 9. NOTIFICATIONS & AUDIT LOGS
-- =========================================================
CREATE TABLE IF NOT EXISTS public.notifications (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_user_id UUID REFERENCES public.profiles(id) ON DELETE CASCADE,
  recipient_phc_id TEXT REFERENCES public.phcs(id) ON DELETE CASCADE,
  sender_phc_id TEXT REFERENCES public.phcs(id) ON DELETE SET NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  notification_type TEXT NOT NULL,
  related_requirement_id TEXT,
  related_offer_id TEXT,
  related_match_id TEXT,
  related_exchange_id TEXT,
  related_recommendation_id UUID REFERENCES public.redistribution_recommendations(id) ON DELETE SET NULL,
  is_read BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE public.notifications ADD COLUMN IF NOT EXISTS related_recommendation_id UUID REFERENCES public.redistribution_recommendations(id) ON DELETE SET NULL;

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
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

CREATE TABLE IF NOT EXISTS public.admin_audit_logs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  admin_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  target_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  action TEXT NOT NULL,
  details JSONB DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.user_approvals (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  target_user_id UUID NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  reviewer_user_id UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  action TEXT NOT NULL CHECK (action IN ('APPROVED', 'REJECTED', 'SUSPENDED', 'REACTIVATED', 'ROLE_UPDATED')),
  reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- =========================================================
-- 10. EXCHANGE WORKFLOW TABLES (MediGrid 2.0 Preserved)
-- =========================================================
CREATE TABLE IF NOT EXISTS public.medicine_requirements (
  id TEXT PRIMARY KEY,
  phc_id TEXT NOT NULL REFERENCES public.phcs(id) ON DELETE CASCADE,
  phc_name TEXT NOT NULL,
  district TEXT NOT NULL,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  medicine_id TEXT NOT NULL REFERENCES public.medicines(id),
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

DROP TRIGGER IF EXISTS trg_medicine_requirements_updated_at ON public.medicine_requirements;
CREATE TRIGGER trg_medicine_requirements_updated_at BEFORE UPDATE ON public.medicine_requirements
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.surplus_offers (
  id TEXT PRIMARY KEY,
  phc_id TEXT NOT NULL REFERENCES public.phcs(id) ON DELETE CASCADE,
  phc_name TEXT NOT NULL,
  district TEXT NOT NULL,
  created_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  medicine_id TEXT NOT NULL REFERENCES public.medicines(id),
  medicine_name TEXT NOT NULL,
  generic_name TEXT NOT NULL,
  strength TEXT NOT NULL,
  dosage_form TEXT NOT NULL,
  surplus_quantity INTEGER NOT NULL CHECK (surplus_quantity > 0),
  reserved_quantity INTEGER NOT NULL DEFAULT 0 CHECK (reserved_quantity >= 0),
  unit TEXT NOT NULL,
  batch_id UUID REFERENCES public.medicine_batches(id) ON DELETE SET NULL,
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

DROP TRIGGER IF EXISTS trg_surplus_offers_updated_at ON public.surplus_offers;
CREATE TRIGGER trg_surplus_offers_updated_at BEFORE UPDATE ON public.surplus_offers
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.medicine_matches (
  id TEXT PRIMARY KEY,
  requirement_id TEXT NOT NULL REFERENCES public.medicine_requirements(id) ON DELETE CASCADE,
  offer_id TEXT NOT NULL REFERENCES public.surplus_offers(id) ON DELETE CASCADE,
  buyer_phc_id TEXT NOT NULL REFERENCES public.phcs(id),
  seller_phc_id TEXT NOT NULL REFERENCES public.phcs(id),
  medicine_id TEXT NOT NULL REFERENCES public.medicines(id),
  eligible_quantity INTEGER NOT NULL CHECK (eligible_quantity > 0),
  distance_km DOUBLE PRECISION NOT NULL DEFAULT 0,
  match_score INTEGER NOT NULL DEFAULT 90,
  match_type TEXT NOT NULL DEFAULT 'Exact Identity',
  status TEXT NOT NULL DEFAULT 'MATCHED'
    CHECK (status IN ('MATCHED', 'REQUEST_SENT', 'ACCEPTED', 'REJECTED', 'CANCELLED', 'EXPIRED', 'COMPLETED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (requirement_id, offer_id)
);

CREATE TABLE IF NOT EXISTS public.exchange_connections (
  id TEXT PRIMARY KEY,
  match_id TEXT REFERENCES public.medicine_matches(id) ON DELETE SET NULL,
  requirement_id TEXT NOT NULL REFERENCES public.medicine_requirements(id) ON DELETE CASCADE,
  offer_id TEXT NOT NULL REFERENCES public.surplus_offers(id) ON DELETE CASCADE,
  buyer_phc_id TEXT NOT NULL REFERENCES public.phcs(id),
  seller_phc_id TEXT NOT NULL REFERENCES public.phcs(id),
  medicine_id TEXT NOT NULL REFERENCES public.medicines(id),
  batch_id UUID REFERENCES public.medicine_batches(id) ON DELETE SET NULL,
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
  requested_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  approved_by UUID REFERENCES public.profiles(id) ON DELETE SET NULL,
  dispatched_at TIMESTAMPTZ,
  received_at TIMESTAMPTZ,
  completed_at TIMESTAMPTZ,
  rejection_reason TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

DROP TRIGGER IF EXISTS trg_exchange_connections_updated_at ON public.exchange_connections;
CREATE TRIGGER trg_exchange_connections_updated_at BEFORE UPDATE ON public.exchange_connections
FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- =========================================================
-- 11. INDEXES
-- =========================================================
CREATE INDEX IF NOT EXISTS idx_profiles_status_role ON public.profiles(approval_status, role);
CREATE INDEX IF NOT EXISTS idx_med_batches_phc ON public.medicine_batches(phc_id);
CREATE INDEX IF NOT EXISTS idx_med_batches_med ON public.medicine_batches(medicine_id);
CREATE INDEX IF NOT EXISTS idx_med_batches_expiry ON public.medicine_batches(expiry_date);
CREATE INDEX IF NOT EXISTS idx_consumption_phc_med_date ON public.consumption_history(phc_id, medicine_id, log_date DESC);
CREATE INDEX IF NOT EXISTS idx_alerts_phc_resolved ON public.inventory_alerts(phc_id, is_resolved, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_forecasts_phc_med ON public.forecasts(phc_id, medicine_id, scenario);
CREATE INDEX IF NOT EXISTS idx_red_rec_status ON public.redistribution_recommendations(status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_red_transfers_created ON public.redistribution_transfers(created_at DESC);
CREATE UNIQUE INDEX IF NOT EXISTS idx_red_transfers_completed_key_uniq
  ON public.redistribution_transfers(recommendation_key) WHERE status = 'completed';
CREATE INDEX IF NOT EXISTS idx_notifications_recipient ON public.notifications(recipient_user_id, is_read, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_notifications_phc ON public.notifications(recipient_phc_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_admin_audit_logs_created ON public.admin_audit_logs(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_requirements_phc_status ON public.medicine_requirements(phc_id, status);
CREATE INDEX IF NOT EXISTS idx_offers_phc_status ON public.surplus_offers(phc_id, status);

-- =========================================================
-- 12. ATOMIC TRANSACTIONAL POSTGRESQL RPC FUNCTIONS (SERVICE-ROLE ONLY)
-- =========================================================

-- Atomic Stock Adjustment (prevents negative quantity or undercutting reserved stock)
CREATE OR REPLACE FUNCTION public.adjust_batch_stock_atomic(
  p_batch_id UUID,
  p_delta INTEGER
) RETURNS public.medicine_batches
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_batch public.medicine_batches;
BEGIN
  IF p_batch_id IS NULL THEN
    RAISE EXCEPTION 'Batch ID is required';
  END IF;
  IF p_delta IS NULL THEN
    RAISE EXCEPTION 'Stock adjustment delta is required';
  END IF;

  SELECT * INTO v_batch FROM public.medicine_batches WHERE id = p_batch_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Batch % not found', p_batch_id;
  END IF;

  IF (v_batch.quantity + p_delta) < 0 THEN
    RAISE EXCEPTION 'Insufficient batch quantity (available: %)', v_batch.quantity;
  END IF;

  IF (v_batch.quantity + p_delta) < v_batch.reserved_quantity THEN
    RAISE EXCEPTION 'Cannot reduce batch quantity below reserved stock (%)', v_batch.reserved_quantity;
  END IF;

  UPDATE public.medicine_batches
  SET quantity = quantity + p_delta, updated_at = NOW()
  WHERE id = p_batch_id
  RETURNING * INTO v_batch;

  RETURN v_batch;
END;
$$;

REVOKE ALL ON FUNCTION public.adjust_batch_stock_atomic(UUID, INTEGER) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.adjust_batch_stock_atomic(UUID, INTEGER) TO service_role;

-- Atomic Redistribution Transfer (full consistency validation, duplicate lock, and collision guard)
CREATE OR REPLACE FUNCTION public.execute_redistribution_transfer_atomic(
  p_recommendation_id UUID,
  p_recommendation_key TEXT,
  p_from_phc_id TEXT,
  p_to_phc_id TEXT,
  p_medicine_id TEXT,
  p_batch_id UUID,
  p_quantity INTEGER,
  p_reason TEXT,
  p_actor_user_id UUID
) RETURNS public.redistribution_transfers
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_batch public.medicine_batches;
  v_dest_batch public.medicine_batches;
  v_rec public.redistribution_recommendations;
  v_dest_batch_num TEXT;
  v_eff_key TEXT;
  v_transfer public.redistribution_transfers;
  v_unreserved INTEGER;
BEGIN
  IF p_quantity IS NULL OR p_quantity <= 0 THEN
    RAISE EXCEPTION 'Transfer quantity must be positive';
  END IF;
  IF NULLIF(p_from_phc_id, '') IS NULL OR NULLIF(p_to_phc_id, '') IS NULL THEN
    RAISE EXCEPTION 'Donor and recipient PHC IDs are required';
  END IF;
  IF p_from_phc_id = p_to_phc_id THEN
    RAISE EXCEPTION 'Donor and recipient PHCs must be different';
  END IF;
  IF NULLIF(p_medicine_id, '') IS NULL OR p_batch_id IS NULL THEN
    RAISE EXCEPTION 'Medicine ID and source batch ID are required';
  END IF;

  IF NOT EXISTS (SELECT 1 FROM public.phcs WHERE id = p_from_phc_id) THEN
    RAISE EXCEPTION 'Donor PHC % does not exist', p_from_phc_id;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.phcs WHERE id = p_to_phc_id) THEN
    RAISE EXCEPTION 'Recipient PHC % does not exist', p_to_phc_id;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.medicines WHERE id = p_medicine_id) THEN
    RAISE EXCEPTION 'Medicine % does not exist', p_medicine_id;
  END IF;

  -- Lock recommendation row by ID (or by key) and validate full parameter consistency
  IF p_recommendation_id IS NOT NULL THEN
    SELECT * INTO v_rec
    FROM public.redistribution_recommendations
    WHERE id = p_recommendation_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Recommendation % not found', p_recommendation_id;
    END IF;
  ELSIF NULLIF(p_recommendation_key, '') IS NOT NULL THEN
    SELECT * INTO v_rec
    FROM public.redistribution_recommendations
    WHERE recommendation_key = p_recommendation_key
    FOR UPDATE;
  END IF;

  IF v_rec.id IS NOT NULL THEN
    IF v_rec.status NOT IN ('pending', 'approved') THEN
      RAISE EXCEPTION 'Cannot execute recommendation % with status %', v_rec.id, v_rec.status;
    END IF;
    IF NULLIF(p_recommendation_key, '') IS NOT NULL AND v_rec.recommendation_key <> p_recommendation_key THEN
      RAISE EXCEPTION 'Recommendation key mismatch (% vs %)', p_recommendation_key, v_rec.recommendation_key;
    END IF;
    IF v_rec.from_phc_id <> p_from_phc_id OR v_rec.to_phc_id <> p_to_phc_id THEN
      RAISE EXCEPTION 'Recommendation PHC mismatch (% -> % expected)', v_rec.from_phc_id, v_rec.to_phc_id;
    END IF;
    IF v_rec.medicine_id <> p_medicine_id THEN
      RAISE EXCEPTION 'Recommendation medicine mismatch (% expected)', v_rec.medicine_id;
    END IF;
    IF v_rec.batch_id IS NOT NULL AND v_rec.batch_id <> p_batch_id THEN
      RAISE EXCEPTION 'Recommendation batch ID mismatch (% expected)', v_rec.batch_id;
    END IF;
    IF p_quantity > v_rec.suggested_quantity THEN
      RAISE EXCEPTION 'Transfer quantity (%) exceeds recommended quantity (%)', p_quantity, v_rec.suggested_quantity;
    END IF;
  END IF;

  -- Lock source batch and verify donor PHC, medicine identity, batch number, expiry, and stock
  SELECT * INTO v_batch FROM public.medicine_batches WHERE id = p_batch_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Source batch % not found', p_batch_id;
  END IF;
  IF v_batch.phc_id <> p_from_phc_id THEN
    RAISE EXCEPTION 'Source batch % does not belong to donor PHC %', v_batch.batch_number, p_from_phc_id;
  END IF;
  IF v_batch.medicine_id <> p_medicine_id THEN
    RAISE EXCEPTION 'Source batch % belongs to medicine %, not requested medicine %', v_batch.batch_number, v_batch.medicine_id, p_medicine_id;
  END IF;
  IF v_rec.id IS NOT NULL AND v_batch.batch_number <> v_rec.batch_number THEN
    RAISE EXCEPTION 'Source batch number mismatch (% expected)', v_rec.batch_number;
  END IF;
  IF v_batch.expiry_date <= CURRENT_DATE THEN
    RAISE EXCEPTION 'Cannot transfer expired batch % (expired %)', v_batch.batch_number, v_batch.expiry_date;
  END IF;

  v_eff_key := COALESCE(
    NULLIF(p_recommendation_key, ''),
    v_rec.recommendation_key,
    v_batch.batch_number || '::' || p_from_phc_id || '::' || p_to_phc_id
  );

  -- Serialize concurrent transfers sharing the same recommendation key or destination batch
  PERFORM pg_advisory_xact_lock(hashtext('transfer:' || v_eff_key));

  IF EXISTS (
    SELECT 1 FROM public.redistribution_transfers
    WHERE recommendation_key = v_eff_key AND status = 'completed'
  ) THEN
    RAISE EXCEPTION 'Duplicate transfer blocked for key %', v_eff_key;
  END IF;

  v_unreserved := v_batch.quantity - v_batch.reserved_quantity;
  IF v_unreserved < p_quantity THEN
    RAISE EXCEPTION 'Insufficient unreserved stock in batch % (% available)', v_batch.batch_number, v_unreserved;
  END IF;

  -- Deduct from donor batch
  UPDATE public.medicine_batches
  SET quantity = quantity - p_quantity, updated_at = NOW()
  WHERE id = v_batch.id;

  -- Credit recipient batch with explicit collision & attribute verification
  v_dest_batch_num := v_batch.batch_number || '-TR-' || REPLACE(p_to_phc_id, 'PHC-', '');
  PERFORM pg_advisory_xact_lock(hashtext('dest_batch:' || v_dest_batch_num));

  SELECT * INTO v_dest_batch
  FROM public.medicine_batches
  WHERE batch_number = v_dest_batch_num
  FOR UPDATE;

  IF FOUND THEN
    IF v_dest_batch.phc_id <> p_to_phc_id
       OR v_dest_batch.medicine_id <> p_medicine_id
       OR v_dest_batch.manufacturing_date <> v_batch.manufacturing_date
       OR v_dest_batch.expiry_date <> v_batch.expiry_date THEN
      RAISE EXCEPTION 'Destination batch collision on %: existing attributes do not match source transfer', v_dest_batch_num;
    END IF;

    UPDATE public.medicine_batches
    SET quantity = quantity + p_quantity, updated_at = NOW()
    WHERE id = v_dest_batch.id;
  ELSE
    INSERT INTO public.medicine_batches (
      batch_number, phc_id, medicine_id, quantity, reserved_quantity, manufacturing_date, expiry_date
    ) VALUES (
      v_dest_batch_num, p_to_phc_id, p_medicine_id, p_quantity, 0, v_batch.manufacturing_date, v_batch.expiry_date
    );
  END IF;

  -- Mark recommendation executed if present
  IF v_rec.id IS NOT NULL THEN
    UPDATE public.redistribution_recommendations
    SET status = 'executed',
        reviewed_by = COALESCE(reviewed_by, p_actor_user_id),
        reviewed_at = COALESCE(reviewed_at, NOW()),
        updated_at = NOW()
    WHERE id = v_rec.id;
  END IF;

  -- Record transfer audit row
  INSERT INTO public.redistribution_transfers (
    recommendation_id, recommendation_key, from_phc_id, to_phc_id, medicine_id,
    source_batch_id, batch_number, quantity, status, reason, actor_user_id
  ) VALUES (
    v_rec.id, v_eff_key, p_from_phc_id, p_to_phc_id, p_medicine_id,
    v_batch.id, v_batch.batch_number, p_quantity, 'completed', COALESCE(p_reason, ''), p_actor_user_id
  ) RETURNING * INTO v_transfer;

  RETURN v_transfer;
END;
$$;

REVOKE ALL ON FUNCTION public.execute_redistribution_transfer_atomic(UUID, TEXT, TEXT, TEXT, TEXT, UUID, INTEGER, TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.execute_redistribution_transfer_atomic(UUID, TEXT, TEXT, TEXT, TEXT, UUID, INTEGER, TEXT, UUID) TO service_role;

-- =========================================================
-- 13. RECURSION-SAFE RLS HELPERS & STRICT POLICIES
-- =========================================================

CREATE OR REPLACE FUNCTION public.is_approved_user()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid()
      AND approval_status = 'approved'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_approved_super_admin()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid()
      AND role = 'super_admin'
      AND approval_status = 'approved'
  );
$$;

CREATE OR REPLACE FUNCTION public.is_approved_phc_member(target_phc_id TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid()
      AND approval_status = 'approved'
      AND (role = 'super_admin' OR phc_id = target_phc_id)
  );
$$;

CREATE OR REPLACE FUNCTION public.is_approved_phc_admin_or_super(target_phc_id TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid()
      AND approval_status = 'approved'
      AND (role = 'super_admin' OR (role = 'phc_admin' AND phc_id = target_phc_id))
  );
$$;

REVOKE ALL ON FUNCTION public.is_approved_user() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_approved_user() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_approved_super_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_approved_super_admin() TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_approved_phc_member(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_approved_phc_member(TEXT) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.is_approved_phc_admin_or_super(TEXT) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_approved_phc_admin_or_super(TEXT) TO authenticated, service_role;

ALTER TABLE public.phcs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medicines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.phc_users ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medicine_batches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.consumption_history ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.inventory_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.forecasts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.redistribution_recommendations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.redistribution_transfers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_approvals ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medicine_requirements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.surplus_offers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.medicine_matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.exchange_connections ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "phcs_authenticated_read" ON public.phcs;
DROP POLICY IF EXISTS "phcs_approved_read" ON public.phcs;
CREATE POLICY "phcs_approved_read" ON public.phcs
  FOR SELECT USING (public.is_approved_user());

DROP POLICY IF EXISTS "medicines_authenticated_read" ON public.medicines;
DROP POLICY IF EXISTS "medicines_approved_read" ON public.medicines;
CREATE POLICY "medicines_approved_read" ON public.medicines
  FOR SELECT USING (public.is_approved_user());

DROP POLICY IF EXISTS "profiles_self_or_super_admin" ON public.profiles;
CREATE POLICY "profiles_self_or_super_admin" ON public.profiles
  FOR SELECT USING (auth.uid() = id OR public.is_approved_super_admin());

DROP POLICY IF EXISTS "phc_users_self_or_super_admin" ON public.phc_users;
CREATE POLICY "phc_users_self_or_super_admin" ON public.phc_users
  FOR SELECT USING (user_id = auth.uid() OR public.is_approved_super_admin());

DROP POLICY IF EXISTS "batches_own_phc_or_super_admin" ON public.medicine_batches;
DROP POLICY IF EXISTS "batches_own_phc_read" ON public.medicine_batches;
CREATE POLICY "batches_own_phc_read" ON public.medicine_batches
  FOR SELECT USING (public.is_approved_phc_member(phc_id));

DROP POLICY IF EXISTS "batches_own_phc_admin_write" ON public.medicine_batches;
CREATE POLICY "batches_own_phc_admin_write" ON public.medicine_batches
  FOR ALL USING (public.is_approved_phc_admin_or_super(phc_id))
  WITH CHECK (public.is_approved_phc_admin_or_super(phc_id));

DROP POLICY IF EXISTS "consumption_own_phc_or_super_admin" ON public.consumption_history;
DROP POLICY IF EXISTS "consumption_own_phc_read" ON public.consumption_history;
CREATE POLICY "consumption_own_phc_read" ON public.consumption_history
  FOR SELECT USING (public.is_approved_phc_member(phc_id));

DROP POLICY IF EXISTS "consumption_own_phc_write" ON public.consumption_history;
CREATE POLICY "consumption_own_phc_write" ON public.consumption_history
  FOR INSERT WITH CHECK (public.is_approved_phc_member(phc_id));

DROP POLICY IF EXISTS "consumption_own_phc_update" ON public.consumption_history;
CREATE POLICY "consumption_own_phc_update" ON public.consumption_history
  FOR UPDATE USING (public.is_approved_phc_member(phc_id))
  WITH CHECK (public.is_approved_phc_member(phc_id));

DROP POLICY IF EXISTS "alerts_own_phc_or_super_admin" ON public.inventory_alerts;
CREATE POLICY "alerts_own_phc_or_super_admin" ON public.inventory_alerts
  FOR SELECT USING (public.is_approved_phc_member(phc_id));

DROP POLICY IF EXISTS "forecasts_own_phc_or_super_admin" ON public.forecasts;
CREATE POLICY "forecasts_own_phc_or_super_admin" ON public.forecasts
  FOR SELECT USING (public.is_approved_phc_member(phc_id));

DROP POLICY IF EXISTS "recommendations_involved_phc_or_super_admin" ON public.redistribution_recommendations;
CREATE POLICY "recommendations_involved_phc_or_super_admin" ON public.redistribution_recommendations
  FOR SELECT USING (public.is_approved_phc_member(from_phc_id) OR public.is_approved_phc_member(to_phc_id));

DROP POLICY IF EXISTS "transfers_involved_phc_or_super_admin" ON public.redistribution_transfers;
CREATE POLICY "transfers_involved_phc_or_super_admin" ON public.redistribution_transfers
  FOR SELECT USING (public.is_approved_phc_member(from_phc_id) OR public.is_approved_phc_member(to_phc_id));

DROP POLICY IF EXISTS "notifications_recipient_only" ON public.notifications;
CREATE POLICY "notifications_recipient_only" ON public.notifications
  FOR SELECT USING (
    recipient_user_id = auth.uid()
    OR (
      recipient_user_id IS NULL
      AND recipient_phc_id IS NOT NULL
      AND public.is_approved_phc_member(recipient_phc_id)
    )
    OR public.is_approved_super_admin()
  );

DROP POLICY IF EXISTS "audit_logs_super_admin_only" ON public.audit_logs;
CREATE POLICY "audit_logs_super_admin_only" ON public.audit_logs
  FOR SELECT USING (public.is_approved_super_admin());

DROP POLICY IF EXISTS "admin_audit_super_admin_only" ON public.admin_audit_logs;
CREATE POLICY "admin_audit_super_admin_only" ON public.admin_audit_logs
  FOR SELECT USING (public.is_approved_super_admin());

DROP POLICY IF EXISTS "user_approvals_super_admin_only" ON public.user_approvals;
CREATE POLICY "user_approvals_super_admin_only" ON public.user_approvals
  FOR SELECT USING (public.is_approved_super_admin());

DROP POLICY IF EXISTS "requirements_approved_read" ON public.medicine_requirements;
CREATE POLICY "requirements_approved_read" ON public.medicine_requirements
  FOR SELECT USING (
    public.is_approved_phc_member(phc_id)
    OR (public.is_approved_user() AND status IN ('Open', 'Matching Found', 'Partially Fulfilled'))
  );

DROP POLICY IF EXISTS "offers_approved_read" ON public.surplus_offers;
CREATE POLICY "offers_approved_read" ON public.surplus_offers
  FOR SELECT USING (
    public.is_approved_phc_member(phc_id)
    OR (public.is_approved_user() AND status IN ('Available', 'Partially Reserved'))
  );

DROP POLICY IF EXISTS "matches_involved_read" ON public.medicine_matches;
CREATE POLICY "matches_involved_read" ON public.medicine_matches
  FOR SELECT USING (public.is_approved_phc_member(buyer_phc_id) OR public.is_approved_phc_member(seller_phc_id));

DROP POLICY IF EXISTS "exchanges_involved_read" ON public.exchange_connections;
CREATE POLICY "exchanges_involved_read" ON public.exchange_connections
  FOR SELECT USING (public.is_approved_phc_member(buyer_phc_id) OR public.is_approved_phc_member(seller_phc_id));

-- =========================================================
-- 14. SUPABASE REALTIME PUBLICATIONS
-- =========================================================
DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.notifications;
EXCEPTION WHEN duplicate_object OR undefined_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.inventory_alerts;
EXCEPTION WHEN duplicate_object OR undefined_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.redistribution_transfers;
EXCEPTION WHEN duplicate_object OR undefined_object THEN NULL;
END $$;

DO $$
BEGIN
  ALTER PUBLICATION supabase_realtime ADD TABLE public.exchange_connections;
EXCEPTION WHEN duplicate_object OR undefined_object THEN NULL;
END $$;

-- =========================================================
-- 15. INITIAL REFERENCE PHCs & MEDICINES SEED DATA
-- =========================================================

INSERT INTO public.phcs (id, name, district, state, address, latitude, longitude, contact_person, contact_phone, contact_email, population_served)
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

INSERT INTO public.medicines (id, name, generic_name, strength, dosage_form, equivalent_group, category, unit, min_stock_threshold, supplier, seasonal_tag)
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