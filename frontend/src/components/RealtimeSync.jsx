import { useEffect, useRef } from 'react';
import { hasFrontendSupabase, supabaseFrontend } from '../lib/supabase';
import { useAuth } from '../context/AuthContext';

const REALTIME_TABLES = [
  'medicine_batches',
  'consumption_history',
  'phcs',
  'medicines',
  'profiles',
  'medicine_requirements',
  'surplus_offers',
  'medicine_matches',
  'exchange_connections',
  'redistribution_recommendations',
  'redistribution_transfers',
  'inventory_alerts',
  'admin_audit_logs',
];

export default function RealtimeSync({ onDataChange, onStatusChange }) {
  const { user } = useAuth();
  const debounceRef = useRef(null);

  useEffect(() => {
    if (!user || !hasFrontendSupabase || !supabaseFrontend) {
      onStatusChange?.('offline');
      return;
    }

    onStatusChange?.('connecting');
    const channel = supabaseFrontend.channel(`medigrid-live-${user.id}`);

    const scheduleRefresh = () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      debounceRef.current = setTimeout(() => {
        onDataChange?.();
      }, 250);
    };

    for (const table of REALTIME_TABLES) {
      channel.on(
        'postgres_changes',
        { event: '*', schema: 'public', table },
        scheduleRefresh
      );
    }

    channel.subscribe((status) => {
      if (status === 'SUBSCRIBED') {
        onStatusChange?.('live');
      } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
        onStatusChange?.('reconnecting');
      }
    });

    return () => {
      if (debounceRef.current) clearTimeout(debounceRef.current);
      supabaseFrontend.removeChannel(channel);
    };
  }, [user, onDataChange, onStatusChange]);

  return null;
}
