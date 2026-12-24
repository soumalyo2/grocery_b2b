import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { env } from '../config/env';

const sourceDb = env.dbPath;
const tempDb = path.join(os.tmpdir(), `bulk-grocery-truck-${Date.now()}.sqlite`);

fs.copyFileSync(sourceDb, tempDb);
if (fs.existsSync(`${sourceDb}-wal`)) fs.copyFileSync(`${sourceDb}-wal`, `${tempDb}-wal`);
if (fs.existsSync(`${sourceDb}-shm`)) fs.copyFileSync(`${sourceDb}-shm`, `${tempDb}-shm`);
env.dbPath = tempDb;

test('Truck Distribution 10-point acceptance suite', async (t) => {
  const { getDb, closeDb } = await import('../database/db');
  const { enforceLocationScope } = await import('../middleware/auth');
  const {
    createTruckLoad,
    dispatchTruckLoad,
    getTruckLoadDetail,
    markAllocationArrived,
    assignAllocationStaff,
    startUnloading,
    submitStaffCount,
    reopenCountForReallocation,
    reallocateTruckAllocation,
    approveAllocationGrn,
    quarantineOut,
    resolveAllocationClaim,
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
  const n24 = db.prepare("SELECT id, code FROM locations WHERE code = 'N24'").get() as any;
  const kol = db.prepare("SELECT id, code FROM locations WHERE code = 'KOL'").get() as any;
  const hwh = db.prepare("SELECT id, code FROM locations WHERE code = 'HWH'").get() as any;
  const superAdmin = db.prepare("SELECT id FROM users WHERE role = 'SUPER_ADMIN' LIMIT 1").get() as any;
  const n24Admin = db.prepare("SELECT id FROM users WHERE role = 'LOCATION_ADMIN' AND location_id = ? LIMIT 1").get(n24.id) as any;
  const n24Staff = db.prepare("SELECT id FROM users WHERE role = 'GODOWN_STAFF' AND location_id = ? LIMIT 1").get(n24.id) as any;
  const prod = db.prepare('SELECT sku, name FROM products LIMIT 1').get() as { sku: string; name: string };

  assert.ok(n24 && kol && hwh && superAdmin && n24Admin && n24Staff && prod);

  const getAvail = (locId: string, sku: string) =>
    (db.prepare(`
      SELECT i.available_qty, COALESCE(i.damaged_quarantine_qty, 0) as damaged_quarantine_qty
      FROM inventory i
      JOIN products p ON i.product_id = p.id
      WHERE i.location_id = ? AND p.sku = ?
    `).get(locId, sku) as any) || { available_qty: 0, damaged_quarantine_qty: 0 };

  const kolStart = getAvail(kol.id, prod.sku);
  const hwhStart = getAvail(hwh.id, prod.sku);
  const n24Start = getAvail(n24.id, prod.sku);

  // 1. Multi-batch truck (same SKU with two distinct batches) + blind count
  const truck = createTruckLoad({
    vehicleNo: 'WB-02-TRK-9001',
    driverName: 'Ramesh Yadav',
    supplierName: 'Bengal Agro Mills',
    expectedArrivalDate: '2026-12-25',
    isBlindCount: true,
    items: [
      {
        sku: prod.sku,
        productName: prod.name,
        salesUnit: 'Bag',
        unitWeightKg: 25,
        batchNo: 'BATCH-OCT',
        expiryDate: '2027-10-01',
        totalLoadedQty: 250,
        unitCost: 1850,
        allocations: [
          { godownId: n24.id, stopOrder: 1, plannedQty: 200 },
          { godownId: kol.id, stopOrder: 2, plannedQty: 50 },
        ],
      },
      {
        sku: prod.sku,
        productName: prod.name,
        salesUnit: 'Bag',
        unitWeightKg: 25,
        batchNo: 'BATCH-NOV',
        expiryDate: '2027-11-01',
        totalLoadedQty: 40,
        unitCost: 1900,
        allocations: [{ godownId: n24.id, stopOrder: 1, plannedQty: 40 }],
      },
    ],
    actorId: superAdmin.id,
  });

  dispatchTruckLoad(truck.id, superAdmin.id);

  // 2. Blind-count leak check for GODOWN_STAFF
  const n24Allocs = truck.allocations!.filter((a: any) => a.godownId === n24.id);
  const alloc1 = n24Allocs[0];
  const alloc2 = n24Allocs[1];
  markAllocationArrived(alloc1.id, n24.id, n24Admin.id, 'LOCATION_ADMIN');
  markAllocationArrived(alloc2.id, n24.id, n24Admin.id, 'LOCATION_ADMIN');
  assignAllocationStaff({
    allocationId: alloc1.id,
    scopedGodownId: n24.id,
    leadStaffId: n24Staff.id,
    actorId: n24Admin.id,
    actorRole: 'LOCATION_ADMIN',
  });
  assignAllocationStaff({
    allocationId: alloc2.id,
    scopedGodownId: n24.id,
    leadStaffId: n24Staff.id,
    actorId: n24Admin.id,
    actorRole: 'LOCATION_ADMIN',
  });

  const staffView = getTruckLoadDetail(truck.id, 'GODOWN_STAFF', n24.id, n24Staff.id);
  for (const a of staffView.allocations) {
    assert.equal('plannedQty' in a, false, 'Blind count must omit plannedQty for GODOWN_STAFF');
    assert.equal('unitCost' in a, false, 'GODOWN_STAFF must never see unitCost');
    assert.equal('creditAmount' in a, false, 'GODOWN_STAFF must never see creditAmount');
  }

  // 10. Offline retry idempotency on staff count submission
  startUnloading(alloc1.id, n24.id, n24Staff.id, 'GODOWN_STAFF');
  const sub1 = submitStaffCount({
    allocationId: alloc1.id,
    scopedGodownId: n24.id,
    goodQty: 198,
    damagedQty: 2,
    weighbridgeWeightKg: 5000,
    clientSubmissionId: 'offline-sub-1',
    actorId: n24Staff.id,
    actorRole: 'GODOWN_STAFF',
  });
  assert.equal(sub1.idempotentReplay, false);

  const sub1Replay = submitStaffCount({
    allocationId: alloc1.id,
    scopedGodownId: n24.id,
    goodQty: 198,
    damagedQty: 2,
    weighbridgeWeightKg: 5000,
    clientSubmissionId: 'offline-sub-1',
    actorId: n24Staff.id,
    actorRole: 'GODOWN_STAFF',
  });
  assert.equal(sub1Replay.idempotentReplay, true);

  // 3. Reallocation lock while COUNTED_BY_STAFF -> 409, succeeds after reopenCount
  assert.throws(
    () =>
      reallocateTruckAllocation({
        truckId: truck.id,
        truckLoadItemId: alloc1.truckLoadItemId,
        fromGodownId: n24.id,
        toGodownId: hwh.id,
        movedQty: 10,
        reason: 'Should fail while counted',
        actorId: superAdmin.id,
      }),
    (err: any) => err.statusCode === 409
  );

  startUnloading(alloc2.id, n24.id, n24Staff.id, 'GODOWN_STAFF');
  submitStaffCount({
    allocationId: alloc2.id,
    scopedGodownId: n24.id,
    goodQty: 40,
    damagedQty: 0,
    clientSubmissionId: 'offline-sub-2',
    actorId: n24Staff.id,
    actorRole: 'GODOWN_STAFF',
  });
  reopenCountForReallocation(alloc2.id, n24.id, 'Need to reallocate 5 bags', n24Admin.id, 'LOCATION_ADMIN');
  reallocateTruckAllocation({
    truckId: truck.id,
    truckLoadItemId: alloc2.truckLoadItemId,
    fromGodownId: n24.id,
    toGodownId: hwh.id,
    movedQty: 5,
    reason: 'Mid-route rebalance',
    actorId: superAdmin.id,
  });

  // 4 & 5. Duplicate GRN idempotency + immediate good credit (198) + damaged quarantine (2)
  const idemKey = `approve-${alloc1.id}`;
  const g1 = approveAllocationGrn({
    allocationId: alloc1.id,
    scopedGodownId: n24.id,
    approveIdempotencyKey: idemKey,
    actorId: n24Admin.id,
    actorRole: 'LOCATION_ADMIN',
  });
  const g1Replay = approveAllocationGrn({
    allocationId: alloc1.id,
    scopedGodownId: n24.id,
    approveIdempotencyKey: idemKey,
    actorId: n24Admin.id,
    actorRole: 'LOCATION_ADMIN',
  });
  assert.equal(g1.grn.grn_ref_id, g1Replay.grn.grn_ref_id);

  assert.throws(
    () =>
      approveAllocationGrn({
        allocationId: alloc1.id,
        scopedGodownId: n24.id,
        approveIdempotencyKey: `${idemKey}-different`,
        actorId: n24Admin.id,
        actorRole: 'LOCATION_ADMIN',
      }),
    (err: any) => err.statusCode === 409
  );

  const n24AfterGrn = getAvail(n24.id, prod.sku);
  assert.equal(n24AfterGrn.available_qty, n24Start.available_qty + 198);
  assert.equal(n24AfterGrn.damaged_quarantine_qty, n24Start.damaged_quarantine_qty + 2);
  assert.deepEqual(getAvail(kol.id, prod.sku), kolStart, 'KOL must remain untouched by N24 GRN');

  // Quarantine exit logs QUARANTINE_OUT
  quarantineOut({
    godownId: n24.id,
    sku: prod.sku,
    quantity: 2,
    reason: 'Returned to supplier',
    referenceDoc: 'RTN-N24-001',
    actorId: n24Admin.id,
    actorRole: 'LOCATION_ADMIN',
  });
  const n24AfterQuar = getAvail(n24.id, prod.sku);
  assert.equal(n24AfterQuar.damaged_quarantine_qty, n24Start.damaged_quarantine_qty);

  // 6. Zero-subtraction balance: Planned + Excess = Good + Damaged + Shortage + In Transit
  const alloc1Row = db.prepare('SELECT * FROM truck_allocations WHERE id = ?').get(alloc1.id) as any;
  const inTransit = 0; // already approved
  assert.equal(
    alloc1Row.planned_qty + alloc1Row.excess_qty,
    alloc1Row.approved_good_qty + alloc1Row.approved_damaged_qty + alloc1Row.shortage_qty + inTransit
  );

  // 7. Checkout guard: customer booking cannot reserve In Transit or quarantine stock
  const { createBooking } = await import('../services/bookingService');
  const customer = db.prepare("SELECT id FROM users WHERE role = 'CUSTOMER' LIMIT 1").get() as any;
  const gpKol = db
    .prepare('SELECT id FROM godown_products WHERE location_id = ? AND product_id = (SELECT id FROM products WHERE sku = ?)')
    .get(kol.id, prod.sku) as any;
  if (customer && gpKol) {
    assert.throws(
      () =>
        createBooking({
          customerId: customer.id,
          locationId: kol.id,
          idempotencyKey: `chk-${Date.now()}`,
          items: [{ godownProductId: gpKol.id, qty: kolStart.available_qty + 10 }],
        }),
      (err: any) => err.statusCode === 409
    );
  }

  // 8. Structured financial claim validation -> 422
  assert.throws(
    () =>
      resolveAllocationClaim({
        allocationId: alloc1.id,
        financialClaimStatus: 'SETTLED',
        claimType: 'SUPPLIER_CREDIT_NOTE',
        actorId: superAdmin.id,
      }),
    (err: any) => err.statusCode === 422
  );

  resolveAllocationClaim({
    allocationId: alloc1.id,
    financialClaimStatus: 'SETTLED',
    claimType: 'SUPPLIER_CREDIT_NOTE',
    creditNoteNo: 'CN-2026-88',
    creditAmount: 3700,
    actorId: superAdmin.id,
  });

  // 9. Cross-hub 403 isolation for N24 Hub Admin / Godown Staff on KOL
  let statusCode = 0;
  const mockRes: any = {
    status(c: number) {
      statusCode = c;
      return { json: () => undefined };
    },
  };
  const resScope = enforceLocationScope(
    { user: { id: n24Staff.id, name: 'Suman', phone: '9100000001', role: 'GODOWN_STAFF', locationId: n24.id, branchId: null, jti: 'j' } } as any,
    mockRes,
    kol.id
  );
  assert.equal(resScope, null);
  assert.equal(statusCode, 403);
  assert.deepEqual(getAvail(hwh.id, prod.sku), hwhStart);
});
