import dotenv from 'dotenv';
import path from 'path';
import { fileURLToPath } from 'url';
import { createClient } from '@supabase/supabase-js';
import { createSeedData } from '../src/db/seedData.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const supabaseUrl = (process.env.SUPABASE_URL || '').trim();
const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();

if (!supabaseUrl || !serviceKey) {
  console.error('ERROR: SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in backend/.env');
  process.exit(1);
}

const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

async function run() {
  const seed = createSeedData();

  console.log('Seeding PHCs...');
  const { error: phcErr } = await supabase.from('phcs').upsert(
    seed.phcs.map((p) => ({
      id: p.id,
      name: p.name,
      district: p.district,
      state: p.state || 'Rajasthan',
      address: p.address,
      latitude: p.latitude,
      longitude: p.longitude,
      contact_person: p.contactPerson,
      contact_phone: p.contactPhone,
      contact_email: p.contactEmail,
      population_served: p.populationServed,
    })),
    { onConflict: 'id' }
  );
  if (phcErr) throw phcErr;

  console.log('Seeding Medicines...');
  const { error: medErr } = await supabase.from('medicines').upsert(
    seed.medicines.map((m) => ({
      id: m.id,
      name: m.name,
      generic_name: m.genericName,
      strength: m.strength,
      dosage_form: m.dosageForm,
      equivalent_group: m.equivalentGroup,
      category: m.category,
      unit: m.unit,
      min_stock_threshold: m.minStockThreshold,
      supplier: m.supplier,
      seasonal_tag: m.seasonalTag,
    })),
    { onConflict: 'id' }
  );
  if (medErr) throw medErr;

  console.log('Seeding Medicine Batches (synthetic demo inventory)...');
  const { error: batchErr } = await supabase.from('medicine_batches').upsert(
    seed.batches.map((b) => ({
      batch_number: b.batchNumber,
      phc_id: b.phcId,
      medicine_id: b.medicineId,
      quantity: b.quantity,
      reserved_quantity: b.reservedQuantity || 0,
      manufacturing_date: b.manufacturingDate,
      expiry_date: b.expiryDate,
    })),
    { onConflict: 'batch_number' }
  );
  if (batchErr) throw batchErr;

  console.log('Seeding Historical Consumption (clearly marked is_synthetic_demo=true)...');
  const { error: consErr } = await supabase.from('consumption_history').upsert(
    seed.consumptionHistory.map((c) => ({
      phc_id: c.phcId,
      medicine_id: c.medicineId,
      log_date: c.logDate,
      units_consumed: c.unitsConsumed,
      is_synthetic_demo: true,
    })),
    { onConflict: 'phc_id,medicine_id,log_date' }
  );
  if (consErr) throw consErr;

  console.log('Supabase seed completed successfully!');
}

run().catch((err) => {
  console.error('Supabase seed failed:', err.message);
  process.exit(1);
});
