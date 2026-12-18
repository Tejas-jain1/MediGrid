import { createClient } from '@supabase/supabase-js';
import { env, hasSupabaseConfig } from '../config/env.js';

let supabaseClient = null;

if (hasSupabaseConfig) {
  supabaseClient = createClient(env.supabaseUrl, env.supabaseServiceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

export function getSupabaseClient() {
  if (!supabaseClient && env.supabaseUrl && env.supabaseServiceKey) {
    supabaseClient = createClient(env.supabaseUrl, env.supabaseServiceKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return supabaseClient;
}
