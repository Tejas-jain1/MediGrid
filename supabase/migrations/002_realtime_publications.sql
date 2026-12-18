-- MediGrid Realtime Publications & Replica Identity (002_realtime_publications.sql)
-- Ensures all user dashboard updates (batches, consumption, requirements, offers,
-- exchanges, redistributions, profiles, PHCs, medicines) stream to Admin in real time.

ALTER TABLE public.profiles REPLICA IDENTITY FULL;
ALTER TABLE public.phcs REPLICA IDENTITY FULL;
ALTER TABLE public.medicines REPLICA IDENTITY FULL;
ALTER TABLE public.medicine_batches REPLICA IDENTITY FULL;
ALTER TABLE public.consumption_history REPLICA IDENTITY FULL;
ALTER TABLE public.inventory_alerts REPLICA IDENTITY FULL;
ALTER TABLE public.redistribution_recommendations REPLICA IDENTITY FULL;
ALTER TABLE public.redistribution_transfers REPLICA IDENTITY FULL;
ALTER TABLE public.medicine_requirements REPLICA IDENTITY FULL;
ALTER TABLE public.surplus_offers REPLICA IDENTITY FULL;
ALTER TABLE public.medicine_matches REPLICA IDENTITY FULL;
ALTER TABLE public.exchange_connections REPLICA IDENTITY FULL;
ALTER TABLE public.notifications REPLICA IDENTITY FULL;
ALTER TABLE public.audit_logs REPLICA IDENTITY FULL;
ALTER TABLE public.admin_audit_logs REPLICA IDENTITY FULL;
ALTER TABLE public.user_approvals REPLICA IDENTITY FULL;

DO $$
DECLARE
  tbl TEXT;
  tables TEXT[] := ARRAY[
    'profiles',
    'phcs',
    'medicines',
    'medicine_batches',
    'consumption_history',
    'inventory_alerts',
    'redistribution_recommendations',
    'redistribution_transfers',
    'medicine_requirements',
    'surplus_offers',
    'medicine_matches',
    'exchange_connections',
    'notifications',
    'audit_logs',
    'admin_audit_logs',
    'user_approvals'
  ];
BEGIN
  FOREACH tbl IN ARRAY tables LOOP
    BEGIN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', tbl);
    EXCEPTION WHEN duplicate_object OR undefined_object THEN
      NULL;
    END;
  END LOOP;
END $$;
