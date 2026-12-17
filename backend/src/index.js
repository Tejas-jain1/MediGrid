import app from './app.js';
import { env, hasGeminiConfig, hasSupabaseConfig } from './config/env.js';

app.listen(env.port, () => {
  console.log(`MediGrid 2.0 API listening on http://localhost:${env.port}`);
  console.log(
    `Data source: ${hasSupabaseConfig ? 'Supabase PostgreSQL (configured)' : 'Shared Persistent Demo Store'}`
  );
  console.log(`Gemini AI: ${hasGeminiConfig ? 'Configured' : 'Rule-based fallback (GEMINI_API_KEY not set)'}`);
});
