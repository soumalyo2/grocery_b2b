import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { env } from '../config/env';

const sourceDb = env.dbPath;
const tempDb = path.join(os.tmpdir(), `bulk-grocery-isolation-${Date.now()}.sqlite`);

fs.copyFileSync(sourceDb, tempDb);
if (fs.existsSync(`${sourceDb}-wal`)) fs.copyFileSync(`${sourceDb}-wal`, `${tempDb}-wal`);
if (fs.existsSync(`${sourceDb}-shm`)) fs.copyFileSync(`${sourceDb}-shm`, `${tempDb}-shm`);
env.dbPath = tempDb;

test('Strict per-godown isolation for N24 vs KOL and HWH', async (t) => {
  const { getDb, closeDb } = await import('../database/db');
  const {
    getInventoryList,
    adjustInventoryByMode,
    updateInventorySkuDetails,
    previewInventoryImport,
    commitInventoryImport,
    clearWholeGodownTable,
  } = await import('../services/inventoryUpgradeService');
  const { enforceLocationScope } = await import('../middleware/auth');

  t.after(() => {
    closeDb();
    try {
      fs.unlinkSync(tempDb);
    } catch {
      // ignore
    }
  });

  const db = getDb();
  const n24 = db.prepare("SELECT id, code FROM locations WHERE code = 'N24'").get() as { id: string; code: string };
  const kol = db.prepare("SELECT id, code FROM locations WHERE code = 'KOL'").get() as { id: string; code: string };
  const hwh = db.prepare("SELECT id, code FROM locations WHERE code = 'HWH'").get() as { id: string; code: string };
  const admin = db.prepare("SELECT id FROM users WHERE role = 'SUPER_ADMIN' LIMIT 1").get() as { id: string };

  assert.ok(n24 && kol && hwh && admin, 'Seeded locations and admin must exist');

  const snapshot = (locId: string) =>
    getInventoryList({ godownId: locId, includeArchived: true }).map((i) => ({
      sku: i.sku,
      ratePaise: i.ratePaise,
      availableSalesQty: i.availableSalesQty,
      reservedSalesQty: i.reservedSalesQty,
      isArchived: i.isArchived,
    }));

  const kolBefore = snapshot(kol.id);
  const hwhBefore = snapshot(hwh.id);
  const n24Before = snapshot(n24.id);
  assert.ok(n24Before.length > 0, 'N24 should have seeded inventory');

  const targetItem = n24Before[0];

  // 1. Adjust on N24
  adjustInventoryByMode({
    godownId: n24.id,
    sku: targetItem.sku,
    mode: 'add',
    quantity: 12,
    reason: 'Isolation test adjust',
    actorId: admin.id,
    actorRole: 'SUPER_ADMIN',
  });
  assert.deepEqual(snapshot(kol.id), kolBefore, 'Adjust on N24 must not touch KOL');
  assert.deepEqual(snapshot(hwh.id), hwhBefore, 'Adjust on N24 must not touch HWH');

  // 2. Inline Rate Edit on N24
  updateInventorySkuDetails({
    godownId: n24.id,
    sku: targetItem.sku,
    godownRatePaise: targetItem.ratePaise + 5000,
    reason: 'Isolation test inline rate edit',
    actorId: admin.id,
    actorRole: 'SUPER_ADMIN',
  });
  assert.deepEqual(snapshot(kol.id), kolBefore, 'Inline rate edit on N24 must not touch KOL');
  assert.deepEqual(snapshot(hwh.id), hwhBefore, 'Inline rate edit on N24 must not touch HWH');

  // 3. Import on N24
  const csvContent = `sku,quantity,note\n${targetItem.sku},5,Isolation test import\n`;
  const preview = await previewInventoryImport({
    godownId: n24.id,
    mode: 'bulk_stock_in',
    filename: 'isolation.csv',
    buffer: Buffer.from(csvContent, 'utf8'),
  });
  commitInventoryImport({
    previewToken: (preview as any).preview_token,
    skipInvalid: false,
    idempotencyKey: `iso-${Date.now()}`,
    actorId: admin.id,
    actorRole: 'SUPER_ADMIN',
    scopedGodownId: n24.id,
  });
  assert.deepEqual(snapshot(kol.id), kolBefore, 'Import on N24 must not touch KOL');
  assert.deepEqual(snapshot(hwh.id), hwhBefore, 'Import on N24 must not touch HWH');

  // 4. Clear All Stock on N24
  clearWholeGodownTable({
    godownId: n24.id,
    mode: 'stock_only',
    confirmText: 'CLEAR N24 STOCK',
    reason: 'Isolation test clear stock',
    actorId: admin.id,
    actorRole: 'LOCATION_ADMIN',
  });
  const n24AfterClear = snapshot(n24.id);
  assert.ok(n24AfterClear.every((i) => i.availableSalesQty === 0), 'N24 available stock should be 0');
  assert.deepEqual(snapshot(kol.id), kolBefore, 'Clear All Stock on N24 must not touch KOL');
  assert.deepEqual(snapshot(hwh.id), hwhBefore, 'Clear All Stock on N24 must not touch HWH');

  // 5. Delete Hub Inventory (archive_products) on N24
  clearWholeGodownTable({
    godownId: n24.id,
    mode: 'archive_products',
    confirmText: 'DELETE N24 INVENTORY',
    reason: 'Isolation test delete hub inventory',
    actorId: admin.id,
    actorRole: 'LOCATION_ADMIN',
  });
  const n24AfterDelete = snapshot(n24.id);
  assert.ok(
    n24AfterDelete.every((i) => i.isArchived || i.reservedSalesQty > 0),
    'N24 products without reserved stock should be archived'
  );
  assert.deepEqual(snapshot(kol.id), kolBefore, 'Delete Hub Inventory on N24 must not touch KOL');
  assert.deepEqual(snapshot(hwh.id), hwhBefore, 'Delete Hub Inventory on N24 must not touch HWH');

  // 6. enforceLocationScope rejects mismatched godown_id with 403 for LOCATION_ADMIN
  let statusCode = 0;
  const mockReq: any = {
    user: { id: 'u1', name: 'N24 Admin', phone: '999', role: 'LOCATION_ADMIN', locationId: n24.id, branchId: null, jti: 'j1' },
  };
  const mockRes: any = {
    status(code: number) {
      statusCode = code;
      return { json: () => undefined };
    },
  };
  const scoped = enforceLocationScope(mockReq, mockRes, kol.id);
  assert.equal(scoped, null);
  assert.equal(statusCode, 403);
});
