import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { closeDb, getDb, setDbPath } from '../../demo_backend/src/database/db';
import { runMigrations } from '../../demo_backend/src/database/migrate';
import { runSeed } from '../../demo_backend/src/database/seed';
import { createApp } from '../../demo_backend/src/app';

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'bg-pos-p1-'));
const testDbPath = path.join(tmpDir, 'pos_p1.sqlite');

let app: ReturnType<typeof createApp>;

describe('Phase 1 — Multi-Branch POS, RBAC Locking, Split Payments, Installments & Due-First Returns', () => {
  let staffToken = '';
  let branchId = 'branch-kol-1';
  let godownId = 'loc-kolkata';
  let customerId = '';
  let productId = '';
  let itemRateId = '';
  let initialStock = 0;

  beforeAll(async () => {
    setDbPath(testDbPath);
    runMigrations();
    runSeed();
    app = createApp();

    const db = getDb();

    const loc = db.prepare('SELECT id FROM locations ORDER BY id LIMIT 1').get() as { id: string };
    expect(loc).toBeTruthy();
    godownId = loc.id;

    // 1. Create a branch and link godownId to it
    db.prepare(`
      INSERT INTO branches (id, code, name, address, city, pincode, gstin, is_active)
      VALUES (?, 'BR-TEST-01', 'Kolkata Test Branch', '12 Strand Road', 'Kolkata', '700001', NULL, 1)
    `).run(branchId);
    db.prepare(`UPDATE locations SET branch_id = ? WHERE id = ?`).run(branchId, godownId);

    // 2. Create a STAFF user scoped to branchId and log in via /api/auth/admin/login
    const adminRow = db.prepare(`SELECT password_hash FROM users WHERE phone = '9000000001'`).get() as {
      password_hash: string;
    };
    const staffId = crypto.randomUUID();
    db.prepare(`
      INSERT INTO users (id, name, phone, password_hash, role, location_id, branch_id, is_active)
      VALUES (?, 'Counter Staff 1', '9000000099', ?, 'STAFF', ?, ?, 1)
    `).run(staffId, adminRow.password_hash, godownId, branchId);

    const loginRes = await request(app).post('/api/auth/login').send({
      phone: '9000000099',
      password: 'AdminKol@123',
    });
    expect(loginRes.status).toBe(200);
    staffToken = loginRes.body.token;

    // 3. Create a MONTHLY customer with ₹500.00 existing due (50000 paise)
    const otpVerify = await request(app).post('/api/auth/otp/send').send({ phone: '9830099111' });
    expect(otpVerify.status).toBe(200);
    const verified = await request(app).post('/api/auth/otp/verify').send({
      phone: '9830099111',
      otp: '123456',
      shopName: 'Monthly Credit Store',
      ownerName: 'Ramesh Sen',
    });
    expect(verified.status).toBe(200);
    customerId = verified.body.user.id;
    db.prepare(`
      UPDATE users
      SET customer_type = 'MONTHLY', credit_limit_paise = 1000000, current_due_paise = 50000
      WHERE id = ?
    `).run(customerId);

    // 4. Pick an existing seeded product with stock at loc-kolkata and register a BOX item_rate (2 base units/box, ₹1,000/box)
    const invRow = db
      .prepare(`SELECT product_id, available_qty FROM inventory WHERE location_id = ? AND available_qty >= 20 LIMIT 1`)
      .get(godownId) as { product_id: string; available_qty: number };
    expect(invRow).toBeTruthy();
    productId = invRow.product_id;
    initialStock = invRow.available_qty;

    itemRateId = crypto.randomUUID();
    db.prepare(`
      INSERT INTO item_rates (id, product_id, unit_type, is_loose, base_unit, conversion_factor, selling_price_paise, gst_rate_percent, is_active)
      VALUES (?, ?, 'BOX', 0, 'box', 2, 100000, 0, 1)
    `).run(itemRateId, productId);
  });

  afterAll(() => {
    closeDb();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('creates a locked split-payment invoice, deducts stock in base units, snapshots previous due, blocks STAFF edits, and applies due-first return', async () => {
    const db = getDb();

    // Create split-payment invoice: 2 boxes (4 base units) * ₹1,000 = ₹2,000 (200000 paise)
    // Paid: ₹500 CASH + ₹500 UPI = ₹1,000 (100000 paise) -> Due: ₹1,000 (100000 paise)
    const createRes = await request(app)
      .post('/api/v1/invoices')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        branchId,
        godownId,
        customerId,
        orderType: 'WALK_IN',
        isTaxEnabled: false,
        items: [{ productId, itemRateId, qty: 2 }],
        payments: [
          { paymentMode: 'CASH', amountPaise: 50000 },
          { paymentMode: 'UPI', amountPaise: 50000, referenceNo: 'UPI-REF-001' },
        ],
      });

    expect(createRes.status).toBe(201);
    const inv = createRes.body.invoice;
    expect(inv.is_locked).toBe(1);
    expect(inv.previous_due_paise).toBe(50000);
    expect(inv.subtotal_paise).toBe(200000);
    expect(inv.tax_amount_paise).toBe(0);
    expect(inv.total_amount_paise).toBe(200000);
    expect(inv.paid_amount_paise).toBe(100000);
    expect(inv.due_amount_paise).toBe(100000);
    expect(inv.payments).toHaveLength(2);
    expect(inv.items[0].qty_in_base_unit).toBe(4);

    // Check customer's running due (50000 + 100000 = 150000)
    const custAfterCreate = db.prepare('SELECT current_due_paise FROM users WHERE id = ?').get(customerId) as {
      current_due_paise: number;
    };
    expect(custAfterCreate.current_due_paise).toBe(150000);

    // Check godown stock deducted by 4 base units
    const stockAfterCreate = db
      .prepare('SELECT available_qty FROM inventory WHERE location_id = ? AND product_id = ?')
      .get(godownId, productId) as { available_qty: number };
    expect(stockAfterCreate.available_qty).toBe(initialStock - 4);

    // STAFF attempting PATCH or DELETE on locked invoice must get 403 Forbidden
    const patchRes = await request(app)
      .patch(`/api/v1/invoices/${inv.id}`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({ notes: 'tamper' });
    expect(patchRes.status).toBe(403);

    const delRes = await request(app)
      .delete(`/api/v1/invoices/${inv.id}`)
      .set('Authorization', `Bearer ${staffToken}`);
    expect(delRes.status).toBe(403);

    // Partial return of 1 box (₹1,000 = 100000 paise, 2 base units):
    // Due-first policy must deduct all 100000 from due_amount_paise and set refund_paise = 0
    const returnRes = await request(app)
      .post(`/api/v1/invoices/${inv.id}/returns`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        invoiceItemId: inv.items[0].id,
        returnQty: 1,
        refundMode: 'CASH',
        reason: 'Customer returned 1 damaged box',
      });

    expect(returnRes.status).toBe(201);
    const invAfterReturn = returnRes.body.invoice;
    expect(invAfterReturn.due_amount_paise).toBe(0);
    expect(invAfterReturn.returns).toHaveLength(1);
    expect(invAfterReturn.returns[0].due_deducted_paise).toBe(100000);
    expect(invAfterReturn.returns[0].refund_paise).toBe(0);

    // Stock restored by 2 base units (initialStock - 4 + 2 = initialStock - 2)
    const stockAfterReturn = db
      .prepare('SELECT available_qty FROM inventory WHERE location_id = ? AND product_id = ?')
      .get(godownId, productId) as { available_qty: number };
    expect(stockAfterReturn.available_qty).toBe(initialStock - 2);

    // Customer due back to 50000
    const custAfterReturn = db.prepare('SELECT current_due_paise FROM users WHERE id = ?').get(customerId) as {
      current_due_paise: number;
    };
    expect(custAfterReturn.current_due_paise).toBe(50000);
  });

  it('collects a due installment and decrements invoice + customer due atomically', async () => {
    const db = getDb();

    // Create invoice with 0 upfront payment -> ₹1,000 due (100000 paise)
    const createRes = await request(app)
      .post('/api/v1/invoices')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        branchId,
        godownId,
        customerId,
        orderType: 'WALK_IN',
        items: [{ productId, itemRateId, qty: 1 }],
        payments: [],
      });

    expect(createRes.status).toBe(201);
    const invId = createRes.body.invoice.id;
    expect(createRes.body.invoice.due_amount_paise).toBe(100000);

    // Collect ₹400 (40000 paise) installment
    const collectRes = await request(app)
      .post(`/api/v1/invoices/${invId}/payments`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        customerId,
        paymentMode: 'UPI',
        amountPaise: 40000,
        referenceNo: 'INST-UPI-1',
      });

    expect(collectRes.status).toBe(201);
    expect(collectRes.body.invoice.paid_amount_paise).toBe(40000);
    expect(collectRes.body.invoice.due_amount_paise).toBe(60000);
    expect(collectRes.body.invoice.payments[0].is_due_collection).toBe(1);

    const cust = db.prepare('SELECT current_due_paise FROM users WHERE id = ?').get(customerId) as {
      current_due_paise: number;
    };
    expect(cust.current_due_paise).toBe(110000); // 50000 + 100000 - 40000

    // Verify /api/v1/invoices/due-summary returns the customer with open due invoice
    const dueSummaryRes = await request(app)
      .get('/api/v1/invoices/due-summary')
      .set('Authorization', `Bearer ${staffToken}`);
    expect(dueSummaryRes.status).toBe(200);
    const summaryCust = dueSummaryRes.body.customers.find((c: any) => c.customerId === customerId);
    expect(summaryCust).toBeTruthy();
    expect(summaryCust.openDueInvoicesCount).toBeGreaterThanOrEqual(1);
    expect(summaryCust.currentDuePaise).toBe(110000);
  });

  it('records full refund_paise and refund_mode on a fully paid invoice return', async () => {
    const db = getDb();
    const stockBefore = (
      db
        .prepare('SELECT available_qty FROM inventory WHERE location_id = ? AND product_id = ?')
        .get(godownId, productId) as { available_qty: number }
    ).available_qty;

    // Create a fully paid invoice (1 box = 2 base units = ₹1,000 paid in CASH)
    const createRes = await request(app)
      .post('/api/v1/invoices')
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        branchId,
        godownId,
        customerId,
        orderType: 'WALK_IN',
        items: [{ productId, itemRateId, qty: 1 }],
        payments: [{ paymentMode: 'CASH', amountPaise: 100000 }],
      });
    expect(createRes.status).toBe(201);
    expect(createRes.body.invoice.due_amount_paise).toBe(0);

    // Return 1 box -> due_deducted_paise = 0, refund_paise = 100000, refund_mode = 'UPI'
    const returnRes = await request(app)
      .post(`/api/v1/invoices/${createRes.body.invoice.id}/returns`)
      .set('Authorization', `Bearer ${staffToken}`)
      .send({
        invoiceItemId: createRes.body.invoice.items[0].id,
        returnQty: 1,
        refundMode: 'UPI',
        reason: 'Wrong Item',
      });
    expect(returnRes.status).toBe(201);
    expect(returnRes.body.invoice.returns[0].due_deducted_paise).toBe(0);
    expect(returnRes.body.invoice.returns[0].refund_paise).toBe(100000);
    expect(returnRes.body.invoice.returns[0].refund_mode).toBe('UPI');

    const stockAfter = (
      db
        .prepare('SELECT available_qty FROM inventory WHERE location_id = ? AND product_id = ?')
        .get(godownId, productId) as { available_qty: number }
    ).available_qty;
    expect(stockAfter).toBe(stockBefore);
  });

  it('Phase 4: Super Admin creates branch, assigns godowns, configures item_rates, and Branch Manager places ADMIN_ASSISTED order', async () => {
    const saLogin = await request(app).post('/api/auth/login').send({
      phone: '9999900000',
      password: 'SuperAdmin@123',
    });
    expect(saLogin.status).toBe(200);
    const saToken = saLogin.body.token;

    const branchRes = await request(app)
      .post('/api/v1/super-admin/branches')
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        code: 'BR-HWH-02',
        name: 'Howrah South Branch',
        address: '88 GT Road',
        city: 'Howrah',
        pincode: '711101',
      });
    expect(branchRes.status).toBe(201);
    const newBranchId = branchRes.body.branch.id;

    // Assign loc_howrah and loc_n24p to the new branch
    const assignHwh = await request(app)
      .patch('/api/v1/super-admin/locations/loc_howrah/branch')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ branchId: newBranchId });
    expect(assignHwh.status).toBe(200);

    const assignN24 = await request(app)
      .patch('/api/v1/super-admin/locations/loc_n24p/branch')
      .set('Authorization', `Bearer ${saToken}`)
      .send({ branchId: newBranchId });
    expect(assignN24.status).toBe(200);

    // Add loose KG item_rate via Super Admin API
    const rateRes = await request(app)
      .post('/api/v1/super-admin/item-rates')
      .set('Authorization', `Bearer ${saToken}`)
      .send({
        productId,
        unitType: 'KG',
        isLoose: true,
        baseUnit: 'kg',
        conversionFactor: 1,
        sellingPricePaise: 12500,
        gstRatePercent: 0,
      });
    expect(rateRes.status).toBe(201);

    // Verify new KG rate appears immediately in staff_pos pos-context
    const ctxRes = await request(app)
      .get('/api/v1/invoices/pos-context')
      .set('Authorization', `Bearer ${staffToken}`);
    expect(ctxRes.status).toBe(200);
    const ctxProd = ctxRes.body.products.find((p: any) => p.id === productId);
    expect(ctxProd.rates.some((r: any) => r.unitType === 'KG' && r.sellingPricePaise === 12500)).toBe(true);

    // Branch Manager places ADMIN_ASSISTED order
    const mgrLogin = await request(app).post('/api/auth/login').send({
      phone: '9000000002',
      password: 'AdminHwh@123',
    });
    expect(mgrLogin.status).toBe(200);
    const mgrToken = mgrLogin.body.token;

    const assistedRes = await request(app)
      .post('/api/v1/invoices')
      .set('Authorization', `Bearer ${mgrToken}`)
      .send({
        branchId: newBranchId,
        godownId: 'loc_howrah',
        customerId,
        orderType: 'ADMIN_ASSISTED',
        deliveryFeePaise: 5000,
        items: [{ productId, itemRateId: rateRes.body.itemRate.id, qty: 2 }],
        payments: [],
      });
    expect(assistedRes.status).toBe(201);
    expect(assistedRes.body.invoice.order_type).toBe('ADMIN_ASSISTED');
    expect(assistedRes.body.invoice.total_amount_paise).toBe(30000); // 2 * 12500 + 5000
  });
});
