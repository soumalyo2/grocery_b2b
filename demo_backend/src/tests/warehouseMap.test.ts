import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { env } from '../config/env';

const sourceDb = env.dbPath;
const tempDb = path.join(os.tmpdir(), `bulk-grocery-whmap-${Date.now()}.sqlite`);

fs.copyFileSync(sourceDb, tempDb);
if (fs.existsSync(`${sourceDb}-wal`)) fs.copyFileSync(`${sourceDb}-wal`, `${tempDb}-wal`);
if (fs.existsSync(`${sourceDb}-shm`)) fs.copyFileSync(`${sourceDb}-shm`, `${tempDb}-shm`);
env.dbPath = tempDb;

test('Warehouse Map: Backfill, Assign (Packaged + Loose), Split, Quick Entry, Role Isolation & Empty-Only Reassign', async (t) => {
  const { runMigrations } = await import('../database/migrate');
  runMigrations();

  const { getDb, closeDb } = await import('../database/db');
  const {
    assignProductToWarehouse,
    createWarehouse,
    getWarehouseDetail,
    getWarehouseMap,
    quickAdjustWarehouseStock,
    reassignWarehouseHub,
    transferBetweenWarehouses,
    updateWarehouse,
  } = await import('../services/warehouseMapService');
  const { createGodownScopedProduct } = await import('../services/catalogService');
  const { getDashboardMetrics } = await import('../services/reportService');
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
  const hwh = db.prepare("SELECT id, code, name FROM locations WHERE code = 'HWH'").get() as any;
  const kol = db.prepare("SELECT id, code, name FROM locations WHERE code = 'KOL'").get() as any;
  const superAdminUser = db.prepare("SELECT id, name, phone FROM users WHERE role = 'SUPER_ADMIN' LIMIT 1").get() as any;
  const hwhAdminUser = db
    .prepare("SELECT id, name, phone FROM users WHERE role = 'LOCATION_ADMIN' AND location_id = ? LIMIT 1")
    .get(hwh.id) as any;

  const superActor: any = {
    id: superAdminUser.id,
    name: superAdminUser.name,
    phone: superAdminUser.phone,
    role: 'SUPER_ADMIN',
    locationId: null,
    branchId: null,
    canBillPos: true,
    canCollectDue: true,
    canReceiveTrucks: true,
    jti: 'sa-jti',
  };
  const hwhAdminActor: any = {
    id: hwhAdminUser.id,
    name: hwhAdminUser.name,
    phone: hwhAdminUser.phone,
    role: 'LOCATION_ADMIN',
    locationId: hwh.id,
    branchId: null,
    canBillPos: true,
    canCollectDue: true,
    canReceiveTrucks: true,
    jti: 'hwh-admin-jti',
  };
  const realHwhStaff = db
    .prepare("SELECT id, name, phone, staff_code FROM users WHERE location_id = ? AND role IN ('GODOWN_STAFF', 'STAFF') LIMIT 1")
    .get(hwh.id) as any;

  const hwhStaffActor: any = {
    id: realHwhStaff?.id || hwhAdminUser.id,
    name: realHwhStaff?.name || 'Test Staff',
    phone: realHwhStaff?.phone || '9800000111',
    role: 'GODOWN_STAFF',
    locationId: hwh.id,
    branchId: null,
    staffCode: realHwhStaff?.staff_code || 'STF-HWH-999',
    canBillPos: true,
    canCollectDue: true,
    canReceiveTrucks: true,
    jti: 'stf-jti',
  };

  // 1. Backfill creates 1 primary warehouse per hub & valuation matches Global Dashboard (₹0.00 delta)
  const initialMap = getWarehouseMap(superActor);
  assert.ok(initialMap.hubs.length >= 3);
  const globalMetrics = getDashboardMetrics(null);
  assert.equal(initialMap.summary.globalInventoryValuePaise, globalMetrics.inventoryValuePaise);
  const hwhPrimary = initialMap.warehouses.find((w) => w.hubId === hwh.id && w.isPrimary)!;
  const kolPrimary = initialMap.warehouses.find((w) => w.hubId === kol.id && w.isPrimary)!;
  assert.ok(hwhPrimary && kolPrimary);

  // 2. Create WH-HWH-02 under HWH
  const wh2 = createWarehouse({ hubId: hwh.id, name: 'Howrah Bay B', spaceTag: '~0% · New' }, superActor);
  assert.equal(wh2.code, 'WH-HWH-02');
  assert.equal(wh2.hubId, hwh.id);

  // 3. Assign an UNASSIGNED packaged SKU + a Loose decimal SKU (2.5 L = 2500 milli)
  const pkgProd = createGodownScopedProduct(
    {
      sku: `PKG-TEST-${Date.now().toString().slice(-4)}`,
      name: 'Test Packaged Dal',
      categoryId: 'cat_pulses',
      salesUnit: 'Bag',
      baseUnit: 'kg',
      conversionFactorMillis: 25000,
      ratePaise: 250000,
      minOrderQty: 1,
      maxOrderQty: 500,
      description: 'Test',
      imageKey: 'pulses',
      allocations: [{ locationId: kol.id, initialStockQty: 5, lowStockThreshold: 2 }],
    },
    superActor
  );

  assignProductToWarehouse(wh2.id, { productId: pkgProd.productId, qtyMilli: 20000 }, superActor);

  const looseOil = createGodownScopedProduct(
    {
      sku: `LOOSE-WM-${Date.now().toString().slice(-4)}`,
      name: 'Loose Mustard Pool',
      categoryId: LOOSE_CATEGORY_ID,
      salesUnit: 'L',
      baseUnit: 'L',
      conversionFactorMillis: 1000,
      ratePaise: 14000,
      minOrderQty: 1,
      maxOrderQty: 500,
      description: 'Test loose',
      imageKey: 'oil',
      isLoose: true,
      packLabel: 'Tin',
      packSizeMilli: 20000,
      minQtyMilli: 250,
      qtyStepMilli: 1,
      allowCustomQty: true,
      allocations: [{ locationId: kol.id, initialStockQty: 1, initialPackCount: 1, lowStockThreshold: 5 }],
    },
    superActor
  );

  assignProductToWarehouse(wh2.id, { productId: looseOil.productId, qtyMilli: 2500 }, superActor);
  const wh2Detail = getWarehouseDetail(wh2.id, superActor);
  const looseItem = wh2Detail.items.find((i) => i.productId === looseOil.productId)!;
  assert.equal(looseItem.qtyMilli, 2500);

  // 4. Split 15 Bags (15000 milli) from WH-HWH-02 -> WH-HWH-01 leaves hub total unchanged
  const hwhInvBeforeSplit = (
    db.prepare('SELECT available_qty FROM inventory WHERE location_id = ? AND product_id = ?').get(hwh.id, pkgProd.productId) as any
  ).available_qty;

  transferBetweenWarehouses(
    {
      sourceWarehouseId: wh2.id,
      targetWarehouseId: hwhPrimary.id,
      productId: pkgProd.productId,
      qtyMilli: 15000,
      mode: 'SPLIT',
    },
    superActor
  );

  const hwhInvAfterSplit = (
    db.prepare('SELECT available_qty FROM inventory WHERE location_id = ? AND product_id = ?').get(hwh.id, pkgProd.productId) as any
  ).available_qty;
  assert.equal(hwhInvAfterSplit, hwhInvBeforeSplit);

  assert.throws(
    () =>
      transferBetweenWarehouses(
        {
          sourceWarehouseId: wh2.id,
          targetWarehouseId: hwhPrimary.id,
          productId: pkgProd.productId,
          qtyMilli: 99000,
          mode: 'SPLIT',
        },
        superActor
      ),
    (err: any) => err.statusCode === 409
  );

  // 5. Quick Entry + / - updates both warehouse_stock and hub inventory atomically
  quickAdjustWarehouseStock(wh2.id, { productId: pkgProd.productId, direction: 'IN', qtyMilli: 3000 }, hwhStaffActor);
  const afterQuickIn = (
    db.prepare('SELECT available_qty FROM inventory WHERE location_id = ? AND product_id = ?').get(hwh.id, pkgProd.productId) as any
  ).available_qty;
  assert.equal(afterQuickIn, hwhInvBeforeSplit + 3);

  assert.throws(
    () =>
      quickAdjustWarehouseStock(wh2.id, { productId: pkgProd.productId, direction: 'OUT', qtyMilli: 50000 }, hwhStaffActor),
    (err: any) => err.statusCode === 409
  );

  // 6. Role isolation
  assert.throws(() => getWarehouseDetail(kolPrimary.id, hwhAdminActor), (err: any) => err.statusCode === 403);
  assert.throws(
    () => reassignWarehouseHub(wh2.id, { targetHubId: kol.id }, hwhAdminActor),
    (err: any) => err.statusCode === 403
  );
  assert.throws(
    () => createWarehouse({ hubId: hwh.id, name: 'Blocked' }, hwhStaffActor),
    (err: any) => err.statusCode === 403
  );
  assert.throws(
    () => quickAdjustWarehouseStock(kolPrimary.id, { productId: pkgProd.productId, direction: 'IN', qtyMilli: 1000 }, hwhStaffActor),
    (err: any) => err.statusCode === 403
  );

  // 7. Empty-only reassign-hub + deactivate guards
  assert.throws(
    () => reassignWarehouseHub(wh2.id, { targetHubId: kol.id }, superActor),
    (err: any) => err.statusCode === 409 && err.code === 'WAREHOUSE_NOT_EMPTY'
  );
  assert.throws(
    () => reassignWarehouseHub(hwhPrimary.id, { targetHubId: kol.id }, superActor),
    (err: any) => err.statusCode === 409 && err.code === 'PRIMARY_WAREHOUSE'
  );
  assert.throws(
    () => updateWarehouse(wh2.id, { isActive: false }, superActor),
    (err: any) => err.statusCode === 409
  );
  assert.throws(
    () => updateWarehouse(hwhPrimary.id, { isActive: false }, superActor),
    (err: any) => err.statusCode === 409
  );

  // Empty WH-HWH-02 completely, then reassign to KOL
  transferBetweenWarehouses(
    { sourceWarehouseId: wh2.id, targetWarehouseId: hwhPrimary.id, productId: pkgProd.productId, qtyMilli: 8000, mode: 'MOVE_ALL' },
    superActor
  );
  transferBetweenWarehouses(
    { sourceWarehouseId: wh2.id, targetWarehouseId: hwhPrimary.id, productId: looseOil.productId, qtyMilli: 2500, mode: 'MOVE_ALL' },
    superActor
  );

  const reassignRes = reassignWarehouseHub(wh2.id, { targetHubId: kol.id }, superActor);
  assert.equal(reassignRes.ok, true);
  assert.equal(reassignRes.toHubId, kol.id);
  const movedWh = db.prepare('SELECT hub_id FROM warehouses WHERE id = ?').get(wh2.id) as any;
  assert.equal(movedWh.hub_id, kol.id);

  const auditRow = db
    .prepare("SELECT action FROM audit_logs WHERE action = 'REASSIGN_EMPTY_WAREHOUSE' AND entity_id = ?")
    .get(wh2.id) as any;
  assert.ok(auditRow);
});
