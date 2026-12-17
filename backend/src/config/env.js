import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../../.env') });

export const env = {
  port: Number(process.env.PORT) || 5000,
  nodeEnv: process.env.NODE_ENV || 'development',
  frontendOrigin: (process.env.FRONTEND_ORIGIN || 'http://localhost:5173').trim(),
  allowedOrigins: (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean),
  sessionSecret: (process.env.SESSION_SECRET || 'medigrid-dev-local-session-secret-2026').trim(),
  requireSupabase: process.env.REQUIRE_SUPABASE === 'true',
  supabaseUrl: (process.env.SUPABASE_URL || '').trim(),
  supabaseAnonKey: (process.env.SUPABASE_ANON_KEY || '').trim(),
  supabaseServiceKey: (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim(),
  geminiApiKey: (process.env.GEMINI_API_KEY || '').trim(),
  geminiModel: (process.env.GEMINI_MODEL || 'gemini-2.5-flash').trim(),
};

export const hasSupabaseConfig = Boolean(env.supabaseUrl && env.supabaseServiceKey);
export const hasSupabaseAuthConfig = Boolean(
  env.supabaseUrl && env.supabaseAnonKey && env.supabaseServiceKey
);
export const hasGeminiConfig = Boolean(env.geminiApiKey);
