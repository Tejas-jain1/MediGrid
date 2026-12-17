import assert from 'node:assert/strict';

// Ensure test environment BEFORE importing app/env modules (cross-platform Windows/Linux)
process.env.NODE_ENV = 'test';
process.env.SESSION_SECRET = 'medigrid-automated-test-secret';

const { default: app } = await import('../src/app.js');

const server = await new Promise((resolve) => {
  const srv = app.listen(0, '127.0.0.1', () => resolve(srv));
});

const port = server.address().port;
const BASE = `http://127.0.0.1:${port}/api`;

let passed = 0;
let failed = 0;

async function req(path, { method = 'GET', token = '', body = undefined, headers = {} } = {}) {
  const res = await fetch(`${BASE}${path}`, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...headers,
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function test(name, fn) {
  try {
    await fn();
    console.log(`PASS: ${name}`);
    passed += 1;
  } catch (err) {
    console.error(`FAIL: ${name}\n  -> ${err.stack || err.message}`);
    failed += 1;
  }
}

async function login(email, password = 'MediGrid@2026') {
  const res = await req('/auth/login', {
    method: 'POST',
    body: { email, password },
  });
  assert.equal(res.status, 200, `Expected login 200 for ${email}, got ${res.status}: ${JSON.stringify(res.data)}`);
  return res.data;
}

function daysFromTodayIso(offset) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() + offset);
  return d.toISOString().slice(0, 10);
}

try {
  // 1. Health & Unauthenticated checks
  await test('Health endpoint reports API status & memory_demo mode in test env', async () => {
    const res = await req('/health');
    assert.equal(res.status, 200);
    assert.equal(res.data.status, 'ok');
    assert.equal(res.data.storageMode, 'memory_demo');
  });

  await test('Protected endpoints reject unauthenticated requests with 401', async () => {
    const endpoints = ['/dashboard', '/phcs', '/medicines', '/batches', '/expiry', '/forecasts', '/redistributions'];
    for (const ep of endpoints) {
      const r = await req(ep);
      assert.equal(r.status, 401, `Expected 401 for ${ep}, got ${r.status}`);
    }
  });

  // 2. Authentication, Pending Approval, Role Escalation Prevention
  const superLogin = await login('superadmin@medigrid.demo');
  const superToken = superLogin.token;
  const jaipurAdminToken = (await login('admin.jaipur@medigrid.demo')).token;
  const ajmerAdminToken = (await login('admin.ajmer@medigrid.demo')).token;
  const jaipurStaffToken = (await login('pharma.jaipur@medigrid.demo')).token;

  await test('Login with invalid credentials returns 401', async () => {
    const r = await req('/auth/login', {
      method: 'POST',
      body: { email: 'superadmin@medigrid.demo', password: 'WrongPassword!' },
    });
    assert.equal(r.status, 401);
  });

  await test('Public self-registration blocks super_admin role with 403', async () => {
    const r = await req('/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Hacker',
        email: 'hacker@medigrid.demo',
        password: 'Password@123',
        confirmPassword: 'Password@123',
        phcId: 'PHC-JPR',
        requestedRole: 'super_admin',
      },
    });
    assert.equal(r.status, 403);
  });

  let tempUserId = null;
  await test('Registration creates pending user; login blocked until Super Admin approval', async () => {
    const reg = await req('/auth/register', {
      method: 'POST',
      body: {
        fullName: 'Test Pharmacist Automated',
        email: 'auto.pharma@medigrid.demo',
        password: 'Password@123',
        confirmPassword: 'Password@123',
        phcId: 'PHC-AJM',
        requestedRole: 'phc_staff',
      },
    });
    assert.equal(reg.status, 201);
    assert.equal(reg.data.user.approvalStatus, 'pending');
    tempUserId = reg.data.user.id;

    const pendingLogin = await req('/auth/login', {
      method: 'POST',
      body: { email: 'auto.pharma@medigrid.demo', password: 'Password@123' },
    });
    assert.equal(pendingLogin.status, 403);
    assert.equal(pendingLogin.data.approvalStatus, 'pending');

    const nonAdminApprove = await req(`/users/${tempUserId}/approve`, {
      method: 'POST',
      token: jaipurAdminToken,
      body: { role: 'phc_staff', phcId: 'PHC-AJM' },
    });
    assert.equal(nonAdminApprove.status, 403);

    const adminApprove = await req(`/users/${tempUserId}/approve`, {
      method: 'POST',
      token: superToken,
      body: { role: 'phc_staff', phcId: 'PHC-AJM' },
    });
    assert.equal(adminApprove.status, 200);
    assert.equal(adminApprove.data.user.approvalStatus, 'approved');

    const approvedLogin = await login('auto.pharma@medigrid.demo', 'Password@123');
    assert.equal(approvedLogin.user.phcId, 'PHC-AJM');

    const logoutRes = await req('/auth/logout', { method: 'POST', token: approvedLogin.token });
    assert.equal(logoutRes.status, 200);
  });

  await test('Suspended user cannot log in (403)', async () => {
    assert.ok(tempUserId);
    const susp = await req(`/users/${tempUserId}/suspend`, {
      method: 'POST',
      token: superToken,
      body: { reason: 'Security test suspension' },
    });
    assert.equal(susp.status, 200);

    const loginRes = await req('/auth/login', {
      method: 'POST',
      body: { email: 'auto.pharma@medigrid.demo', password: 'Password@123' },
    });
    assert.equal(loginRes.status, 403);
    assert.equal(loginRes.data.approvalStatus, 'suspended');
  });

  // 3. RBAC & PHC Data Isolation
  await test('PHC Admin & Staff cannot access other PHCs private inventory, batches, or forecasts', async () => {
    const r1 = await req('/phcs/PHC-AJM/inventory', { token: jaipurAdminToken });
    assert.equal(r1.status, 403);

    const r2 = await req('/batches?phcId=PHC-AJM', { token: jaipurStaffToken });
    assert.equal(r2.status, 403);

    const r3 = await req('/forecasts/PHC-AJM/MED-101', { token: jaipurStaffToken });
    assert.equal(r3.status, 403);

    const r4 = await req('/users', { token: jaipurStaffToken });
    assert.equal(r4.status, 403);

    const r5 = await req('/batches', {
      method: 'POST',
      token: jaipurAdminToken,
      body: {
        batchNumber: 'ILLEGAL-X-PHC',
        phcId: 'PHC-AJM',
        medicineId: 'MED-101',
        quantity: 50,
        manufacturingDate: daysFromTodayIso(-30),
        expiryDate: daysFromTodayIso(120),
      },
    });
    assert.equal(r5.status, 403);
  });

  // 4. Dashboard sub-endpoints
  await test('Dashboard root, stats, alerts, and stock-summary endpoints return 200', async () => {
    for (const ep of ['/dashboard', '/dashboard/stats', '/dashboard/alerts', '/dashboard/stock-summary']) {
      const r = await req(ep, { token: superToken });
      assert.equal(r.status, 200, `${ep} failed with ${r.status}`);
    }
  });

  // 5. PHC & Medicine CRUD + Zod validation
  await test('Super Admin PHC and Medicine CRUD + Zod 400 validation work cleanly', async () => {
    const badPhc = await req('/phcs', {
      method: 'POST',
      token: superToken,
      body: { id: 'PHC-BAD', name: 'X' },
    });
    assert.equal(badPhc.status, 400);

    const createPhcRes = await req('/phcs', {
      method: 'POST',
      token: superToken,
      body: {
        id: 'PHC-TEST',
        name: 'Test Rural PHC',
        district: 'Jaipur',
        state: 'Rajasthan',
        address: 'Sector 9 Test Nagar, Jaipur',
        latitude: 26.9,
        longitude: 75.8,
        contactPerson: 'Dr. Test',
        contactPhone: '+91-99999-00001',
        contactEmail: 'test.phc@medigrid.demo',
        populationServed: 15000,
      },
    });
    assert.equal(createPhcRes.status, 201);

    const patchPhcRes = await req('/phcs/PHC-TEST', {
      method: 'PATCH',
      token: superToken,
      body: { populationServed: 18500 },
    });
    assert.equal(patchPhcRes.status, 200);
    assert.equal(patchPhcRes.data.populationServed, 18500);

    const createMedRes = await req('/medicines', {
      method: 'POST',
      token: superToken,
      body: {
        id: 'MED-999',
        name: 'Zinc Sulfate 20mg',
        category: 'Electrolytes',
        supplier: 'State Drug Depot',
        minStockThreshold: 120,
      },
    });
    assert.equal(createMedRes.status, 201);

    const delMedRes = await req('/medicines/MED-999', { method: 'DELETE', token: superToken });
    assert.equal(delMedRes.status, 200);

    const delPhcRes = await req('/phcs/PHC-TEST', { method: 'DELETE', token: superToken });
    assert.equal(delPhcRes.status, 200);
  });

  // 6. Batch validation & concurrent atomic stock adjustments
  let testBatchId = null;
  await test('Batch validation rejects negative quantity and invalid dates', async () => {
    const negRes = await req('/batches', {
      method: 'POST',
      token: jaipurAdminToken,
      body: {
        batchNumber: 'NEG-001',
        medicineId: 'MED-101',
        quantity: -5,
        manufacturingDate: daysFromTodayIso(-10),
        expiryDate: daysFromTodayIso(180),
      },
    });
    assert.equal(negRes.status, 400);

    const dateRes = await req('/batches', {
      method: 'POST',
      token: jaipurAdminToken,
      body: {
        batchNumber: 'DATE-001',
        medicineId: 'MED-101',
        quantity: 100,
        manufacturingDate: daysFromTodayIso(10),
        expiryDate: daysFromTodayIso(-5),
      },
    });
    assert.equal(dateRes.status, 400);

    const validRes = await req('/batches', {
      method: 'POST',
      token: jaipurAdminToken,
      body: {
        batchNumber: 'CONC-BATCH-101',
        medicineId: 'MED-101',
        quantity: 200,
        manufacturingDate: daysFromTodayIso(-30),
        expiryDate: daysFromTodayIso(90),
      },
    });
    assert.equal(validRes.status, 201);
    testBatchId = validRes.data.id;
  });

  await test('Concurrent atomic stock updates serialize safely without lost updates or negative stock', async () => {
    assert.ok(testBatchId);
    const updates = Array.from({ length: 10 }, () =>
      req(`/batches/${testBatchId}`, {
        method: 'PATCH',
        token: jaipurAdminToken,
        body: { delta: -10 },
      })
    );
    const results = await Promise.all(updates);
    for (const r of results) {
      assert.equal(r.status, 200);
    }

    const fetched = await req(`/batches/${testBatchId}`, { token: jaipurAdminToken });
    assert.equal(fetched.status, 200);
    assert.equal(fetched.data.batch.quantity, 100);

    const overDeduct = await req(`/batches/${testBatchId}`, {
      method: 'PATCH',
      token: jaipurAdminToken,
      body: { delta: -500 },
    });
    assert.equal(overDeduct.status, 400);
  });

  // 7. Expiry Calculations
  await test('Expiry endpoints classify statuses accurately and retrieve single batch detail', async () => {
    const summaryRes = await req('/expiry/summary', { token: superToken });
    assert.equal(summaryRes.status, 200);
    assert.ok(summaryRes.data.summary.expiredBatchesCount >= 1);

    const listRes = await req('/batches/expiry', { token: superToken });
    assert.equal(listRes.status, 200);
    assert.ok(listRes.data.batches.every((b) => b.alertLevel !== 'Safe'));

    const singleRes = await req(`/expiry/${testBatchId}`, { token: jaipurAdminToken });
    assert.equal(singleRes.status, 200);
    assert.equal(singleRes.data.batch.alertLevel, 'Safe');
  });

  // 8. Consumption & Forecast Calculations (zero consumption, insufficient history, surge)
  await test('Forecast engine handles zero consumption safely and applies seasonal surge scenarios', async () => {
    await req('/medicines', {
      method: 'POST',
      token: superToken,
      body: {
        id: 'MED-ZERO',
        name: 'Zero Use Saline 500ml',
        category: 'IV Fluids',
        supplier: 'State Depot',
        minStockThreshold: 50,
      },
    });

    const zeroLog = await req('/consumption', {
      method: 'POST',
      token: ajmerAdminToken,
      body: {
        phcId: 'PHC-AJM',
        medicineId: 'MED-ZERO',
        logDate: daysFromTodayIso(-1),
        unitsConsumed: 0,
      },
    });
    assert.equal(zeroLog.status, 201);

    const zeroBatch = await req('/batches', {
      method: 'POST',
      token: ajmerAdminToken,
      body: {
        batchNumber: 'ZERO-CONS-108',
        medicineId: 'MED-ZERO',
        quantity: 60,
        manufacturingDate: daysFromTodayIso(-20),
        expiryDate: daysFromTodayIso(120),
      },
    });
    assert.equal(zeroBatch.status, 201);

    const fcZero = await req('/forecasts/PHC-AJM/MED-ZERO', { token: ajmerAdminToken });
    assert.equal(fcZero.status, 200);
    assert.equal(fcZero.data.forecast.riskLevel, 'No Consumption');
    assert.equal(fcZero.data.forecast.daysUntilStockout, null);

    const base = await req('/forecasts?scenario=baseline', { token: superToken });
    const dengue = await req('/forecasts?scenario=dengue', { token: superToken });
    assert.equal(base.status, 200);
    assert.equal(dengue.status, 200);

    const med101Base = base.data.forecasts.find((f) => f.phcId === 'PHC-002' && f.medicineId === 'MED-101');
    const med101Dengue = dengue.data.forecasts.find((f) => f.phcId === 'PHC-002' && f.medicineId === 'MED-101');
    assert.ok(med101Base && med101Dengue);
    assert.ok(med101Dengue.adjustedDailyConsumption > med101Base.adjustedDailyConsumption);
  });

  // 9. Redistribution recommend -> approve -> execute -> duplicate prevention -> reject -> expired block
  await test('Redistribution workflow approves, executes once atomically, prevents duplicates, and blocks expired transfers', async () => {
    const recRes = await req('/redistributions/recommend', {
      method: 'POST',
      token: superToken,
      body: { scenario: 'baseline' },
    });
    assert.equal(recRes.status, 201);
    const list = recRes.data.recommendations;
    assert.ok(list.length >= 2, 'Expected at least 2 redistribution recommendations');

    const rec1 = list[0];
    const rec2 = list[1];

    // Staff cannot approve
    const staffApp = await req(`/redistributions/${encodeURIComponent(rec1.id)}/approve`, {
      method: 'POST',
      token: jaipurStaffToken,
    });
    assert.equal(staffApp.status, 403);

    // Super Admin approves rec1
    const approveRes = await req(`/redistributions/${encodeURIComponent(rec1.id)}/approve`, {
      method: 'POST',
      token: superToken,
    });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.data.recommendation.status, 'approved');

    // Execute concurrently twice — exactly 1 must succeed, 1 must fail with 409 Conflict
    const [exA, exB] = await Promise.all([
      req(`/redistributions/${encodeURIComponent(rec1.id)}/execute`, { method: 'POST', token: superToken }),
      req(`/redistributions/${encodeURIComponent(rec1.id)}/execute`, { method: 'POST', token: superToken }),
    ]);
    const statuses = [exA.status, exB.status].sort();
    assert.deepEqual(statuses, [201, 409], `Expected [201, 409], got ${JSON.stringify(statuses)}`);

    // Reject rec2 and confirm executing it fails with 409
    const rejRes = await req(`/redistributions/${encodeURIComponent(rec2.id)}/reject`, {
      method: 'POST',
      token: superToken,
      body: { reason: 'Retaining emergency buffer' },
    });
    assert.equal(rejRes.status, 200);
    const execRejected = await req(`/redistributions/${encodeURIComponent(rec2.id)}/execute`, {
      method: 'POST',
      token: superToken,
    });
    assert.equal(execRejected.status, 409);

    // Expired batch transfer must be blocked with 400
    const expBatch = await req('/batches', {
      method: 'POST',
      token: jaipurAdminToken,
      body: {
        batchNumber: 'EXP-BLOCK-999',
        medicineId: 'MED-101',
        quantity: 40,
        manufacturingDate: daysFromTodayIso(-180),
        expiryDate: daysFromTodayIso(-2),
      },
    });
    assert.equal(expBatch.status, 201);

    const expiredTransfer = await req('/redistributions/execute', {
      method: 'POST',
      token: superToken,
      body: {
        fromPhcId: 'PHC-JPR',
        toPhcId: 'PHC-AJM',
        medicineId: 'MED-101',
        batchId: expBatch.data.id,
        batchNumber: 'EXP-BLOCK-999',
        quantity: 20,
      },
    });
    assert.equal(expiredTransfer.status, 400);

    const histRes = await req('/redistributions/history', { token: superToken });
    assert.equal(histRes.status, 200);
    assert.ok(histRes.data.history.length >= 1);
  });

  // 10. Notifications & AI grounded explanation
  await test('Notifications persist, mark single/all read work, and AI validates PHC authorization', async () => {
    const notifRes = await req('/notifications', { token: superToken });
    assert.equal(notifRes.status, 200);
    if (notifRes.data.notifications.length > 0) {
      const firstId = notifRes.data.notifications[0].id;
      const markOne = await req(`/notifications/${firstId}/read`, { method: 'PATCH', token: superToken });
      assert.equal(markOne.status, 200);
    }
    const markAll = await req('/notifications/read-all', { method: 'PATCH', token: superToken });
    assert.equal(markAll.status, 200);

    const aiOk = await req('/ai/explain', {
      method: 'POST',
      token: jaipurAdminToken,
      body: {
        contextType: 'expiry',
        id: testBatchId,
        payload: { batchNumber: 'CONC-BATCH-101' },
      },
    });
    assert.equal(aiOk.status, 200);
    assert.ok(aiOk.data.verifiedFacts);

    const aiForbidden = await req('/ai/explain', {
      method: 'POST',
      token: ajmerAdminToken,
      body: {
        contextType: 'expiry',
        id: testBatchId,
        payload: { batchNumber: 'CONC-BATCH-101' },
      },
    });
    assert.equal(aiForbidden.status, 403);
  });

  // 11. Oversized payload limit (>100KB -> 413)
  await test('Payload size limit (>100KB) returns 413', async () => {
    const huge = 'A'.repeat(120 * 1024);
    const r = await req('/ai/explain', {
      method: 'POST',
      token: superToken,
      body: { contextType: 'alert', payload: { text: huge } },
    });
    assert.equal(r.status, 413);
  });

  console.log(`\nTotal Passed: ${passed}, Failed: ${failed}`);
  if (failed > 0) process.exitCode = 1;
} finally {
  server.close();
}
