import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { env } from '../config/env';

const sourceDb = env.dbPath;
const tempDb = path.join(os.tmpdir(), `bulk-grocery-customers-${Date.now()}.sqlite`);

fs.copyFileSync(sourceDb, tempDb);
if (fs.existsSync(`${sourceDb}-wal`)) fs.copyFileSync(`${sourceDb}-wal`, `${tempDb}-wal`);
if (fs.existsSync(`${sourceDb}-shm`)) fs.copyFileSync(`${sourceDb}-shm`, `${tempDb}-shm`);
env.dbPath = tempDb;

test('Hub Customers onboarding, due ledger, password reset & cross-hub isolation', async (t) => {
  const { getDb, closeDb } = await import('../database/db');
  const {
    createHubCustomer,
    checkCustomerPhone,
    getHubCustomerDetail,
    listCustomerOrders,
    listCustomerDues,
    resetHubCustomerPassword,
    archiveCustomer,
    listHubCustomers,
  } = await import('../services/customerHubService');

  t.after(() => {
    closeDb();
    try {
      fs.unlinkSync(tempDb);
    } catch {
      // ignore
    }
  });

  const db = getDb();
  const n24 = db.prepare("SELECT id, code FROM locations WHERE code = 'N24'").get() as any;
  const kol = db.prepare("SELECT id, code FROM locations WHERE code = 'KOL'").get() as any;
  const n24Admin = db.prepare("SELECT id FROM users WHERE role = 'LOCATION_ADMIN' AND location_id = ? LIMIT 1").get(n24.id) as any;

  assert.ok(n24 && kol && n24Admin);

  // 1. 11-digit phone rejected with 400
  assert.throws(
    () =>
      createHubCustomer({
        godownId: n24.id,
        shopName: 'Bad Phone Shop',
        ownerName: 'Test',
        accountType: 'REGULAR_B2B',
        phone: '98747299565',
        creditLimit: 0,
        openingDueAmount: 0,
        portalLoginEnabled: false,
        actorId: n24Admin.id,
        actorRole: 'LOCATION_ADMIN',
      }),
    (err: any) => err.statusCode === 400
  );

  // 2. Valid 10-digit onboarding with Opening Pending Due + Portal Login
  const created = createHubCustomer({
    godownId: n24.id,
    shopName: 'N24 Fresh Mart',
    ownerName: 'Debashis Pal',
    accountType: 'CREDIT_B2B',
    phone: '9830011223',
    creditLimit: 50000,
    openingDueAmount: 2500,
    openingDueNote: 'Legacy Bill #44',
    portalLoginEnabled: true,
    actorId: n24Admin.id,
    actorRole: 'LOCATION_ADMIN',
  });

  assert.match(created.customer.customer_code, /^CUST-N24-\d{4,}$/);
  assert.equal(created.customer.godown_id, n24.id);
  assert.ok(created.temporary_password && created.temporary_password.length >= 10);

  // Duplicate phone rejected with 409
  assert.throws(
    () =>
      createHubCustomer({
        godownId: n24.id,
        shopName: 'Dup Shop',
        ownerName: 'Test',
        accountType: 'REGULAR_B2B',
        phone: '9830011223',
        creditLimit: 0,
        openingDueAmount: 0,
        portalLoginEnabled: false,
        actorId: n24Admin.id,
        actorRole: 'LOCATION_ADMIN',
      }),
    (err: any) => err.statusCode === 409
  );

  // 3. Cross-hub phone check does not leak other hub's name or dues
  const crossCheck = checkCustomerPhone('9830011223', kol.id);
  assert.equal(crossCheck.exists, true);
  assert.equal(crossCheck.same_hub, false);
  assert.equal(crossCheck.shop_name, undefined);

  // 4. Opening balance creates OPENING_BALANCE row in customer_due_ledger even with 0 orders
  const orders = listCustomerOrders({ customerId: created.customer.customer_id, godownId: n24.id });
  assert.equal(orders.items.length, 0);
  assert.equal(orders.summary.opening_due_non_order, 2500);

  const dues = listCustomerDues(created.customer.customer_id, n24.id);
  assert.equal(dues.due_breakdown.opening_balance, 2500);
  assert.equal(dues.due_breakdown.pending_due, 2500);
  assert.equal(dues.items[0].entry_type, 'OPENING_BALANCE');

  // 5. Verify sudip (9874729965) reflects real orders and reconciles pending_due with DB + due breakdown
  const sudipRow = db.prepare('SELECT id, current_due_paise FROM users WHERE phone = ?').get('9874729965') as any;
  assert.ok(sudipRow);
  const sudipList = listHubCustomers({ godownId: n24.id, search: '9874729965' });
  assert.equal(sudipList.items.length, 1);
  assert.ok(sudipList.items[0].total_orders >= 2, 'sudip should reflect standalone invoices as orders');
  assert.equal(sudipList.items[0].pending_due, Number((sudipRow.current_due_paise / 100).toFixed(2)));
  const sudipDues = listCustomerDues(sudipRow.id, n24.id);
  assert.equal(sudipDues.due_breakdown.pending_due, sudipList.items[0].pending_due);

  // 6. Reset password invalidates sessions, logs audit, returns new temp password
  const resetRes = resetHubCustomerPassword(created.customer.customer_id, n24.id, n24Admin.id);
  assert.ok(resetRes.temporary_password && resetRes.temporary_password !== created.temporary_password);
  const audit = db
    .prepare("SELECT action FROM customer_audit_logs WHERE customer_id = ? AND action = 'PASSWORD_RESET'")
    .get(created.customer.customer_id) as any;
  assert.ok(audit);

  // 7. Archive blocked with 409 when pending_due > 0
  assert.throws(
    () => archiveCustomer(created.customer.customer_id, n24.id, n24Admin.id),
    (err: any) => err.statusCode === 409
  );

  // 8. Cross-hub 403 isolation when KOL queries N24 customer, and N24 never sees HWH customers
  const n24All = listHubCustomers({ godownId: n24.id, limit: 50 });
  assert.ok(
    n24All.items.every((c) => c.customer_code.startsWith('CUST-N24-')),
    'N24 hub list must never include CUST-HWH-* or CUST-KOL-* customers'
  );
  assert.throws(
    () => getHubCustomerDetail(created.customer.customer_id, kol.id),
    (err: any) => err.statusCode === 403
  );
  assert.throws(
    () => listCustomerOrders({ customerId: created.customer.customer_id, godownId: kol.id }),
    (err: any) => err.statusCode === 403
  );
  assert.throws(
    () => listCustomerDues(created.customer.customer_id, kol.id),
    (err: any) => err.statusCode === 403
  );
});
