function getEnv(name, fallback = '') {
  try {
    if (typeof Deno !== 'undefined' && Deno?.env?.get) {
      return (Deno.env.get(name) ?? fallback).trim();
    }
  } catch {
    // ignore
  }
  if (typeof process !== 'undefined' && process?.env) {
    return (process.env[name] ?? fallback).trim();
  }
  return fallback;
}

export const env = {
  port: Number(getEnv('PORT', '8000')) || 8000,
  nodeEnv: getEnv('NODE_ENV', 'production') || 'production',
  frontendOrigin: getEnv('FRONTEND_ORIGIN', 'http://localhost:5173'),
  allowedOrigins: getEnv('ALLOWED_ORIGINS', '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  sessionSecret: getEnv('SESSION_SECRET', 'medigrid-edge-session-secret'),
  requireSupabase: true,
  supabaseUrl: getEnv('SUPABASE_URL', ''),
  supabaseAnonKey: getEnv('SUPABASE_ANON_KEY', ''),
  supabaseServiceKey: getEnv('SUPABASE_SERVICE_ROLE_KEY', ''),
  geminiApiKey: getEnv('GEMINI_API_KEY', ''),
  geminiModel: getEnv('GEMINI_MODEL', 'gemini-2.5-flash') || 'gemini-2.5-flash',
};

export const hasSupabaseConfig = Boolean(env.supabaseUrl && env.supabaseServiceKey);
export const hasSupabaseAuthConfig = Boolean(
  env.supabaseUrl && env.supabaseAnonKey && env.supabaseServiceKey
);
export const hasGeminiConfig = Boolean(env.geminiApiKey);
