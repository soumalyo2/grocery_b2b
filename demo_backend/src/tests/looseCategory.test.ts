import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { env } from '../config/env';

const sourceDb = env.dbPath;
const tempDb = path.join(os.tmpdir(), `bulk-grocery-loose-${Date.now()}.sqlite`);

fs.copyFileSync(sourceDb, tempDb);
if (fs.existsSync(`${sourceDb}-wal`)) fs.copyFileSync(`${sourceDb}-wal`, `${tempDb}-wal`);
if (fs.existsSync(`${sourceDb}-shm`)) fs.copyFileSync(`${sourceDb}-shm`, `${tempDb}-shm`);
env.dbPath = tempDb;

test('Dynamic Loose Category: Pack-to-Loose Pools, Decimal Buying, Returns & Dashboard Valuation', async (t) => {
  const { runMigrations } = await import('../database/migrate');
  runMigrations();

  const { getDb, closeDb } = await import('../database/db');
  const { createGodownScopedProduct } = await import('../services/catalogService');
  const { createBooking } = await import('../services/bookingService');
  const { createInvoice, processItemReturn } = await import('../services/invoiceService');
  const { breakPackToLoose } = await import('../services/inventoryService');
  const { getDashboardMetrics } = await import('../services/reportService');
  const { listLocations } = await import('../services/adminManagementService');
  const { LOOSE_CATEGORY_ID } = await import('../../../shared/constants/catalogue');

  t.after(() => {
    closeDb();
    try {
      fs.unlinkSync(tempDb);
    } catch {
      // ignore
    }
  });

  const db = getDb();
  const hwh = db.prepare("SELECT id, code, name, branch_id FROM locations WHERE code = 'HWH'").get() as any;
  const hwhAdmin = db
    .prepare("SELECT id, role, location_id, branch_id FROM users WHERE role = 'LOCATION_ADMIN' AND location_id = ? LIMIT 1")
    .get(hwh.id) as any;
  const customer = db
    .prepare("SELECT id FROM users WHERE role = 'CUSTOMER' AND is_active = 1 LIMIT 1")
    .get() as any;
  const packagedRice = db
    .prepare("SELECT id, sku FROM products WHERE is_loose = 0 AND base_unit = 'kg' LIMIT 1")
    .get() as any;

  assert.ok(hwh && hwhAdmin && customer && packagedRice);

  // 1. Create Loose Rice (1 Bag = 25 kg, ₹60/kg) linked to packagedRice, stock 1 Bag -> pool = 25000 milli
  const looseRice = createGodownScopedProduct(
    {
      sku: `LOOSE-RICE-${Date.now().toString().slice(-4)}`,
      name: 'Miniket Loose Pool',
      categoryId: LOOSE_CATEGORY_ID,
      salesUnit: 'kg',
      baseUnit: 'kg',
      conversionFactorMillis: 1000,
      ratePaise: 6000, // ₹60.00/kg
      minOrderQty: 1,
      maxOrderQty: 500,
      description: 'Loose rice pool test',
      imageKey: 'rice_miniket',
      isLoose: true,
      packLabel: 'Bag',
      packSizeMilli: 25000,
      minQtyMilli: 250,
      qtyStepMilli: 1,
      allowCustomQty: true,
      sourceProductId: packagedRice.id,
      allocations: [
        {
          locationId: hwh.id,
          initialStockQty: 1,
          initialPackCount: 1,
          lowStockThreshold: 5,
        },
      ],
    },
    { id: hwhAdmin.id, role: 'LOCATION_ADMIN', locationId: hwh.id }
  );

  const riceGpId = looseRice.items[0].godownProductId;
  let riceInv = db
    .prepare('SELECT available_qty_milli, reserved_qty_milli FROM inventory WHERE godown_product_id = ?')
    .get(riceGpId) as any;
  assert.equal(riceInv.available_qty_milli, 25000);
  assert.equal(riceInv.reserved_qty_milli, 0);

  // 2. Order 2 kg from Customer App path -> available = 23000, reserved = 2000, line total = ₹120.00
  const booking = createBooking({
    customerId: customer.id,
    locationId: hwh.id,
    items: [{ godownProductId: riceGpId, qty: 2, qtyMilli: 2000, displayUnit: 'kg' }],
  });
  assert.equal(booking.items[0].lineTotalPaise, 12000);
  riceInv = db
    .prepare('SELECT available_qty_milli, reserved_qty_milli FROM inventory WHERE godown_product_id = ?')
    .get(riceGpId) as any;
  assert.equal(riceInv.available_qty_milli, 23000);
  assert.equal(riceInv.reserved_qty_milli, 2000);

  // 3. Oversell order for 24 kg -> 409 Conflict
  assert.throws(
    () =>
      createBooking({
        customerId: customer.id,
        locationId: hwh.id,
        items: [{ godownProductId: riceGpId, qty: 24, qtyMilli: 24000, displayUnit: 'kg' }],
      }),
    (err: any) => err.statusCode === 409
  );

  // 4. Create Loose Oil (1 Tin = 20 L, ₹140/L), stock 1 Tin -> bill 2.5 L as Guest (Cash Sale)
  const looseOil = createGodownScopedProduct(
    {
      sku: `LOOSE-OIL-${Date.now().toString().slice(-4)}`,
      name: 'Mustard Oil Loose Pool',
      categoryId: LOOSE_CATEGORY_ID,
      salesUnit: 'L',
      baseUnit: 'L',
      conversionFactorMillis: 1000,
      ratePaise: 14000, // ₹140.00/L
      minOrderQty: 1,
      maxOrderQty: 500,
      description: 'Loose oil pool test',
      imageKey: 'oil',
      isLoose: true,
      packLabel: 'Tin',
      packSizeMilli: 20000,
      minQtyMilli: 250,
      qtyStepMilli: 1,
      allowCustomQty: true,
      allocations: [
        {
          locationId: hwh.id,
          initialStockQty: 1,
          initialPackCount: 1,
          lowStockThreshold: 5,
        },
      ],
    },
    { id: hwhAdmin.id, role: 'LOCATION_ADMIN', locationId: hwh.id }
  );

  const invRes = createInvoice(
    {
      godownId: hwh.id,
      branchId: hwh.branch_id,
      walkin_customer: { name: 'Walk-in Cash Guest', phone: '9800009999' },
      orderType: 'WALK_IN',
      fulfillmentType: 'WALK_IN',
      items: [
        {
          productId: looseOil.productId,
          qty: 2.5,
          unitType: 'LITER',
          isLoose: true,
          conversionFactor: 1,
          unitPricePaise: 14000,
        },
      ],
      payments: [{ paymentMode: 'CASH', amountPaise: 35000 }],
    },
    {
      id: hwhAdmin.id,
      role: 'LOCATION_ADMIN',
      locationId: hwh.id,
      branchId: hwh.branch_id,
      name: 'Howrah Admin',
      phone: '9000000002',
      sessionVersion: 1,
      canBillPos: true,
      canCollectDue: true,
      canReceiveTrucks: true,
      jti: 'test-jti',
    }
  );
  assert.equal(invRes.total_amount_paise, 35000);

  let oilInv = db
    .prepare('SELECT available_qty_milli FROM inventory WHERE product_id = ? AND location_id = ?')
    .get(looseOil.productId, hwh.id) as any;
  assert.equal(oilInv.available_qty_milli, 17500);

  // 5. Change live oil price to ₹160/L, then return 0.5 L -> restocks 500 milli & refunds ₹70.00 (snapshotted rate)
  db.prepare('UPDATE godown_products SET rate_paise = 16000 WHERE product_id = ? AND location_id = ?').run(
    looseOil.productId,
    hwh.id
  );
  const retRes = processItemReturn(
    {
      invoiceId: invRes.id,
      invoiceItemId: invRes.items[0].id,
      returnQty: 0.5,
      refundMode: 'CASH',
      reason: 'Customer returned 500ml',
    },
    {
      id: hwhAdmin.id,
      role: 'LOCATION_ADMIN',
      locationId: hwh.id,
      branchId: hwh.branch_id,
      name: 'Howrah Admin',
      phone: '9000000002',
      sessionVersion: 1,
      canBillPos: true,
      canCollectDue: true,
      canReceiveTrucks: true,
      jti: 'test-jti',
    }
  );
  assert.equal(retRes.returns[0].refund_paise, 7000);
  oilInv = db
    .prepare('SELECT available_qty_milli FROM inventory WHERE product_id = ? AND location_id = ?')
    .get(looseOil.productId, hwh.id) as any;
  assert.equal(oilInv.available_qty_milli, 18000);

  // 6. Break Open Pack: 1 Bag from packagedRice -> +25000 milli to looseRice
  const pkgBefore = db
    .prepare('SELECT available_qty FROM inventory WHERE product_id = ? AND location_id = ?')
    .get(packagedRice.id, hwh.id) as any;
  const breakRes = breakPackToLoose({
    godownId: hwh.id,
    looseProductId: looseRice.productId,
    packCount: 1,
    actorId: hwhAdmin.id,
    actorRole: 'LOCATION_ADMIN',
  });
  assert.equal(breakRes.addedMilli, 25000);
  assert.equal(breakRes.sourceAvailableQty, pkgBefore.available_qty - 1);
  assert.equal(breakRes.looseAvailableMilli, 23000 + 25000);

  const ledgerRows = db
    .prepare("SELECT ledger_subtype FROM stock_ledger WHERE reference_id IN (SELECT reference_id FROM stock_ledger WHERE ledger_subtype = 'PACK_BREAK_IN' ORDER BY created_at DESC LIMIT 1)")
    .all() as any[];
  const subtypes = new Set(ledgerRows.map((r) => r.ledger_subtype));
  assert.ok(subtypes.has('PACK_BREAK_OUT') && subtypes.has('PACK_BREAK_IN'));

  // 7. Global Dashboard Inventory Value === sum of Godowns & Pincodes card values (no 1000x inflation)
  const globalMetrics = getDashboardMetrics(null);
  const allLocs = listLocations(false);
  const sumLocInv = allLocs.reduce((s: number, l: any) => s + getDashboardMetrics(l.id).inventoryValuePaise, 0);
  assert.equal(globalMetrics.inventoryValuePaise, sumLocInv);
});
