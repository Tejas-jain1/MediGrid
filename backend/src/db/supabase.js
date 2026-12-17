import { createClient } from '@supabase/supabase-js';
import { env, hasSupabaseConfig } from '../config/env.js';

let supabaseClient = null;

if (hasSupabaseConfig) {
  supabaseClient = createClient(env.supabaseUrl, env.supabaseServiceKey, {
    auth: { persistSession: false },
  });
}

export function getSupabaseClient() {
  return supabaseClient;
}
