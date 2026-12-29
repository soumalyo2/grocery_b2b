import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import bcrypt from 'bcryptjs';
import { env } from '../config/env';

const sourceDb = env.dbPath;
const tempDb = path.join(os.tmpdir(), `bulk-grocery-staff-auth-${Date.now()}.sqlite`);

fs.copyFileSync(sourceDb, tempDb);
if (fs.existsSync(`${sourceDb}-wal`)) fs.copyFileSync(`${sourceDb}-wal`, `${tempDb}-wal`);
if (fs.existsSync(`${sourceDb}-shm`)) fs.copyFileSync(`${sourceDb}-shm`, `${tempDb}-shm`);
env.dbPath = tempDb;

test('Staff Auth, Hub Isolation, Session Revocation & Super Admin Staff Accounts Suite', async (t) => {
  const { getDb, closeDb } = await import('../database/db');
  const { loginUser } = await import('../services/authService');
  const { createApp } = await import('../app');

  t.after(() => {
    closeDb();
    for (const suffix of ['', '-wal', '-shm']) {
      if (fs.existsSync(`${tempDb}${suffix}`)) fs.unlinkSync(`${tempDb}${suffix}`);
    }
  });

  const db = getDb();
  const hwh = db.prepare("SELECT id, code, name, branch_id FROM locations WHERE id = 'loc_howrah'").get() as any;
  const kol = db.prepare("SELECT id, code, name, branch_id FROM locations WHERE id = 'loc_kolkata'").get() as any;

  // Create a Super Admin user for testing Super Admin endpoints
  const saId = uuidv4();
  const saPhone = `99${String(Date.now()).slice(-8)}`;
  db.prepare(
    `INSERT INTO users (id, name, phone, password_hash, role, is_active)
     VALUES (?, 'Test Super Admin', ?, ?, 'SUPER_ADMIN', 1)`
  ).run(saId, saPhone, bcrypt.hashSync('Super@123', 10));
  const { token: saToken } = loginUser(saPhone, 'Super@123', ['SUPER_ADMIN']);

  const app = createApp();
  const server = app.listen(0);
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 1. Super Admin creates Howrah Hub staff -> STF-HWH-XXX, Cache-Control: no-store
    const staffPhone = `96${String(Date.now()).slice(-8)}`;
    const createRes = await fetch(`${baseUrl}/api/super-admin/staff`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${saToken}` },
      body: JSON.stringify({
        name: 'Anupam Ghosh',
        phone: staffPhone,
        email: 'anupam@mitraders.in',
        locationId: hwh.id,
        passwordMode: 'generate',
        mustChangePassword: true,
      }),
    });
    assert.equal(createRes.status, 201);
    assert.equal(createRes.headers.get('cache-control'), 'no-store');
    const createdBody = (await createRes.json()) as any;
    assert.ok(/^STF-HWH-\d{3}$/.test(createdBody.staff.staffCode));
    assert.ok(createdBody.temporaryPassword);
    const staffId = createdBody.staff.id as string;
    const staffCode = createdBody.staff.staffCode as string;
    const tempPwd = createdBody.temporaryPassword as string;

    // 2. Staff login with wrong password rejected (401 uniform error)
    const badLogin = await fetch(`${baseUrl}/api/auth/staff/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: staffCode, password: 'WrongPassword1' }),
    });
    assert.equal(badLogin.status, 401);

    // 3. Staff login with Phone AND with STF- code succeed, returning mustChangePassword: true
    const phoneLogin = await fetch(`${baseUrl}/api/auth/staff/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: staffPhone, password: tempPwd }),
    });
    assert.equal(phoneLogin.status, 200);
    const phoneLoginBody = (await phoneLogin.json()) as any;
    assert.equal(phoneLoginBody.user.mustChangePassword, true);
    assert.equal(phoneLoginBody.user.locationId, hwh.id);

    const codeLogin = await fetch(`${baseUrl}/api/auth/staff/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: staffCode, password: tempPwd }),
    });
    assert.equal(codeLogin.status, 200);
    const codeLoginBody = (await codeLogin.json()) as any;
    const initialToken = codeLoginBody.token as string;

    // 4. Forced first-login change password clears must_change_password & issues fresh token
    const chgRes = await fetch(`${baseUrl}/api/auth/staff/change-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${initialToken}` },
      body: JSON.stringify({ currentPassword: tempPwd, newPassword: 'NewStaff@2026' }),
    });
    assert.equal(chgRes.status, 200);
    const chgBody = (await chgRes.json()) as any;
    assert.equal(chgBody.user.mustChangePassword, false);
    const activeToken = chgBody.token as string;

    // Old token must now be 401 because session_version bumped
    const oldMe = await fetch(`${baseUrl}/api/auth/staff/me`, {
      headers: { Authorization: `Bearer ${initialToken}` },
    });
    assert.equal(oldMe.status, 401);

    // 5. Role boundaries: GODOWN_STAFF gets 403 on /api/super-admin/* and /api/admin/*
    const saProbe = await fetch(`${baseUrl}/api/super-admin/staff`, {
      headers: { Authorization: `Bearer ${activeToken}` },
    });
    assert.equal(saProbe.status, 403);

    const adminProbe = await fetch(`${baseUrl}/api/admin/bookings`, {
      headers: { Authorization: `Bearer ${activeToken}` },
    });
    assert.equal(adminProbe.status, 403);

    // 6. Strict Hub Isolation: Howrah staff POS context returns ONLY Howrah, and spoofed Kolkata invoice returns 403
    const ctxRes = await fetch(`${baseUrl}/api/v1/invoices/pos-context`, {
      headers: { Authorization: `Bearer ${activeToken}` },
    });
    assert.equal(ctxRes.status, 200);
    const ctxBody = (await ctxRes.json()) as any;
    assert.equal(ctxBody.godowns.length, 1);
    assert.equal(ctxBody.godowns[0].id, hwh.id);

    const kolProd = ctxBody.products[0];
    const hwhCust = ctxBody.customers[0];
    const kolRate = kolProd?.itemRates?.[0];

    if (kolProd && hwhCust && kolRate) {
      const spoofRes = await fetch(`${baseUrl}/api/v1/invoices`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${activeToken}` },
        body: JSON.stringify({
          branchId: hwh.branch_id,
          godownId: kol.id, // spoofed godown
          customerId: hwhCust.id,
          orderType: 'WALK_IN',
          items: [{ productId: kolProd.id, itemRateId: kolRate.id, qty: 1, unitPricePaise: kolRate.sellingPricePaise }],
          payments: [{ paymentMode: 'CASH', amountPaise: kolRate.sellingPricePaise }],
        }),
      });
      assert.equal(spoofRes.status, 403);

      // Valid Howrah bill stamps created_by_code = STF-HWH-XXX & created_by_name = Anupam Ghosh
      const validInvRes = await fetch(`${baseUrl}/api/v1/invoices`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${activeToken}` },
        body: JSON.stringify({
          branchId: hwh.branch_id,
          godownId: hwh.id,
          customerId: hwhCust.id,
          orderType: 'WALK_IN',
          items: [{ productId: kolProd.id, itemRateId: kolRate.id, qty: 1, unitPricePaise: kolRate.sellingPricePaise }],
          payments: [{ paymentMode: 'CASH', amountPaise: kolRate.sellingPricePaise }],
        }),
      });
      assert.equal(validInvRes.status, 201);
      const validInvBody = (await validInvRes.json()) as any;
      assert.equal(validInvBody.invoice.created_by_code, staffCode);
      assert.equal(validInvBody.invoice.created_by_name, 'Anupam Ghosh');
    }

    // 7. Session revocation on reset-password
    const resetRes = await fetch(`${baseUrl}/api/super-admin/staff/${staffId}/reset-password`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${saToken}` },
    });
    assert.equal(resetRes.status, 200);
    assert.equal(resetRes.headers.get('cache-control'), 'no-store');
    const resetBody = (await resetRes.json()) as any;
    assert.ok(resetBody.temporaryPassword);

    const revokedAfterReset = await fetch(`${baseUrl}/api/auth/staff/me`, {
      headers: { Authorization: `Bearer ${activeToken}` },
    });
    assert.equal(revokedAfterReset.status, 401);

    // Log back in with reset temp password
    const relogin = await fetch(`${baseUrl}/api/auth/staff/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: staffCode, password: resetBody.temporaryPassword }),
    });
    assert.equal(relogin.status, 200);
    const token2 = ((await relogin.json()) as any).token as string;

    // 8. Session revocation on hub reassignment (requires auditReason >= 5 chars)
    const badReassign = await fetch(`${baseUrl}/api/super-admin/staff/${staffId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${saToken}` },
      body: JSON.stringify({ locationId: kol.id, auditReason: 'no' }),
    });
    assert.equal(badReassign.status, 400);

    const reassignRes = await fetch(`${baseUrl}/api/super-admin/staff/${staffId}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${saToken}` },
      body: JSON.stringify({ locationId: kol.id, auditReason: 'Transferred to Kolkata Central' }),
    });
    assert.equal(reassignRes.status, 200);

    const revokedAfterReassign = await fetch(`${baseUrl}/api/auth/staff/me`, {
      headers: { Authorization: `Bearer ${token2}` },
    });
    assert.equal(revokedAfterReassign.status, 401);

    // 9. Deactivation revokes active session
    const relogin2 = await fetch(`${baseUrl}/api/auth/staff/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ identifier: staffCode, password: resetBody.temporaryPassword }),
    });
    assert.equal(relogin2.status, 200);
    const token3 = ((await relogin2.json()) as any).token as string;

    const deactRes = await fetch(`${baseUrl}/api/super-admin/staff/${staffId}/status`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${saToken}` },
      body: JSON.stringify({ isActive: false, auditReason: 'End of shift' }),
    });
    assert.equal(deactRes.status, 200);

    const revokedAfterDeact = await fetch(`${baseUrl}/api/auth/staff/me`, {
      headers: { Authorization: `Bearer ${token3}` },
    });
    assert.equal(revokedAfterDeact.status, 401);
  } finally {
    server.close();
  }
});
