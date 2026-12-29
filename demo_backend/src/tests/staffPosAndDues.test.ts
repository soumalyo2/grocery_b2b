import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { v4 as uuidv4 } from 'uuid';
import { env } from '../config/env';

const sourceDb = env.dbPath;
const tempDb = path.join(os.tmpdir(), `bulk-grocery-staff-pos-${Date.now()}.sqlite`);

fs.copyFileSync(sourceDb, tempDb);
if (fs.existsSync(`${sourceDb}-wal`)) fs.copyFileSync(`${sourceDb}-wal`, `${tempDb}-wal`);
if (fs.existsSync(`${sourceDb}-shm`)) fs.copyFileSync(`${sourceDb}-shm`, `${tempDb}-shm`);
env.dbPath = tempDb;

test('Staff POS Isolation, Due Collection Engine & Truck Receiving Suite', async (t) => {
  const { getDb, closeDb } = await import('../database/db');
  const { enforceLocationScope } = await import('../middleware/auth');
  const { createInvoice, getPosContext } = await import('../services/invoiceService');
  const {
    collectDueTransaction,
    getCustomerOpenDueItems,
    listDueReceipts,
  } = await import('../services/dueCollectionService');
  const {
    createTruckLoad,
    dispatchTruckLoad,
    markAllocationArrived,
    assignAllocationStaff,
    startUnloading,
    submitStaffCount,
    getTruckLoadDetail,
  } = await import('../services/truckDistributionService');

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
  const kol = db.prepare("SELECT id, code, branch_id FROM locations WHERE code = 'KOL'").get() as any;
  const superAdmin = db.prepare("SELECT id FROM users WHERE role = 'SUPER_ADMIN' LIMIT 1").get() as any;
  const n24Admin = db.prepare("SELECT id FROM users WHERE role = 'LOCATION_ADMIN' AND location_id = ? LIMIT 1").get(n24.id) as any;

  assert.ok(n24 && hwh && kol && superAdmin && n24Admin);

  // Create isolated STAFF user on N24
  const staffId = uuidv4();
  db.prepare(`
    INSERT INTO users (id, name, phone, password_hash, role, location_id, branch_id, staff_code, can_bill_pos, can_collect_due, can_receive_trucks, is_active)
    VALUES (?, 'N24 Counter Staff', '9999900011', 'test-hash', 'STAFF', ?, ?, 'STF-N24-99', 1, 1, 1, 1)
  `).run(staffId, n24.id, n24.branch_id);

  const staffActor = {
    id: staffId,
    jti: 'test-jti',
    name: 'N24 Counter Staff',
    phone: '9999900011',
    role: 'STAFF' as const,
    locationId: n24.id,
    locationName: 'North 24 Parganas',
    branchId: n24.branch_id,
    canBillPos: true,
    canCollectDue: true,
    canReceiveTrucks: true,
  };

  // 1. Strict branch/godown isolation for STAFF
  const scopedN24 = enforceLocationScope({ user: staffActor } as any, hwh.id);
  assert.equal(scopedN24, n24.id, 'STAFF must be strictly locked to their own locationId even if client sends HWH');

  const posCtx = getPosContext(staffActor);
  assert.equal(posCtx.godowns.length, 1);
  assert.equal(posCtx.godowns[0].id, n24.id);

  assert.throws(
    () =>
      createInvoice(
        {
          branchId: hwh.branch_id,
          godownId: hwh.id,
          customerId: uuidv4(),
          orderType: 'WALK_IN',
          deliveryFeePaise: 0,
          isTaxEnabled: false,
          items: [],
          payments: [],
        },
        staffActor
      ),
    (err: any) => err.statusCode === 403
  );

  // 2. INV-20261223-1057 reconciliation check (if present in seeded DB)
  const inv1057 = db
    .prepare("SELECT invoice_number, total_amount_paise, paid_amount_paise, due_amount_paise FROM invoices WHERE invoice_number = 'INV-20261223-1057'")
    .get() as any;
  if (inv1057) {
    assert.equal(
      inv1057.paid_amount_paise,
      inv1057.total_amount_paise - inv1057.due_amount_paise,
      'INV-20261223-1057 paid_amount_paise must equal total - due'
    );
  }

  // 3. Create multi-bill N24 customer for Due Collection tests
  const custId = uuidv4();
  db.prepare(`
    INSERT INTO users (id, name, phone, password_hash, role, location_id, branch_id, customer_type, credit_limit_paise, current_due_paise, is_active)
    VALUES (?, 'Test B2B Shop', '9830099111', 'test-hash', 'CUSTOMER', ?, ?, 'MONTHLY', 5000000, 500000, 1)
  `).run(custId, n24.id, n24.branch_id);
  db.prepare(`
    INSERT INTO customers (user_id, customer_code, shop_name, owner_name, account_type, default_location_id)
    VALUES (?, 'CUST-N24-T1', 'Test B2B Shop', 'Test Owner', 'CREDIT_B2B', ?)
  `).run(custId, n24.id);

  // Cross-godown customer due lookup must throw 403
  assert.throws(
    () => getCustomerOpenDueItems(custId, hwh.id),
    (err: any) => err.statusCode === 403
  );

  const inv1Id = uuidv4();
  const inv2Id = uuidv4();
  // Bill 1: ₹2,000 due (200000 paise), older
  db.prepare(`
    INSERT INTO invoices (id, invoice_number, branch_id, godown_id, customer_id, order_type, subtotal_paise, total_amount_paise, paid_amount_paise, due_amount_paise, is_locked, created_by, created_at)
    VALUES (?, 'INV-N24-TEST-001', ?, ?, ?, 'WALK_IN', 200000, 200000, 0, 200000, 1, ?, '2026-12-20 10:00:00')
  `).run(inv1Id, n24.branch_id, n24.id, custId, staffId);
  // Bill 2: ₹3,000 due (300000 paise), newer
  db.prepare(`
    INSERT INTO invoices (id, invoice_number, branch_id, godown_id, customer_id, order_type, subtotal_paise, total_amount_paise, paid_amount_paise, due_amount_paise, is_locked, created_by, created_at)
    VALUES (?, 'INV-N24-TEST-002', ?, ?, ?, 'WALK_IN', 300000, 300000, 0, 300000, 1, ?, '2026-12-21 10:00:00')
  `).run(inv2Id, n24.branch_id, n24.id, custId, staffId);

  // Ledger entries for those 2 invoices
  db.prepare(`
    INSERT INTO customer_due_ledger (id, customer_id, godown_id, entry_type, ref_id, amount_signed_paise, note, created_by)
    VALUES (?, ?, ?, 'ORDER_INVOICE', ?, 200000, 'Bill 1 due', ?),
           (?, ?, ?, 'ORDER_INVOICE', ?, 300000, 'Bill 2 due', ?)
  `).run(uuidv4(), custId, n24.id, inv1Id, staffId, uuidv4(), custId, n24.id, inv2Id, staffId);

  // 3a. Missing UTR on UPI must fail with 422
  assert.throws(
    () =>
      collectDueTransaction({
        godownId: n24.id,
        customerId: custId,
        allocationMode: 'FIFO',
        idempotencyKey: `idem-bad-utr-${Date.now()}`,
        payments: [{ paymentMode: 'UPI', amountPaise: 100000 }],
        actorId: staffId,
        actorRole: 'STAFF',
      }),
    (err: any) => err.statusCode === 422
  );

  // 3b. FIFO ₹3,000 (300000 paise) split CASH (100000) + UPI (200000 with UTR)
  const idemKey = `idem-fifo-${Date.now()}`;
  const fifoRes = collectDueTransaction({
    godownId: n24.id,
    customerId: custId,
    allocationMode: 'FIFO',
    idempotencyKey: idemKey,
    payments: [
      { paymentMode: 'CASH', amountPaise: 100000 },
      { paymentMode: 'UPI', amountPaise: 200000, referenceNo: 'UTR-998877' },
    ],
    note: 'FIFO split payment test',
    actorId: staffId,
    actorRole: 'STAFF',
  });

  assert.match(fifoRes.receipt.receipt_no, /^RCP-N24-\d{8}-\d{4}$/);
  assert.equal(fifoRes.receipt.total_amount_paise, 300000);
  assert.equal(fifoRes.receipt.previous_due_paise, 500000);
  assert.equal(fifoRes.receipt.remaining_due_paise, 200000);

  // Check Bill 1 is PAID (0 due) and Bill 2 is PARTIAL (200000 due)
  const b1 = db.prepare('SELECT paid_amount_paise, due_amount_paise FROM invoices WHERE id = ?').get(inv1Id) as any;
  const b2 = db.prepare('SELECT paid_amount_paise, due_amount_paise FROM invoices WHERE id = ?').get(inv2Id) as any;
  assert.equal(b1.paid_amount_paise, 200000);
  assert.equal(b1.due_amount_paise, 0);
  assert.equal(b2.paid_amount_paise, 100000);
  assert.equal(b2.due_amount_paise, 200000);

  // Check customer_due_ledger has PAYMENT_RECEIVED entries summing to -300000
  const payLedger = db
    .prepare("SELECT COALESCE(SUM(amount_signed_paise), 0) as total FROM customer_due_ledger WHERE customer_id = ? AND entry_type = 'PAYMENT_RECEIVED'")
    .get(custId) as any;
  assert.equal(payLedger.total, -300000);

  // 3c. Idempotency key deduplication returns same receipt without double-crediting
  const dupRes = collectDueTransaction({
    godownId: n24.id,
    customerId: custId,
    allocationMode: 'FIFO',
    idempotencyKey: idemKey,
    payments: [{ paymentMode: 'CASH', amountPaise: 300000 }],
    actorId: staffId,
    actorRole: 'STAFF',
  });
  assert.equal(dupRes.receipt.receipt_no, fifoRes.receipt.receipt_no);
  const b2AfterDup = db.prepare('SELECT due_amount_paise FROM invoices WHERE id = ?').get(inv2Id) as any;
  assert.equal(b2AfterDup.due_amount_paise, 200000, 'Idempotent retry must not double-credit');

  // 3d. SPECIFIC collection on Bill 2 for remaining ₹2,000
  const specRes = collectDueTransaction({
    godownId: n24.id,
    customerId: custId,
    allocationMode: 'SPECIFIC',
    targetId: inv2Id,
    idempotencyKey: `idem-spec-${Date.now()}`,
    payments: [{ paymentMode: 'CASH', amountPaise: 200000 }],
    actorId: staffId,
    actorRole: 'STAFF',
  });
  assert.equal(specRes.receipt.remaining_due_paise, 0);

  const receiptsRes = listDueReceipts({ godownId: n24.id });
  assert.ok(receiptsRes.items.some((r: any) => r.receipt_no === fifoRes.receipt.receipt_no));

  // 4. STAFF Truck Receiving blind-count access
  const prod = db.prepare('SELECT sku, name FROM products LIMIT 1').get() as { sku: string; name: string };
  const truck = createTruckLoad({
    vehicleNo: 'WB-24-STF-01',
    driverName: 'Suresh',
    supplierName: 'Test Mills',
    expectedArrivalDate: '2026-12-25',
    isBlindCount: true,
    items: [
      {
        sku: prod.sku,
        productName: prod.name,
        salesUnit: 'Bag',
        unitWeightKg: 25,
        batchNo: 'B-STF-1',
        expiryDate: '2027-10-01',
        totalLoadedQty: 20,
        unitCost: 1800,
        allocations: [{ godownId: n24.id, stopOrder: 1, plannedQty: 20 }],
      },
    ],
    actorId: superAdmin.id,
  });
  dispatchTruckLoad(truck.id, superAdmin.id);
  const alloc = truck.allocations![0];
  markAllocationArrived(alloc.id, n24.id, n24Admin.id, 'LOCATION_ADMIN');
  assignAllocationStaff({
    allocationId: alloc.id,
    scopedGodownId: n24.id,
    leadStaffId: staffId,
    actorId: n24Admin.id,
    actorRole: 'LOCATION_ADMIN',
  });

  // Blind count list for STAFF must omit plannedQty & unitCost
  const staffView = getTruckLoadDetail(truck.id, 'STAFF', n24.id, staffId);
  const targetAlloc = staffView.allocations.find((a: any) => a.id === alloc.id);
  assert.ok(targetAlloc);
  assert.equal('plannedQty' in targetAlloc, false, 'STAFF blind count must omit plannedQty');
  assert.equal('unitCost' in targetAlloc, false, 'STAFF blind count must omit unitCost');

  startUnloading(alloc.id, n24.id, staffId, 'STAFF');
  const counted = submitStaffCount({
    allocationId: alloc.id,
    scopedGodownId: n24.id,
    goodQty: 20,
    damagedQty: 0,
    clientSubmissionId: `sub-${Date.now()}`,
    actorId: staffId,
    actorRole: 'STAFF',
  });
  assert.equal(counted.status, 'COUNTED_BY_STAFF');

  // 5. STAFF Walk-In vs Delivery fulfillment toggle & delivery charge persistence
  const posProd = posCtx.products.find((p: any) => (p.stockByGodown[n24.id] ?? 0) >= 5 && p.rates.length > 0);
  assert.ok(posProd);
  const posRate = posProd.rates[0];

  // 5a. WALK_IN forces delivery_fee_paise = 0 & delivery_note = null even if non-zero sent
  const walkinInv = createInvoice(
    {
      branchId: n24.branch_id,
      godownId: n24.id,
      customerId: custId,
      orderType: 'WALK_IN',
      fulfillmentType: 'WALK_IN',
      deliveryFeePaise: 15000,
      deliveryNote: 'Should be cleared on walk-in',
      isTaxEnabled: false,
      items: [
        {
          productId: posProd.id,
          itemRateId: posRate.id,
          qty: 1,
          unitType: posRate.unitType,
          conversionFactor: posRate.conversionFactor,
          unitPricePaise: posRate.sellingPricePaise,
        },
      ],
      payments: [{ paymentMode: 'CASH', amountPaise: posRate.sellingPricePaise }],
    },
    staffActor
  ) as any;
  assert.equal(walkinInv.fulfillment_type, 'WALK_IN');
  assert.equal(walkinInv.delivery_fee_paise, 0);
  assert.equal(walkinInv.delivery_note, null);
  assert.equal(walkinInv.total_amount_paise, posRate.sellingPricePaise);

  // 5b. DELIVERY adds delivery_fee_paise into grandTotal, due, and customer_due_ledger
  const delivInv = createInvoice(
    {
      branchId: n24.branch_id,
      godownId: n24.id,
      customerId: custId,
      orderType: 'DELIVERY',
      fulfillmentType: 'DELIVERY',
      deliveryFeePaise: 15000,
      deliveryNote: 'Tempo hire',
      isTaxEnabled: false,
      items: [
        {
          productId: posProd.id,
          itemRateId: posRate.id,
          qty: 1,
          unitType: posRate.unitType,
          conversionFactor: posRate.conversionFactor,
          unitPricePaise: posRate.sellingPricePaise,
        },
      ],
      payments: [],
    },
    staffActor
  ) as any;
  assert.equal(delivInv.fulfillment_type, 'DELIVERY');
  assert.equal(delivInv.delivery_fee_paise, 15000);
  assert.equal(delivInv.delivery_note, 'Tempo hire');
  assert.equal(delivInv.total_amount_paise, posRate.sellingPricePaise + 15000);
  assert.equal(delivInv.due_amount_paise, posRate.sellingPricePaise + 15000);

  const ledgerDeliv = db
    .prepare("SELECT amount_signed_paise FROM customer_due_ledger WHERE ref_id = ? AND entry_type = 'ORDER_INVOICE'")
    .get(delivInv.invoice_number) as any;
  assert.equal(ledgerDeliv.amount_signed_paise, posRate.sellingPricePaise + 15000);

  // 5c. Unknown fulfillmentType rejected with 400; negative deliveryFeePaise rejected
  assert.throws(
    () =>
      createInvoice(
        {
          branchId: n24.branch_id,
          godownId: n24.id,
          customerId: custId,
          orderType: 'WALK_IN',
          fulfillmentType: 'INVALID_MODE' as any,
          items: [{ productId: posProd.id, itemRateId: posRate.id, qty: 1, unitPricePaise: posRate.sellingPricePaise }],
          payments: [],
        },
        staffActor
      ),
    (err: any) => err.statusCode === 400
  );
  assert.throws(
    () =>
      createInvoice(
        {
          branchId: n24.branch_id,
          godownId: n24.id,
          customerId: custId,
          orderType: 'DELIVERY',
          fulfillmentType: 'DELIVERY',
          deliveryFeePaise: -500,
          items: [{ productId: posProd.id, itemRateId: posRate.id, qty: 1, unitPricePaise: posRate.sellingPricePaise }],
          payments: [],
        },
        staffActor
      ),
    (err: any) => err.statusCode === 422 || err.statusCode === 400
  );

  // 6. Staff Customer Onboarding & Security Boundaries (createHubCustomer + HTTP /api/staff/customers)
  const { createHubCustomer, checkCustomerPhone } = await import('../services/customerHubService');
  const { loginUser } = await import('../services/authService');
  const bcrypt = (await import('bcryptjs')).default;
  const { createApp } = await import('../app');

  const n24StaffId = uuidv4();
  const staffPhone = `9${String(Date.now()).slice(-9)}`;
  db.prepare(
    `INSERT INTO users (id, name, phone, password_hash, role, location_id, is_active)
     VALUES (?, 'N24 Counter Staff', ?, ?, 'GODOWN_STAFF', ?, 1)`
  ).run(n24StaffId, staffPhone, bcrypt.hashSync('Staff@123', 10), n24.id);

  const { token: n24StaffToken } = loginUser(staffPhone, 'Staff@123');
  const app = createApp();
  const server = app.listen(0);
  const addr = server.address() as { port: number };
  const baseUrl = `http://127.0.0.1:${addr.port}`;

  try {
    // 6a. GET /api/staff/delivery-zones works for GODOWN_STAFF and ignores spoofed godown_id
    const zonesRes = await fetch(`${baseUrl}/api/staff/delivery-zones?godown_id=${hwh.id}`, {
      headers: { Authorization: `Bearer ${n24StaffToken}` },
    });
    assert.equal(zonesRes.status, 200);
    const zonesBody = (await zonesRes.json()) as { zones: any[] };
    assert.ok(Array.isArray(zonesBody.zones));

    // 6b. 403 when GODOWN_STAFF attempts to set credit_limit > 0 or opening_due_amount > 0
    const forbiddenCreditRes = await fetch(`${baseUrl}/api/staff/customers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${n24StaffToken}` },
      body: JSON.stringify({
        shop_name: 'Spoof Credit Shop',
        owner_name: 'Owner',
        account_type: 'REGULAR_B2B',
        phone: '9876543210',
        credit_limit: 5000,
        portal_login_enabled: false,
      }),
    });
    assert.equal(forbiddenCreditRes.status, 403);

    // 6c. Successful creation with portal_login_enabled=true, spoofed godown_id ignored, Cache-Control: no-store
    const newCustPhone = `98${String(Date.now()).slice(-8)}`;
    const createRes = await fetch(`${baseUrl}/api/staff/customers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${n24StaffToken}` },
      body: JSON.stringify({
        godown_id: hwh.id, // should be ignored for GODOWN_STAFF
        shop_name: 'N24 New Counter Shop',
        owner_name: 'Ramesh Das',
        account_type: 'REGULAR_B2B',
        phone: newCustPhone,
        email: 'ramesh@example.com',
        gstin: '19AAAAA0000A1Z5',
        pincode: '700124',
        portal_login_enabled: true,
      }),
    });
    assert.equal(createRes.status, 201);
    assert.equal(createRes.headers.get('cache-control'), 'no-store');
    const createdBody = (await createRes.json()) as any;
    assert.ok(createdBody.customer.customer_id);
    assert.ok(/^CUST-[A-Z0-9]+-\d+$/.test(createdBody.customer.customer_code));
    assert.ok(createdBody.temporary_password);
    assert.equal(createdBody.customer.godown_id, n24.id);

    const custRow = db
      .prepare('SELECT must_change_password, created_by FROM customers WHERE user_id = ?')
      .get(createdBody.customer.customer_id) as any;
    assert.equal(custRow.must_change_password, 1);
    assert.equal(custRow.created_by, n24StaffId);

    // 6d. Duplicate phone in same hub returns 409 PHONE_EXISTS with sameHub: true + existingCustomerId
    const dupSameRes = await fetch(`${baseUrl}/api/staff/customers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${n24StaffToken}` },
      body: JSON.stringify({
        shop_name: 'Dup Same Hub',
        owner_name: 'Dup Owner',
        account_type: 'REGULAR_B2B',
        phone: newCustPhone,
        portal_login_enabled: false,
      }),
    });
    assert.equal(dupSameRes.status, 409);
    const dupSameBody = (await dupSameRes.json()) as any;
    assert.equal(dupSameBody.code, 'PHONE_EXISTS');
    assert.equal(dupSameBody.sameHub, true);
    assert.equal(dupSameBody.existingCustomerId, createdBody.customer.customer_id);

    // 6e. Duplicate phone in another hub returns 409 PHONE_EXISTS with sameHub: false & NO existingCustomerId
    const hwhPhone = `97${String(Date.now()).slice(-8)}`;
    createHubCustomer({
      godownId: hwh.id,
      shopName: 'HWH Secret Shop',
      ownerName: 'HWH Owner',
      accountType: 'REGULAR_B2B',
      phone: hwhPhone,
      creditLimit: 0,
      openingDueAmount: 0,
      portalLoginEnabled: false,
      actorId: n24StaffId,
      actorRole: 'SUPER_ADMIN',
    });

    const dupCrossRes = await fetch(`${baseUrl}/api/staff/customers`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${n24StaffToken}` },
      body: JSON.stringify({
        shop_name: 'Cross Hub Probe',
        owner_name: 'Probe',
        account_type: 'REGULAR_B2B',
        phone: hwhPhone,
        portal_login_enabled: false,
      }),
    });
    assert.equal(dupCrossRes.status, 409);
    const dupCrossBody = (await dupCrossRes.json()) as any;
    assert.equal(dupCrossBody.code, 'PHONE_EXISTS');
    assert.equal(dupCrossBody.sameHub, false);
    assert.equal(dupCrossBody.existingCustomerId, undefined);

    const checkCross = checkCustomerPhone(hwhPhone, n24.id);
    assert.equal(checkCross.exists, true);
    assert.equal(checkCross.same_hub, false);
    assert.equal((checkCross as any).shop_name, undefined);
  } finally {
    server.close();
  }
});
