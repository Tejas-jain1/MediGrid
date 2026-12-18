import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const supabaseUrl = (process.env.SUPABASE_URL || '').trim();
const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
const adminEmail = (process.env.BOOTSTRAP_ADMIN_EMAIL || '').trim().toLowerCase();
const adminPassword = (process.env.BOOTSTRAP_ADMIN_PASSWORD || '').trim();
const adminName = (process.env.BOOTSTRAP_ADMIN_NAME || 'MediGrid Super Admin').trim();

if (!supabaseUrl || !serviceKey) {
  console.error('ERROR: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in supabase/.env');
  process.exit(1);
}

if (!adminEmail || !adminPassword || adminPassword.length < 8) {
  console.error(
    'ERROR: Set BOOTSTRAP_ADMIN_EMAIL and BOOTSTRAP_ADMIN_PASSWORD (min 8 chars) in environment before running this script.'
  );
  process.exit(1);
}

const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

async function run() {
  const { data: listData, error: listErr } = await supabase.auth.admin.listUsers();
  if (listErr) throw listErr;

  let user = (listData?.users || []).find((u) => u.email?.toLowerCase() === adminEmail);

  if (!user) {
    const { data: created, error: createErr } = await supabase.auth.admin.createUser({
      email: adminEmail,
      password: adminPassword,
      email_confirm: true,
    });
    if (createErr) throw createErr;
    user = created.user;
    console.log(`Created Supabase Auth user for Super Admin: ${adminEmail}`);
  } else {
    const { error: updErr } = await supabase.auth.admin.updateUserById(user.id, {
      password: adminPassword,
      email_confirm: true,
    });
    if (updErr) throw updErr;
    console.log(`Updated existing Supabase Auth user for Super Admin: ${adminEmail}`);
  }

  const nowIso = new Date().toISOString();
  const { error: profErr } = await supabase.from('profiles').upsert({
    id: user.id,
    full_name: adminName,
    email: adminEmail,
    mobile: '',
    designation: 'System Super Administrator',
    role: 'super_admin',
    requested_role: 'super_admin',
    phc_id: null,
    phc_name: 'MediGrid Central Command',
    district: 'All Districts',
    state: 'National Grid',
    staff_id: 'MG-SUPER-001',
    approval_status: 'approved',
    approved_by: user.id,
    approved_at: nowIso,
    updated_at: nowIso,
  });

  if (profErr) throw profErr;
  console.log(`Super Admin profile ensured (role=super_admin, approval_status=approved) for ${adminEmail}`);
}

run().catch((err) => {
  console.error('Bootstrap failed:', err.message);
  process.exit(1);
});
