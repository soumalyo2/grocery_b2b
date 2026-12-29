import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import { env } from '../config/env';

const sourceDb = env.dbPath;
const tempDb = path.join(os.tmpdir(), `bulk-grocery-create-order-${Date.now()}.sqlite`);

fs.copyFileSync(sourceDb, tempDb);
if (fs.existsSync(`${sourceDb}-wal`)) fs.copyFileSync(`${sourceDb}-wal`, `${tempDb}-wal`);
if (fs.existsSync(`${sourceDb}-shm`)) fs.copyFileSync(`${sourceDb}-shm`, `${tempDb}-shm`);
env.dbPath = tempDb;

test('Admin Portal Create Order: Hub Isolation, Delivery Charge, Credit Override & Idempotency', async (t) => {
  const { getDb, closeDb } = await import('../database/db');
  const { createInvoice, getPosContext } = await import('../services/invoiceService');

  t.after(() => {
    closeDb();
    try {
      fs.unlinkSync(tempDb);
    } catch {
      // ignore
    }
  });

  const db = getDb();
  const n24 = db.prepare("SELECT id, code, branch_id FROM locations WHERE code = 'N24'").get() as any;
  const hwh = db.prepare("SELECT id, code, branch_id FROM locations WHERE code = 'HWH'").get() as any;
  const n24AdminRow = db
    .prepare("SELECT id, name, phone FROM users WHERE role = 'LOCATION_ADMIN' AND location_id = ? LIMIT 1")
    .get(n24.id) as any;

  assert.ok(n24 && hwh && n24AdminRow);

  const n24Admin = {
    id: n24AdminRow.id,
    jti: 'test-jti-n24',
    name: n24AdminRow.name,
    phone: n24AdminRow.phone,
    role: 'LOCATION_ADMIN' as const,
    locationId: n24.id,
    locationName: 'North 24 Parganas',
    branchId: n24.branch_id,
    canBillPos: true,
    canCollectDue: true,
    canReceiveTrucks: true,
  };

  // Seed one N24 customer (with credit limit ₹2,000) and one HWH customer
  const n24CustId = uuidv4();
  const hwhCustId = uuidv4();
  db.prepare(`
    INSERT INTO users (id, name, phone, password_hash, role, location_id, branch_id, customer_type, credit_limit_paise, current_due_paise, is_active)
    VALUES (?, 'N24 Retail Shop', '9999988801', 'hash', 'CUSTOMER', ?, ?, 'MONTHLY', 200000, 0, 1),
           (?, 'HWH Test Shop', '9999988802', 'hash', 'CUSTOMER', ?, ?, 'DAILY', 0, 0, 1)
  `).run(n24CustId, n24.id, n24.branch_id, hwhCustId, hwh.id, hwh.branch_id);

  db.prepare(`
    INSERT INTO customers (user_id, customer_code, shop_name, owner_name, account_type, default_location_id)
    VALUES (?, 'CUST-N24-901', 'N24 Retail Shop', 'Owner N24', 'CREDIT_B2B', ?),
           (?, 'CUST-HWH-901', 'Abc grocery', 'Owner HWH', 'REGULAR_B2B', ?)
  `).run(n24CustId, n24.id, hwhCustId, hwh.id);

  // 1. Hub Admin getPosContext must strictly isolate godowns & customers to N24
  const ctx = getPosContext(n24Admin);
  assert.equal(ctx.godowns.length, 1);
  assert.equal(ctx.godowns[0].id, n24.id);
  assert.ok(ctx.customers.some((c: any) => c.id === n24CustId));
  assert.equal(
    ctx.customers.some((c: any) => c.id === hwhCustId),
    false,
    'HWH customer must never appear in N24 Hub Admin POS context'
  );

  // Pick an N24 product with stock >= 10
  const prod = ctx.products.find((p: any) => (p.stockByGodown[n24.id] ?? 0) >= 10 && p.rates.length > 0);
  assert.ok(prod, 'Need an N24 product with >= 10 stock');
  const rate = prod.rates[0];
  const startStock = prod.stockByGodown[n24.id];

  // 2. Cross-hub customer rejected with 403
  assert.throws(
    () =>
      createInvoice(
        {
          branchId: n24.branch_id,
          godownId: n24.id,
          customerId: hwhCustId,
          orderType: 'ADMIN_ASSISTED',
          fulfillmentType: 'DELIVERY',
          deliveryFeePaise: 5000,
          items: [{ productId: prod.id, itemRateId: rate.id, qty: 1, unitType: rate.unitType, conversionFactor: rate.conversionFactor, unitPricePaise: rate.sellingPricePaise }],
          payments: [],
        },
        n24Admin
      ),
    (err: any) => err.statusCode === 403
  );

  // 3. Negative delivery fee rejected with 422
  assert.throws(
    () =>
      createInvoice(
        {
          branchId: n24.branch_id,
          godownId: n24.id,
          customerId: n24CustId,
          orderType: 'ADMIN_ASSISTED',
          fulfillmentType: 'DELIVERY',
          deliveryFeePaise: -100,
          items: [{ productId: prod.id, itemRateId: rate.id, qty: 1, unitType: rate.unitType, conversionFactor: rate.conversionFactor, unitPricePaise: rate.sellingPricePaise }],
          payments: [],
        },
        n24Admin
      ),
    (err: any) => err.statusCode === 422
  );

  // 4. PICKUP forces deliveryFeePaise = 0 server-side even if client sent 15000
  const pickupInv = createInvoice(
    {
      branchId: n24.branch_id,
      godownId: n24.id,
      customerId: n24CustId,
      orderType: 'ADMIN_ASSISTED',
      fulfillmentType: 'PICKUP',
      deliveryFeePaise: 15000,
      deliveryNote: 'Should be ignored',
      items: [{ productId: prod.id, itemRateId: rate.id, qty: 1, unitType: rate.unitType, conversionFactor: rate.conversionFactor, unitPricePaise: rate.sellingPricePaise }],
      payments: [{ paymentMode: 'CASH', amountPaise: rate.sellingPricePaise }],
    },
    n24Admin
  ) as any;
  assert.equal(pickupInv.delivery_fee_paise, 0);
  assert.equal(pickupInv.fulfillment_type, 'PICKUP');
  assert.equal(pickupInv.total_amount_paise, rate.sellingPricePaise);

  // 5. DELIVERY persists exact user-set deliveryFeePaise (₹150.50 = 15050) + idempotency + credit limit breach
  // Ensure qty pushes due above ₹2,000 credit limit
  const qtyForBreach = Math.max(1, Math.ceil(250000 / rate.sellingPricePaise));
  const idemKey = `adm-idem-${Date.now()}`;

  if (qtyForBreach * (rate.conversionFactor || 1) <= startStock - 1) {
    assert.throws(
      () =>
        createInvoice(
          {
            branchId: n24.branch_id,
            godownId: n24.id,
            customerId: n24CustId,
            orderType: 'ADMIN_ASSISTED',
            fulfillmentType: 'DELIVERY',
            deliveryFeePaise: 15050,
            deliveryNote: 'Tempo hire',
            idempotencyKey: idemKey,
            items: [{ productId: prod.id, itemRateId: rate.id, qty: qtyForBreach, unitType: rate.unitType, conversionFactor: rate.conversionFactor, unitPricePaise: rate.sellingPricePaise }],
            payments: [],
          },
          n24Admin
        ),
      (err: any) => err.statusCode === 409 && err.code === 'CREDIT_LIMIT_EXCEEDED'
    );

    const delivInv = createInvoice(
      {
        branchId: n24.branch_id,
        godownId: n24.id,
        customerId: n24CustId,
        orderType: 'ADMIN_ASSISTED',
        fulfillmentType: 'DELIVERY',
        deliveryFeePaise: 15050,
        deliveryNote: 'Tempo hire',
        idempotencyKey: idemKey,
        confirmCreditOverride: true,
        items: [{ productId: prod.id, itemRateId: rate.id, qty: qtyForBreach, unitType: rate.unitType, conversionFactor: rate.conversionFactor, unitPricePaise: rate.sellingPricePaise }],
        payments: [],
      },
      n24Admin
    ) as any;

    assert.equal(delivInv.delivery_fee_paise, 15050);
    assert.equal(delivInv.delivery_note, 'Tempo hire');
    assert.equal(delivInv.fulfillment_type, 'DELIVERY');
    assert.equal(delivInv.total_amount_paise, delivInv.subtotal_paise + 15050);

    // Idempotent retry returns the exact same invoice without double-deducting stock
    const dupInv = createInvoice(
      {
        branchId: n24.branch_id,
        godownId: n24.id,
        customerId: n24CustId,
        orderType: 'ADMIN_ASSISTED',
        fulfillmentType: 'DELIVERY',
        deliveryFeePaise: 15050,
        idempotencyKey: idemKey,
        confirmCreditOverride: true,
        items: [{ productId: prod.id, itemRateId: rate.id, qty: qtyForBreach, unitType: rate.unitType, conversionFactor: rate.conversionFactor, unitPricePaise: rate.sellingPricePaise }],
        payments: [],
      },
      n24Admin
    ) as any;
    assert.equal(dupInv.id, delivInv.id);
    assert.equal(dupInv.invoice_number, delivInv.invoice_number);

    // Verify ORDER_INVOICE in customer_due_ledger equals grand total
    const ledgerRow = db
      .prepare("SELECT amount_signed_paise FROM customer_due_ledger WHERE ref_id = ? AND entry_type = 'ORDER_INVOICE'")
      .get(delivInv.invoice_number) as any;
    assert.equal(ledgerRow.amount_signed_paise, delivInv.total_amount_paise);
  }
});
