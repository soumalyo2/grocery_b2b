import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../database/db';
import { AppError } from './authService';
import { recordAudit } from './auditService';
import { sseHub } from './sseHub';
import type { UserRole } from '../../../shared/types';

function nextSeq(seqKey: string): number {
  const db = getDb();
  db.prepare(`
    INSERT INTO document_sequences (seq_key, current_val)
    VALUES (?, 0)
    ON CONFLICT(seq_key) DO NOTHING
  `).run(seqKey);
  db.prepare(`UPDATE document_sequences SET current_val = current_val + 1, updated_at = datetime('now') WHERE seq_key = ?`).run(seqKey);
  const row = db.prepare('SELECT current_val FROM document_sequences WHERE seq_key = ?').get(seqKey) as { current_val: number };
  return row.current_val;
}

function todayCompact(): string {
  return new Date().toISOString().slice(0, 10).replace(/-/g, '');
}

function generateTruckCode(): string {
  const d = todayCompact();
  const n = nextSeq(`TRK-${d}`);
  return `TRK-${d}-${String(n).padStart(3, '0')}`;
}

function generateGrnCode(hubCode: string): string {
  const d = todayCompact();
  const n = nextSeq(`GRN-${hubCode.toUpperCase()}-${d}`);
  return `GRN-${hubCode.toUpperCase()}-${d}-${String(n).padStart(4, '0')}`;
}

function computeWeighbridgeVariance(
  goodQty: number,
  damagedQty: number,
  unitWeightKg: number,
  weighbridgeKg?: number | null
): number | null {
  if (!weighbridgeKg || weighbridgeKg <= 0 || unitWeightKg <= 0) return null;
  const expectedKg = (goodQty + damagedQty) * unitWeightKg;
  if (expectedKg <= 0) return null;
  return Number((((weighbridgeKg - expectedKg) / expectedKg) * 100).toFixed(2));
}

function linkMediaAttachments(attachmentIds: string[] | undefined, entityType: string, entityId: string, godownId: string | null) {
  if (!attachmentIds || attachmentIds.length === 0) return;
  const db = getDb();
  const stmt = db.prepare(`
    UPDATE media_attachments
    SET entity_type = ?, entity_id = ?, godown_id = COALESCE(godown_id, ?)
    WHERE id = ?
  `);
  for (const attId of attachmentIds) {
    stmt.run(entityType, entityId, godownId, attId);
  }
}

function refreshParentTruckStatus(truckId: string) {
  const db = getDb();
  const allocs = db
    .prepare('SELECT status, stock_resolution_status FROM truck_allocations WHERE truck_load_id = ?')
    .all(truckId) as { status: string; stock_resolution_status: string }[];

  if (allocs.length === 0) return;

  const statuses = allocs.map((a) => a.status);
  let nextStatus = 'IN_TRANSIT';

  if (statuses.every((s) => s === 'CANCELLED')) {
    nextStatus = 'CANCELLED';
  } else if (statuses.every((s) => s === 'PLANNED')) {
    nextStatus = 'DRAFT';
  } else if (statuses.every((s) => s === 'REFUSED')) {
    nextStatus = 'REFUSED';
  } else if (statuses.every((s) => s === 'RECEIVED' || s === 'CANCELLED')) {
    nextStatus = 'COMPLETED';
  } else if (statuses.some((s) => s === 'DISCREPANCY' || s === 'REFUSED')) {
    nextStatus = 'DISCREPANCY';
  } else if (
    statuses.some((s) => s === 'RECEIVED') &&
    statuses.some((s) => ['PLANNED', 'IN_TRANSIT', 'ARRIVED', 'UNLOADING', 'COUNTED_BY_STAFF', 'RECOUNT_REQUESTED'].includes(s))
  ) {
    nextStatus = 'PARTIALLY_RECEIVED';
  } else {
    nextStatus = 'IN_TRANSIT';
  }

  const completedAt = nextStatus === 'COMPLETED' ? new Date().toISOString() : null;
  db.prepare(`
    UPDATE truck_loads
    SET status = ?, completed_at = COALESCE(?, completed_at), updated_at = datetime('now')
    WHERE id = ?
  `).run(nextStatus, completedAt, truckId);
}

function ensureGodownInventoryRow(godownId: string, sku: string, productName: string, salesUnit: string, unitWeightKg: number) {
  const db = getDb();
  const prod = db.prepare('SELECT id, category_id FROM products WHERE UPPER(sku) = ?').get(sku.toUpperCase()) as
    | { id: string; category_id: string }
    | undefined;
  if (!prod) {
    throw new AppError(404, `Global product SKU ${sku} not found`);
  }

  let gp = db
    .prepare('SELECT id, sales_unit FROM godown_products WHERE location_id = ? AND product_id = ?')
    .get(godownId, prod.id) as { id: string; sales_unit: string } | undefined;

  if (!gp) {
    const gpId = uuidv4();
    const convMillis = Math.max(1, Math.round((unitWeightKg || 1) * 1000));
    db.prepare(`
      INSERT INTO godown_products (
        id, location_id, product_id, sales_unit, base_unit, conversion_factor_millis,
        allow_fractional_sales_unit, min_order_qty, max_order_qty, shipping_weight_grams, rate_paise, is_enabled
      ) VALUES (?, ?, ?, ?, 'kg', ?, 0, 1, 500, ?, 10000, 1)
    `).run(gpId, godownId, prod.id, salesUnit || 'Bag', convMillis, convMillis);
    gp = { id: gpId, sales_unit: salesUnit || 'Bag' };
  }

  let inv = db
    .prepare('SELECT id, available_qty, reserved_qty, COALESCE(damaged_quarantine_qty, 0) as damaged_quarantine_qty FROM inventory WHERE godown_product_id = ?')
    .get(gp.id) as { id: string; available_qty: number; reserved_qty: number; damaged_quarantine_qty: number } | undefined;

  if (!inv) {
    const invId = uuidv4();
    db.prepare(`
      INSERT INTO inventory (id, godown_product_id, location_id, product_id, available_qty, reserved_qty, damaged_quarantine_qty, low_stock_threshold)
      VALUES (?, ?, ?, ?, 0, 0, 0, 15)
    `).run(invId, gp.id, godownId, prod.id);
    inv = { id: invId, available_qty: 0, reserved_qty: 0, damaged_quarantine_qty: 0 };
  }

  return { productId: prod.id, godownProductId: gp.id, salesUnit: gp.sales_unit, inv };
}

export interface CreateTruckLoadInput {
  vehicleNo: string;
  driverName: string;
  driverPhone?: string;
  supplierName: string;
  supplierGstin?: string;
  supplierInvoiceNo?: string;
  ewayBillNo?: string;
  invoicePhotoUrl?: string;
  expectedArrivalDate: string;
  isBlindCount?: boolean;
  notes?: string;
  items: {
    sku: string;
    productName: string;
    hsnCode?: string;
    gstRate?: number;
    salesUnit: string;
    unitWeightKg: number;
    batchNo?: string;
    expiryDate?: string;
    expectedTotalWeightKg?: number;
    totalLoadedQty: number;
    unitCost?: number;
    allocations: { godownId: string; stopOrder?: number; plannedQty: number }[];
  }[];
  actorId: string;
}

export function createTruckLoad(input: CreateTruckLoadInput) {
  const db = getDb();
  const id = uuidv4();
  let truckCode = '';

  db.transaction(() => {
    truckCode = generateTruckCode();
    db.prepare(`
      INSERT INTO truck_loads (
        id, truck_load_id, vehicle_no, driver_name, driver_phone,
        supplier_name, supplier_gstin, supplier_invoice_no, eway_bill_no, invoice_photo_url,
        expected_arrival_date, is_blind_count, status, notes, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'DRAFT', ?, ?)
    `).run(
      id,
      truckCode,
      input.vehicleNo.trim().toUpperCase(),
      input.driverName.trim(),
      input.driverPhone?.trim() || null,
      input.supplierName.trim(),
      input.supplierGstin?.trim() || null,
      input.supplierInvoiceNo?.trim() || null,
      input.ewayBillNo?.trim() || null,
      input.invoicePhotoUrl?.trim() || null,
      input.expectedArrivalDate,
      input.isBlindCount ? 1 : 0,
      input.notes?.trim() || null,
      input.actorId
    );

    for (const item of input.items) {
      const itemId = uuidv4();
      const cleanSku = item.sku.trim().toUpperCase();
      const batchNo = (item.batchNo || '').trim();
      const expectedWeight =
        item.expectedTotalWeightKg ?? Number((item.totalLoadedQty * (item.unitWeightKg || 1)).toFixed(3));

      db.prepare(`
        INSERT INTO truck_load_items (
          id, truck_load_id, sku, product_name, hsn_code, gst_rate, sales_unit,
          unit_weight_kg, batch_no, expiry_date, expected_total_weight_kg, total_loaded_qty, unit_cost
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        itemId,
        id,
        cleanSku,
        item.productName.trim(),
        item.hsnCode?.trim() || null,
        item.gstRate ?? null,
        item.salesUnit.trim(),
        item.unitWeightKg || 1,
        batchNo,
        item.expiryDate || null,
        expectedWeight,
        item.totalLoadedQty,
        item.unitCost ?? null
      );

      for (const alloc of item.allocations) {
        if (alloc.plannedQty <= 0) continue;
        db.prepare(`
          INSERT INTO truck_allocations (
            id, truck_load_id, truck_load_item_id, godown_id, sku, stop_order, planned_qty, status
          ) VALUES (?, ?, ?, ?, ?, ?, ?, 'PLANNED')
        `).run(uuidv4(), id, itemId, alloc.godownId, cleanSku, alloc.stopOrder || 1, alloc.plannedQty);
      }
    }

    recordAudit({
      actorId: input.actorId,
      actorRole: 'SUPER_ADMIN',
      locationId: null,
      action: 'CREATE_TRUCK_LOAD',
      entityType: 'TRUCK_LOAD',
      entityId: truckCode,
      details: { itemCount: input.items.length },
    });
  })();

  return getTruckLoadDetail(id, 'SUPER_ADMIN', null, 'system');
}

export function dispatchTruckLoad(truckId: string, actorId: string) {
  const db = getDb();
  let impactedGodowns: string[] = [];

  db.transaction(() => {
    const load = db.prepare('SELECT * FROM truck_loads WHERE id = ? OR truck_load_id = ?').get(truckId, truckId) as any;
    if (!load) throw new AppError(404, 'Truck load not found');
    if (load.status !== 'DRAFT') {
      throw new AppError(409, `Only DRAFT truck loads can be dispatched (current: ${load.status})`);
    }

    const items = db.prepare('SELECT * FROM truck_load_items WHERE truck_load_id = ?').all(load.id) as any[];
    if (items.length === 0) {
      throw new AppError(400, 'Cannot dispatch a truck load with zero items');
    }

    for (const item of items) {
      const sumRow = db
        .prepare('SELECT COALESCE(SUM(planned_qty), 0) as total_planned FROM truck_allocations WHERE truck_load_item_id = ?')
        .get(item.id) as { total_planned: number };
      if (sumRow.total_planned !== item.total_loaded_qty) {
        throw new AppError(
          400,
          `Split mismatch for ${item.sku} (Batch "${item.batch_no || 'Default'}"): Planned ${sumRow.total_planned} must equal Total Loaded ${item.total_loaded_qty}`
        );
      }
    }

    db.prepare(`
      UPDATE truck_loads
      SET status = 'IN_TRANSIT', dispatched_at = datetime('now'), updated_at = datetime('now')
      WHERE id = ?
    `).run(load.id);

    db.prepare(`
      UPDATE truck_allocations
      SET status = 'IN_TRANSIT'
      WHERE truck_load_id = ? AND status = 'PLANNED'
    `).run(load.id);

    const gRows = db
      .prepare('SELECT DISTINCT godown_id FROM truck_allocations WHERE truck_load_id = ?')
      .all(load.id) as { godown_id: string }[];
    impactedGodowns = gRows.map((g) => g.godown_id);

    recordAudit({
      actorId,
      actorRole: 'SUPER_ADMIN',
      locationId: null,
      action: 'DISPATCH_TRUCK_LOAD',
      entityType: 'TRUCK_LOAD',
      entityId: load.truck_load_id,
      details: { impactedGodowns },
    });
  })();

  for (const gId of impactedGodowns) {
    sseHub.broadcast({ type: 'STOCK_UPDATED', locationId: gId, timestamp: new Date().toISOString() });
  }
  return getTruckLoadDetail(truckId, 'SUPER_ADMIN', null, actorId);
}

export function cancelTruckLoad(truckId: string, reason: string, actorId: string) {
  const db = getDb();
  let impactedGodowns: string[] = [];

  db.transaction(() => {
    const load = db.prepare('SELECT * FROM truck_loads WHERE id = ? OR truck_load_id = ?').get(truckId, truckId) as any;
    if (!load) throw new AppError(404, 'Truck load not found');

    const receivedCount = (
      db
        .prepare("SELECT COUNT(*) as cnt FROM truck_allocations WHERE truck_load_id = ? AND status IN ('RECEIVED', 'DISCREPANCY')")
        .get(load.id) as { cnt: number }
    ).cnt;
    if (receivedCount > 0) {
      throw new AppError(409, 'Cannot cancel truck load after one or more stops have been received');
    }

    db.prepare(`UPDATE truck_loads SET status = 'CANCELLED', notes = COALESCE(notes || ' | ', '') || ?, updated_at = datetime('now') WHERE id = ?`).run(
      `Cancelled: ${reason}`,
      load.id
    );
    db.prepare(`UPDATE truck_allocations SET status = 'CANCELLED' WHERE truck_load_id = ?`).run(load.id);

    const gRows = db
      .prepare('SELECT DISTINCT godown_id FROM truck_allocations WHERE truck_load_id = ?')
      .all(load.id) as { godown_id: string }[];
    impactedGodowns = gRows.map((g) => g.godown_id);

    recordAudit({
      actorId,
      actorRole: 'SUPER_ADMIN',
      locationId: null,
      action: 'CANCEL_TRUCK_LOAD',
      entityType: 'TRUCK_LOAD',
      entityId: load.truck_load_id,
      details: { reason },
    });
  })();

  for (const gId of impactedGodowns) {
    sseHub.broadcast({ type: 'STOCK_UPDATED', locationId: gId, timestamp: new Date().toISOString() });
  }
  return { ok: true };
}

function sanitizeAllocationForRole(row: any, role: UserRole) {
  const isSuper = role === 'SUPER_ADMIN';
  const isStaff = role === 'GODOWN_STAFF' || role === 'STAFF';
  const isBlindLocked = Boolean(row.is_blind_count) && isStaff && !['RECEIVED', 'DISCREPANCY', 'REFUSED'].includes(row.status);

  const base: any = {
    id: row.id,
    truckLoadId: row.truck_load_id,
    truckLoadCode: row.truck_load_code,
    truckLoadItemId: row.truck_load_item_id,
    godownId: row.godown_id,
    godownName: row.godown_name,
    godownCode: row.godown_code,
    sku: row.sku,
    productName: row.product_name,
    salesUnit: row.sales_unit,
    unitWeightKg: row.unit_weight_kg,
    batchNo: row.batch_no,
    expiryDate: row.expiry_date,
    stopOrder: row.stop_order,
    leadStaffId: row.lead_staff_id,
    leadStaffName: row.lead_staff_name,
    staffGoodQty: row.staff_good_qty,
    staffDamagedQty: row.staff_damaged_qty,
    staffNote: row.staff_note,
    countedBy: row.counted_by,
    countedAt: row.counted_at,
    approvedGoodQty: row.approved_good_qty,
    approvedDamagedQty: row.approved_damaged_qty,
    adminOverrideReason: row.admin_override_reason,
    adminNote: row.admin_note,
    approvedBy: row.approved_by,
    receivedAt: row.received_at,
    creditedGoodQty: row.credited_good_qty,
    arrivedAt: row.arrived_at,
    unloadingStartedAt: row.unloading_started_at,
    unloadingCompletedAt: row.unloading_completed_at,
    weighbridgeWeightKg: row.weighbridge_weight_kg,
    weightVariancePct: row.weight_variance_pct,
    status: row.status,
    refusalReason: row.refusal_reason,
    returnDocUrl: row.return_doc_url,
    stockResolutionStatus: row.stock_resolution_status,
    stockResolutionAction: row.stock_resolution_action,
    financialClaimStatus: row.financial_claim_status,
    claimType: row.claim_type,
    creditNoteNo: row.credit_note_no,
    claimRefNo: row.claim_ref_no,
    claimOutcome: row.claim_outcome,
    claimDocUrl: row.claim_doc_url,
    resolutionNote: row.resolution_note,
    isBlindCount: Boolean(row.is_blind_count),
    grnRefId: row.grn_ref_id ?? null,
    vehicleNo: row.vehicle_no,
    driverName: row.driver_name,
    supplierName: row.supplier_name,
    expectedArrivalDate: row.expected_arrival_date,
  };

  if (!isBlindLocked) {
    base.plannedQty = row.planned_qty;
    base.shortageQty = row.shortage_qty;
    base.excessQty = row.excess_qty;
  }

  if (isSuper) {
    base.creditAmount = row.credit_amount;
    base.unitCost = row.unit_cost;
  }

  return base;
}

export function listTruckLoads(filters: {
  role: UserRole;
  godownId?: string | null;
  staffUserId?: string;
  status?: string;
}) {
  const db = getDb();
  const conditions: string[] = ['1=1'];
  const params: any[] = [];

  if (filters.status) {
    conditions.push('tl.status = ?');
    params.push(filters.status);
  }

  if (filters.role === 'LOCATION_ADMIN' && filters.godownId) {
    conditions.push('EXISTS (SELECT 1 FROM truck_allocations ta WHERE ta.truck_load_id = tl.id AND ta.godown_id = ?)');
    params.push(filters.godownId);
  } else if (filters.role === 'GODOWN_STAFF' && filters.staffUserId && filters.godownId) {
    conditions.push(`
      EXISTS (
        SELECT 1 FROM truck_allocations ta
        WHERE ta.truck_load_id = tl.id AND ta.godown_id = ?
          AND (ta.lead_staff_id = ? OR EXISTS (
            SELECT 1 FROM allocation_assignees aa WHERE aa.allocation_id = ta.id AND aa.user_id = ? AND aa.unassigned_at IS NULL
          ))
      )
    `);
    params.push(filters.godownId, filters.staffUserId, filters.staffUserId);
  }

  const loads = db
    .prepare(`SELECT * FROM truck_loads tl WHERE ${conditions.join(' AND ')} ORDER BY tl.created_at DESC LIMIT 100`)
    .all(...params) as any[];

  return loads.map((l) => {
    const allocConds = ['ta.truck_load_id = ?'];
    const allocParams: any[] = [l.id];
    if ((filters.role === 'LOCATION_ADMIN' || filters.role === 'GODOWN_STAFF') && filters.godownId) {
      allocConds.push('ta.godown_id = ?');
      allocParams.push(filters.godownId);
    }
    if (filters.role === 'GODOWN_STAFF' && filters.staffUserId) {
      allocConds.push(`(ta.lead_staff_id = ? OR EXISTS (SELECT 1 FROM allocation_assignees aa WHERE aa.allocation_id = ta.id AND aa.user_id = ? AND aa.unassigned_at IS NULL))`);
      allocParams.push(filters.staffUserId, filters.staffUserId);
    }

    const allocs = db
      .prepare(`
        SELECT ta.*, tl.truck_load_id as truck_load_code, tl.is_blind_count,
               tl.vehicle_no, tl.driver_name, tl.supplier_name, tl.expected_arrival_date,
               tli.product_name, tli.sales_unit, tli.unit_weight_kg, tli.batch_no, tli.expiry_date, tli.unit_cost,
               loc.name as godown_name, loc.code as godown_code,
               u.name as lead_staff_name,
               gr.grn_ref_id
        FROM truck_allocations ta
        JOIN truck_loads tl ON ta.truck_load_id = tl.id
        JOIN truck_load_items tli ON ta.truck_load_item_id = tli.id
        JOIN locations loc ON ta.godown_id = loc.id
        LEFT JOIN users u ON ta.lead_staff_id = u.id
        LEFT JOIN grn_records gr ON gr.allocation_id = ta.id
        WHERE ${allocConds.join(' AND ')}
        ORDER BY ta.stop_order ASC, tli.sku ASC
      `)
      .all(...allocParams) as any[];

    return {
      id: l.id,
      truckLoadId: l.truck_load_id,
      vehicleNo: l.vehicle_no,
      driverName: l.driver_name,
      driverPhone: l.driver_phone,
      supplierName: l.supplier_name,
      supplierGstin: l.supplier_gstin,
      supplierInvoiceNo: l.supplier_invoice_no,
      ewayBillNo: l.eway_bill_no,
      invoicePhotoUrl: l.invoice_photo_url,
      expectedArrivalDate: l.expected_arrival_date,
      isBlindCount: l.is_blind_count === 1,
      status: l.status,
      notes: l.notes,
      dispatchedAt: l.dispatched_at,
      completedAt: l.completed_at,
      createdAt: l.created_at,
      allocations: allocs.map((a) => sanitizeAllocationForRole(a, filters.role)),
    };
  });
}

export function getTruckLoadDetail(truckId: string, role: UserRole, godownId: string | null, staffUserId: string) {
  const db = getDb();
  const l = db.prepare('SELECT * FROM truck_loads WHERE id = ? OR truck_load_id = ?').get(truckId, truckId) as any;
  if (!l) throw new AppError(404, 'Truck load not found');

  const items = db.prepare('SELECT * FROM truck_load_items WHERE truck_load_id = ?').all(l.id) as any[];

  const allocConds = ['ta.truck_load_id = ?'];
  const allocParams: any[] = [l.id];
  if ((role === 'LOCATION_ADMIN' || role === 'GODOWN_STAFF') && godownId) {
    allocConds.push('ta.godown_id = ?');
    allocParams.push(godownId);
  }
  if (role === 'GODOWN_STAFF') {
    allocConds.push(`(ta.lead_staff_id = ? OR EXISTS (SELECT 1 FROM allocation_assignees aa WHERE aa.allocation_id = ta.id AND aa.user_id = ? AND aa.unassigned_at IS NULL))`);
    allocParams.push(staffUserId, staffUserId);
  }

  const allocs = db
    .prepare(`
      SELECT ta.*, tl.truck_load_id as truck_load_code, tl.is_blind_count,
             tl.vehicle_no, tl.driver_name, tl.supplier_name, tl.expected_arrival_date,
             tli.product_name, tli.sales_unit, tli.unit_weight_kg, tli.batch_no, tli.expiry_date, tli.unit_cost,
             loc.name as godown_name, loc.code as godown_code,
             u.name as lead_staff_name,
             gr.grn_ref_id
      FROM truck_allocations ta
      JOIN truck_loads tl ON ta.truck_load_id = tl.id
      JOIN truck_load_items tli ON ta.truck_load_item_id = tli.id
      JOIN locations loc ON ta.godown_id = loc.id
      LEFT JOIN users u ON ta.lead_staff_id = u.id
      LEFT JOIN grn_records gr ON gr.allocation_id = ta.id
      WHERE ${allocConds.join(' AND ')}
      ORDER BY ta.stop_order ASC, tli.sku ASC
    `)
    .all(...allocParams) as any[];

  if ((role === 'LOCATION_ADMIN' || role === 'GODOWN_STAFF') && allocs.length === 0) {
    throw new AppError(403, 'Access denied: truck load is not allocated to your godown');
  }

  const enrichedAllocs = allocs.map((a) => {
    const clean = sanitizeAllocationForRole(a, role);
    clean.assignees = db
      .prepare(`
        SELECT aa.*, u.name as user_name, u.staff_code
        FROM allocation_assignees aa
        JOIN users u ON aa.user_id = u.id
        WHERE aa.allocation_id = ? AND aa.unassigned_at IS NULL
        ORDER BY aa.role_in_task ASC, aa.assigned_at ASC
      `)
      .all(a.id);
    clean.revisions = db
      .prepare(`
        SELECT cr.*, u.name as performed_by_name
        FROM count_revisions cr
        JOIN users u ON cr.performed_by = u.id
        WHERE cr.allocation_id = ?
        ORDER BY cr.revision_no ASC
      `)
      .all(a.id);
    clean.attachments = db
      .prepare(`
        SELECT * FROM media_attachments
        WHERE entity_id = ? AND entity_type IN ('COUNT_EVIDENCE', 'GRN_EVIDENCE', 'REFUSAL_DOC', 'CLAIM_DOC')
        ORDER BY created_at ASC
      `)
      .all(a.id);
    return clean;
  });

  const mappedItems =
    role === 'SUPER_ADMIN'
      ? items.map((i) => ({
          id: i.id,
          truckLoadId: i.truck_load_id,
          sku: i.sku,
          productName: i.product_name,
          hsnCode: i.hsn_code,
          gstRate: i.gst_rate,
          salesUnit: i.sales_unit,
          unitWeightKg: i.unit_weight_kg,
          batchNo: i.batch_no,
          expiryDate: i.expiry_date,
          expectedTotalWeightKg: i.expected_total_weight_kg,
          totalLoadedQty: i.total_loaded_qty,
          unitCost: i.unit_cost,
        }))
      : undefined;

  return {
    id: l.id,
    truckLoadId: l.truck_load_id,
    vehicleNo: l.vehicle_no,
    driverName: l.driver_name,
    driverPhone: l.driver_phone,
    supplierName: l.supplier_name,
    supplierGstin: l.supplier_gstin,
    supplierInvoiceNo: l.supplier_invoice_no,
    ewayBillNo: l.eway_bill_no,
    invoicePhotoUrl: l.invoice_photo_url,
    expectedArrivalDate: l.expected_arrival_date,
    isBlindCount: l.is_blind_count === 1,
    status: l.status,
    notes: l.notes,
    dispatchedAt: l.dispatched_at,
    completedAt: l.completed_at,
    createdAt: l.created_at,
    items: mappedItems,
    allocations: enrichedAllocs,
  };
}

export function listHubAllocations(filters: {
  role: UserRole;
  godownId?: string | null;
  staffUserId?: string;
  status?: string;
}) {
  const db = getDb();
  const conditions: string[] = ['1=1'];
  const params: any[] = [];

  if (filters.godownId) {
    conditions.push('ta.godown_id = ?');
    params.push(filters.godownId);
  }
  if (filters.status) {
    conditions.push('ta.status = ?');
    params.push(filters.status);
  }
  if ((filters.role === 'GODOWN_STAFF' || filters.role === 'STAFF') && filters.staffUserId) {
    conditions.push(`(ta.lead_staff_id = ? OR EXISTS (SELECT 1 FROM allocation_assignees aa WHERE aa.allocation_id = ta.id AND aa.user_id = ? AND aa.unassigned_at IS NULL))`);
    params.push(filters.staffUserId, filters.staffUserId);
  }

  const rows = db
    .prepare(`
      SELECT ta.*, tl.truck_load_id as truck_load_code, tl.is_blind_count,
             tl.vehicle_no, tl.driver_name, tl.supplier_name, tl.expected_arrival_date,
             tli.product_name, tli.sales_unit, tli.unit_weight_kg, tli.batch_no, tli.expiry_date, tli.unit_cost,
             loc.name as godown_name, loc.code as godown_code,
             u.name as lead_staff_name,
             gr.grn_ref_id
      FROM truck_allocations ta
      JOIN truck_loads tl ON ta.truck_load_id = tl.id
      JOIN truck_load_items tli ON ta.truck_load_item_id = tli.id
      JOIN locations loc ON ta.godown_id = loc.id
      LEFT JOIN users u ON ta.lead_staff_id = u.id
      LEFT JOIN grn_records gr ON gr.allocation_id = ta.id
      WHERE ${conditions.join(' AND ')}
      ORDER BY tl.expected_arrival_date DESC, ta.stop_order ASC
      LIMIT 200
    `)
    .all(...params) as any[];

  return rows.map((r) => {
    const clean = sanitizeAllocationForRole(r, filters.role);
    clean.attachments = db
      .prepare(`SELECT * FROM media_attachments WHERE entity_id = ? ORDER BY created_at ASC`)
      .all(r.id);
    clean.revisions = db
      .prepare(`
        SELECT cr.*, u.name as performed_by_name
        FROM count_revisions cr
        JOIN users u ON cr.performed_by = u.id
        WHERE cr.allocation_id = ?
        ORDER BY cr.revision_no ASC
      `)
      .all(r.id);
    return clean;
  });
}

function getScopedAllocationOrThrow(allocationId: string, scopedGodownId: string | null) {
  const db = getDb();
  const alloc = db
    .prepare(`
      SELECT ta.*, tl.truck_load_id as truck_load_code, tl.is_blind_count,
             tli.product_name, tli.sales_unit, tli.unit_weight_kg, tli.batch_no, tli.expiry_date,
             loc.code as godown_code, loc.name as godown_name
      FROM truck_allocations ta
      JOIN truck_loads tl ON ta.truck_load_id = tl.id
      JOIN truck_load_items tli ON ta.truck_load_item_id = tli.id
      JOIN locations loc ON ta.godown_id = loc.id
      WHERE ta.id = ?
    `)
    .get(allocationId) as any;

  if (!alloc) throw new AppError(404, 'Allocation not found');
  if (scopedGodownId && alloc.godown_id !== scopedGodownId) {
    throw new AppError(403, 'Access denied: allocation belongs to another godown');
  }
  return alloc;
}

export function markAllocationArrived(allocationId: string, scopedGodownId: string | null, actorId: string, actorRole: UserRole) {
  const db = getDb();
  let godownId = '';

  db.transaction(() => {
    const alloc = getScopedAllocationOrThrow(allocationId, scopedGodownId);
    if (!['PLANNED', 'IN_TRANSIT'].includes(alloc.status)) {
      throw new AppError(409, `Cannot mark arrived from status ${alloc.status}`);
    }
    godownId = alloc.godown_id;
    db.prepare(`
      UPDATE truck_allocations
      SET status = 'ARRIVED', arrived_at = datetime('now'), arrived_by = ?
      WHERE id = ?
    `).run(actorId, alloc.id);

    recordAudit({
      actorId,
      actorRole,
      locationId: alloc.godown_id,
      action: 'TRUCK_STOP_ARRIVED',
      entityType: 'TRUCK_ALLOCATION',
      entityId: alloc.id,
      details: { truckLoadCode: alloc.truck_load_code, sku: alloc.sku },
    });
  })();

  sseHub.broadcast({ type: 'STOCK_UPDATED', locationId: godownId, timestamp: new Date().toISOString() });
  return { ok: true };
}

export function refuseAllocation(input: {
  allocationId: string;
  scopedGodownId: string | null;
  reason: string;
  returnDocUrl?: string;
  attachmentIds?: string[];
  actorId: string;
  actorRole: UserRole;
}) {
  const db = getDb();
  let godownId = '';

  db.transaction(() => {
    const alloc = getScopedAllocationOrThrow(input.allocationId, input.scopedGodownId);
    if (!['IN_TRANSIT', 'ARRIVED', 'RECOUNT_REQUESTED'].includes(alloc.status)) {
      throw new AppError(409, `Cannot refuse stop in status ${alloc.status}`);
    }
    if ((!input.attachmentIds || input.attachmentIds.length === 0) && !input.returnDocUrl?.trim()) {
      throw new AppError(400, 'Refusal requires evidence photo or return document');
    }

    godownId = alloc.godown_id;
    linkMediaAttachments(input.attachmentIds, 'REFUSAL_DOC', alloc.id, alloc.godown_id);

    db.prepare(`
      UPDATE truck_allocations
      SET status = 'REFUSED',
          refusal_reason = ?,
          refused_by = ?,
          refused_at = datetime('now'),
          return_doc_url = ?,
          credited_good_qty = 0,
          shortage_qty = planned_qty,
          excess_qty = 0,
          stock_resolution_status = 'PENDING',
          stock_resolution_action = 'RETURNED_TO_SUPPLIER',
          financial_claim_status = 'CLAIM_OPEN',
          claim_type = 'REJECTED_RETURN'
      WHERE id = ?
    `).run(input.reason.trim(), input.actorId, input.returnDocUrl?.trim() || null, alloc.id);

    refreshParentTruckStatus(alloc.truck_load_id);
    recordAudit({
      actorId: input.actorId,
      actorRole: input.actorRole,
      locationId: alloc.godown_id,
      action: 'TRUCK_STOP_REFUSED',
      entityType: 'TRUCK_ALLOCATION',
      entityId: alloc.id,
      details: { reason: input.reason.trim(), sku: alloc.sku },
    });
  })();

  sseHub.broadcast({ type: 'STOCK_UPDATED', locationId: godownId, timestamp: new Date().toISOString() });
  return { ok: true };
}

export function assignAllocationStaff(input: {
  allocationId: string;
  scopedGodownId: string | null;
  leadStaffId: string;
  helperIds?: string[];
  reassignReason?: string;
  actorId: string;
  actorRole: UserRole;
}) {
  const db = getDb();
  let godownId = '';

  db.transaction(() => {
    const alloc = getScopedAllocationOrThrow(input.allocationId, input.scopedGodownId);
    godownId = alloc.godown_id;

    const lead = db
      .prepare(
        "SELECT id, location_id, is_active FROM users WHERE id = ? AND (role = 'GODOWN_STAFF' OR (role = 'STAFF' AND COALESCE(can_receive_trucks, 0) = 1))"
      )
      .get(input.leadStaffId) as { id: string; location_id: string; is_active: number } | undefined;
    if (!lead || lead.location_id !== alloc.godown_id || lead.is_active !== 1) {
      throw new AppError(400, 'Lead staff must be an active Godown Staff member in the same hub');
    }

    db.prepare(`
      UPDATE allocation_assignees
      SET unassigned_at = datetime('now'), reassign_reason = ?
      WHERE allocation_id = ? AND unassigned_at IS NULL
    `).run(input.reassignReason?.trim() || 'Reassigned', alloc.id);

    db.prepare(`
      INSERT INTO allocation_assignees (id, allocation_id, user_id, role_in_task, assigned_by)
      VALUES (?, ?, ?, 'LEAD', ?)
    `).run(uuidv4(), alloc.id, lead.id, input.actorId);

    for (const hId of input.helperIds || []) {
      if (hId === lead.id) continue;
      const helper = db
        .prepare("SELECT id, location_id, is_active FROM users WHERE id = ? AND role = 'GODOWN_STAFF'")
        .get(hId) as { id: string; location_id: string; is_active: number } | undefined;
      if (helper && helper.location_id === alloc.godown_id && helper.is_active === 1) {
        db.prepare(`
          INSERT INTO allocation_assignees (id, allocation_id, user_id, role_in_task, assigned_by)
          VALUES (?, ?, ?, 'HELPER', ?)
        `).run(uuidv4(), alloc.id, helper.id, input.actorId);
      }
    }

    db.prepare(`UPDATE truck_allocations SET lead_staff_id = ? WHERE id = ?`).run(lead.id, alloc.id);

    recordAudit({
      actorId: input.actorId,
      actorRole: input.actorRole,
      locationId: alloc.godown_id,
      action: 'ASSIGN_UNLOADING_STAFF',
      entityType: 'TRUCK_ALLOCATION',
      entityId: alloc.id,
      details: { leadStaffId: lead.id, helperIds: input.helperIds || [], reason: input.reassignReason },
    });
  })();

  sseHub.broadcast({ type: 'STOCK_UPDATED', locationId: godownId, timestamp: new Date().toISOString() });
  return { ok: true };
}

export function startUnloading(allocationId: string, scopedGodownId: string | null, actorId: string, actorRole: UserRole) {
  const db = getDb();
  let godownId = '';

  db.transaction(() => {
    const alloc = getScopedAllocationOrThrow(allocationId, scopedGodownId);
    if (actorRole === 'GODOWN_STAFF' || actorRole === 'STAFF') {
      const assigned =
        alloc.lead_staff_id === actorId ||
        Boolean(
          db
            .prepare('SELECT 1 FROM allocation_assignees WHERE allocation_id = ? AND user_id = ? AND unassigned_at IS NULL')
            .get(alloc.id, actorId)
        );
      if (!assigned) {
        throw new AppError(403, 'Access denied: task is not assigned to you');
      }
    }
    if (!['ARRIVED', 'RECOUNT_REQUESTED', 'UNLOADING'].includes(alloc.status)) {
      throw new AppError(409, `Cannot start unloading from status ${alloc.status}`);
    }
    godownId = alloc.godown_id;
    db.prepare(`
      UPDATE truck_allocations
      SET status = 'UNLOADING', unloading_started_at = COALESCE(unloading_started_at, datetime('now'))
      WHERE id = ?
    `).run(alloc.id);
    db.prepare(`UPDATE users SET last_active_at = datetime('now') WHERE id = ?`).run(actorId);
  })();

  sseHub.broadcast({ type: 'STOCK_UPDATED', locationId: godownId, timestamp: new Date().toISOString() });
  return { ok: true };
}

export function submitStaffCount(input: {
  allocationId: string;
  scopedGodownId: string | null;
  goodQty: number;
  damagedQty: number;
  weighbridgeWeightKg?: number;
  attachmentIds?: string[];
  note?: string;
  clientSubmissionId?: string;
  actorId: string;
  actorRole: UserRole;
}) {
  const db = getDb();
  let godownId = '';
  let result: any = null;

  db.transaction(() => {
    const alloc = getScopedAllocationOrThrow(input.allocationId, input.scopedGodownId);
    if (input.actorRole === 'GODOWN_STAFF') {
      const assigned =
        alloc.lead_staff_id === input.actorId ||
        Boolean(
          db
            .prepare('SELECT 1 FROM allocation_assignees WHERE allocation_id = ? AND user_id = ? AND unassigned_at IS NULL')
            .get(alloc.id, input.actorId)
        );
      if (!assigned) {
        throw new AppError(403, 'Access denied: task is not assigned to you');
      }
    }

    if (input.clientSubmissionId) {
      const existingSub = db
        .prepare('SELECT id FROM count_revisions WHERE allocation_id = ? AND reason = ?')
        .get(alloc.id, `client_submission:${input.clientSubmissionId}`);
      if (existingSub) {
        result = { ok: true, idempotentReplay: true, status: alloc.status };
        return;
      }
    }

    if (!['ARRIVED', 'UNLOADING', 'RECOUNT_REQUESTED'].includes(alloc.status)) {
      throw new AppError(409, `Cannot submit physical count when status is ${alloc.status}`);
    }

    godownId = alloc.godown_id;
    const revRow = db
      .prepare('SELECT COALESCE(MAX(revision_no), 0) as max_rev FROM count_revisions WHERE allocation_id = ?')
      .get(alloc.id) as { max_rev: number };
    const nextRev = revRow.max_rev + 1;

    const physical = input.goodQty + input.damagedQty;
    const shortage = Math.max(0, alloc.planned_qty - physical);
    const excess = Math.max(0, physical - alloc.planned_qty);
    const variancePct = computeWeighbridgeVariance(input.goodQty, input.damagedQty, alloc.unit_weight_kg, input.weighbridgeWeightKg);

    linkMediaAttachments(input.attachmentIds, 'COUNT_EVIDENCE', alloc.id, alloc.godown_id);

    db.prepare(`
      INSERT INTO count_revisions (
        id, allocation_id, revision_no, action, good_qty, damaged_qty, weighbridge_weight_kg, note, reason, performed_by
      ) VALUES (?, ?, ?, 'SUBMITTED', ?, ?, ?, ?, ?, ?)
    `).run(
      uuidv4(),
      alloc.id,
      nextRev,
      input.goodQty,
      input.damagedQty,
      input.weighbridgeWeightKg ?? null,
      input.note?.trim() || null,
      input.clientSubmissionId ? `client_submission:${input.clientSubmissionId}` : null,
      input.actorId
    );

    db.prepare(`
      UPDATE truck_allocations
      SET staff_good_qty = ?,
          staff_damaged_qty = ?,
          staff_note = ?,
          counted_by = ?,
          counted_at = datetime('now'),
          unloading_started_at = COALESCE(unloading_started_at, datetime('now')),
          unloading_completed_at = datetime('now'),
          weighbridge_weight_kg = ?,
          weight_variance_pct = ?,
          shortage_qty = ?,
          excess_qty = ?,
          status = 'COUNTED_BY_STAFF'
      WHERE id = ?
    `).run(
      input.goodQty,
      input.damagedQty,
      input.note?.trim() || null,
      input.actorId,
      input.weighbridgeWeightKg ?? null,
      variancePct,
      shortage,
      excess,
      alloc.id
    );

    db.prepare(`UPDATE users SET last_active_at = datetime('now') WHERE id = ?`).run(input.actorId);
    result = { ok: true, idempotentReplay: false, status: 'COUNTED_BY_STAFF', weightVariancePct: variancePct };
  })();

  if (godownId) {
    sseHub.broadcast({ type: 'STOCK_UPDATED', locationId: godownId, timestamp: new Date().toISOString() });
  }
  return result;
}

export function requestRecount(allocationId: string, scopedGodownId: string | null, reason: string, actorId: string, actorRole: UserRole) {
  const db = getDb();
  let godownId = '';

  db.transaction(() => {
    const alloc = getScopedAllocationOrThrow(allocationId, scopedGodownId);
    if (alloc.status !== 'COUNTED_BY_STAFF') {
      throw new AppError(409, `Recount can only be requested when status is COUNTED_BY_STAFF (current: ${alloc.status})`);
    }
    godownId = alloc.godown_id;
    const revRow = db
      .prepare('SELECT COALESCE(MAX(revision_no), 0) as max_rev FROM count_revisions WHERE allocation_id = ?')
      .get(alloc.id) as { max_rev: number };

    db.prepare(`
      INSERT INTO count_revisions (
        id, allocation_id, revision_no, action, good_qty, damaged_qty, weighbridge_weight_kg, reason, performed_by
      ) VALUES (?, ?, ?, 'RECOUNT_REQUESTED', ?, ?, ?, ?, ?)
    `).run(
      uuidv4(),
      alloc.id,
      revRow.max_rev + 1,
      alloc.staff_good_qty ?? 0,
      alloc.staff_damaged_qty ?? 0,
      alloc.weighbridge_weight_kg ?? null,
      reason.trim(),
      actorId
    );

    db.prepare(`UPDATE truck_allocations SET status = 'RECOUNT_REQUESTED', admin_note = ? WHERE id = ?`).run(
      reason.trim(),
      alloc.id
    );

    recordAudit({
      actorId,
      actorRole,
      locationId: alloc.godown_id,
      action: 'REQUEST_RECOUNT',
      entityType: 'TRUCK_ALLOCATION',
      entityId: alloc.id,
      details: { reason: reason.trim() },
    });
  })();

  sseHub.broadcast({ type: 'STOCK_UPDATED', locationId: godownId, timestamp: new Date().toISOString() });
  return { ok: true };
}

export function reopenCountForReallocation(allocationId: string, scopedGodownId: string | null, reason: string, actorId: string, actorRole: UserRole) {
  const db = getDb();
  let godownId = '';

  db.transaction(() => {
    const alloc = getScopedAllocationOrThrow(allocationId, scopedGodownId);
    if (!['UNLOADING', 'COUNTED_BY_STAFF', 'RECOUNT_REQUESTED'].includes(alloc.status)) {
      throw new AppError(409, `Cannot reopen count from status ${alloc.status}`);
    }
    godownId = alloc.godown_id;
    const revRow = db
      .prepare('SELECT COALESCE(MAX(revision_no), 0) as max_rev FROM count_revisions WHERE allocation_id = ?')
      .get(alloc.id) as { max_rev: number };

    db.prepare(`
      INSERT INTO count_revisions (
        id, allocation_id, revision_no, action, good_qty, damaged_qty, weighbridge_weight_kg, reason, performed_by
      ) VALUES (?, ?, ?, 'VOIDED_FOR_REALLOCATION', ?, ?, ?, ?, ?)
    `).run(
      uuidv4(),
      alloc.id,
      revRow.max_rev + 1,
      alloc.staff_good_qty ?? 0,
      alloc.staff_damaged_qty ?? 0,
      alloc.weighbridge_weight_kg ?? null,
      reason.trim(),
      actorId
    );

    db.prepare(`
      UPDATE truck_allocations
      SET status = 'ARRIVED',
          admin_note = ?
      WHERE id = ?
    `).run(`Reopened: ${reason.trim()}`, alloc.id);

    recordAudit({
      actorId,
      actorRole,
      locationId: alloc.godown_id,
      action: 'REOPEN_COUNT_FOR_REALLOCATION',
      entityType: 'TRUCK_ALLOCATION',
      entityId: alloc.id,
      details: { reason: reason.trim() },
    });
  })();

  sseHub.broadcast({ type: 'STOCK_UPDATED', locationId: godownId, timestamp: new Date().toISOString() });
  return { ok: true };
}

export function approveAllocationGrn(input: {
  allocationId: string;
  scopedGodownId: string | null;
  approveIdempotencyKey: string;
  approvedGoodQty?: number;
  approvedDamagedQty?: number;
  adminOverrideReason?: string;
  adminNote?: string;
  weighbridgeWeightKg?: number;
  attachmentIds?: string[];
  actorId: string;
  actorRole: UserRole;
}) {
  const db = getDb();
  let godownId = '';
  let grnRecord: any = null;

  db.transaction(() => {
    const existingByIdem = db
      .prepare('SELECT * FROM grn_records WHERE approve_idempotency_key = ?')
      .get(input.approveIdempotencyKey) as any;
    if (existingByIdem) {
      grnRecord = existingByIdem;
      godownId = existingByIdem.godown_id;
      return;
    }

    const existingByAlloc = db
      .prepare('SELECT * FROM grn_records WHERE allocation_id = ?')
      .get(input.allocationId) as any;
    if (existingByAlloc) {
      throw new AppError(409, `GRN ${existingByAlloc.grn_ref_id} already approved for this allocation`);
    }

    const alloc = getScopedAllocationOrThrow(input.allocationId, input.scopedGodownId);
    if (!['COUNTED_BY_STAFF', 'ARRIVED', 'UNLOADING'].includes(alloc.status)) {
      throw new AppError(409, `Cannot approve GRN from status ${alloc.status}`);
    }

    godownId = alloc.godown_id;
    const goodQty = input.approvedGoodQty ?? alloc.staff_good_qty;
    const damagedQty = input.approvedDamagedQty ?? alloc.staff_damaged_qty ?? 0;

    if (goodQty === null || goodQty === undefined || goodQty < 0 || damagedQty < 0) {
      throw new AppError(400, 'Approved good and damaged quantities must be non-negative integers');
    }

    const isOverridingStaff =
      alloc.staff_good_qty !== null &&
      (goodQty !== alloc.staff_good_qty || damagedQty !== (alloc.staff_damaged_qty ?? 0));

    if (isOverridingStaff && !input.adminOverrideReason?.trim()) {
      throw new AppError(400, 'Admin override reason is required when changing staff submitted counts');
    }

    if (isOverridingStaff) {
      const revRow = db
        .prepare('SELECT COALESCE(MAX(revision_no), 0) as max_rev FROM count_revisions WHERE allocation_id = ?')
        .get(alloc.id) as { max_rev: number };
      db.prepare(`
        INSERT INTO count_revisions (
          id, allocation_id, revision_no, action, good_qty, damaged_qty, weighbridge_weight_kg, reason, performed_by
        ) VALUES (?, ?, ?, 'ADMIN_EDITED', ?, ?, ?, ?, ?)
      `).run(
        uuidv4(),
        alloc.id,
        revRow.max_rev + 1,
        goodQty,
        damagedQty,
        input.weighbridgeWeightKg ?? alloc.weighbridge_weight_kg ?? null,
        input.adminOverrideReason!.trim(),
        input.actorId
      );
    }

    const weighbridge = input.weighbridgeWeightKg ?? alloc.weighbridge_weight_kg ?? null;
    const variancePct = computeWeighbridgeVariance(goodQty, damagedQty, alloc.unit_weight_kg, weighbridge);

    const physical = goodQty + damagedQty;
    const shortageQty = Math.max(0, alloc.planned_qty - physical);
    const excessQty = Math.max(0, physical - alloc.planned_qty);
    const creditNow = Math.min(goodQty, alloc.planned_qty);

    const grnRefId = generateGrnCode(alloc.godown_code);
    const grnId = uuidv4();

    linkMediaAttachments(input.attachmentIds, 'GRN_EVIDENCE', alloc.id, alloc.godown_id);

    // Credit sellable available_qty immediately and damaged_qty to quarantine
    const { productId, godownProductId, inv } = ensureGodownInventoryRow(
      alloc.godown_id,
      alloc.sku,
      alloc.product_name,
      alloc.sales_unit,
      alloc.unit_weight_kg
    );

    if (creditNow > 0) {
      const afterAvail = inv.available_qty + creditNow;
      db.prepare(`UPDATE inventory SET available_qty = ?, updated_at = datetime('now') WHERE id = ?`).run(
        afterAvail,
        inv.id
      );

      db.prepare(`
        INSERT INTO stock_movements (
          id, godown_id, sku, product_id, godown_product_id, ref_type, ref_id,
          change_qty, before_qty, after_qty, reason, note, batch_no, expiry_date, metadata_json, created_by
        ) VALUES (?, ?, ?, ?, ?, 'TRUCK_GRN', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        uuidv4(),
        alloc.godown_id,
        alloc.sku,
        productId,
        godownProductId,
        grnRefId,
        creditNow,
        inv.available_qty,
        afterAvail,
        `Truck GRN (${alloc.truck_load_code})`,
        input.adminNote?.trim() || null,
        alloc.batch_no || null,
        alloc.expiry_date || null,
        JSON.stringify({ truck_load_id: alloc.truck_load_code, grn_ref_id: grnRefId, batch_no: alloc.batch_no }),
        input.actorId
      );

      db.prepare(`
        INSERT INTO inventory_batches (
          id, godown_id, product_id, sku, batch_no, expiry_date, qty, note, grn_ref_id, created_by
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        uuidv4(),
        alloc.godown_id,
        productId,
        alloc.sku,
        alloc.batch_no || grnRefId,
        alloc.expiry_date || null,
        creditNow,
        `Truck ${alloc.truck_load_code}`,
        grnRefId,
        input.actorId
      );
    }

    if (damagedQty > 0) {
      const afterQuarantine = inv.damaged_quarantine_qty + damagedQty;
      db.prepare(`UPDATE inventory SET damaged_quarantine_qty = ?, updated_at = datetime('now') WHERE id = ?`).run(
        afterQuarantine,
        inv.id
      );

      db.prepare(`
        INSERT INTO stock_movements (
          id, godown_id, sku, product_id, godown_product_id, ref_type, ref_id,
          change_qty, before_qty, after_qty, reason, note, batch_no, expiry_date, metadata_json, created_by
        ) VALUES (?, ?, ?, ?, ?, 'TRUCK_DAMAGED_LOG', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        uuidv4(),
        alloc.godown_id,
        alloc.sku,
        productId,
        godownProductId,
        grnRefId,
        damagedQty,
        inv.damaged_quarantine_qty,
        afterQuarantine,
        `Damaged goods quarantined on ${alloc.truck_load_code}`,
        input.adminNote?.trim() || null,
        alloc.batch_no || null,
        alloc.expiry_date || null,
        JSON.stringify({ truck_load_id: alloc.truck_load_code, grn_ref_id: grnRefId }),
        input.actorId
      );
    }

    const hasDiscrepancy = shortageQty > 0 || excessQty > 0 || damagedQty > 0;
    const nextStatus = hasDiscrepancy ? 'DISCREPANCY' : 'RECEIVED';
    const stockResStatus = hasDiscrepancy ? 'PENDING' : 'NONE';
    const finClaimStatus = shortageQty > 0 || damagedQty > 0 ? 'CLAIM_OPEN' : 'NOT_APPLICABLE';

    db.prepare(`
      UPDATE truck_allocations
      SET approved_good_qty = ?,
          approved_damaged_qty = ?,
          admin_override_reason = ?,
          admin_note = ?,
          approved_by = ?,
          received_at = datetime('now'),
          credited_good_qty = ?,
          shortage_qty = ?,
          excess_qty = ?,
          weighbridge_weight_kg = ?,
          weight_variance_pct = ?,
          status = ?,
          stock_resolution_status = ?,
          financial_claim_status = ?
      WHERE id = ?
    `).run(
      goodQty,
      damagedQty,
      input.adminOverrideReason?.trim() || null,
      input.adminNote?.trim() || null,
      input.actorId,
      creditNow,
      shortageQty,
      excessQty,
      weighbridge,
      variancePct,
      nextStatus,
      stockResStatus,
      finClaimStatus,
      alloc.id
    );

    db.prepare(`
      INSERT INTO grn_records (
        id, grn_ref_id, allocation_id, approve_idempotency_key, truck_load_id, godown_id, sku,
        batch_no, expiry_date, planned_qty, approved_good_qty, credited_good_qty, damaged_qty,
        shortage_qty, excess_qty, weighbridge_weight_kg, weight_variance_pct, approved_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      grnId,
      grnRefId,
      alloc.id,
      input.approveIdempotencyKey,
      alloc.truck_load_id,
      alloc.godown_id,
      alloc.sku,
      alloc.batch_no || '',
      alloc.expiry_date || null,
      alloc.planned_qty,
      goodQty,
      creditNow,
      damagedQty,
      shortageQty,
      excessQty,
      weighbridge,
      variancePct,
      input.actorId
    );

    grnRecord = db.prepare('SELECT * FROM grn_records WHERE id = ?').get(grnId);
    refreshParentTruckStatus(alloc.truck_load_id);

    recordAudit({
      actorId: input.actorId,
      actorRole: input.actorRole,
      locationId: alloc.godown_id,
      action: 'APPROVE_TRUCK_GRN',
      entityType: 'GRN',
      entityId: grnRefId,
      details: {
        sku: alloc.sku,
        plannedQty: alloc.planned_qty,
        approvedGoodQty: goodQty,
        creditedGoodQty: creditNow,
        damagedQty,
        shortageQty,
        excessQty,
        weightVariancePct: variancePct,
      },
    });
  })();

  if (godownId) {
    sseHub.broadcast({ type: 'STOCK_UPDATED', locationId: godownId, timestamp: new Date().toISOString() });
  }
  return { grn: grnRecord };
}

export function reallocateTruckAllocation(input: {
  truckId: string;
  truckLoadItemId: string;
  fromGodownId: string;
  toGodownId: string;
  movedQty: number;
  reason: string;
  actorId: string;
}) {
  const db = getDb();
  if (input.fromGodownId === input.toGodownId) {
    throw new AppError(400, 'Source and destination godowns must differ');
  }
  if (!(input.movedQty > 0)) {
    throw new AppError(400, 'Moved quantity must be positive');
  }

  db.transaction(() => {
    const load = db.prepare('SELECT * FROM truck_loads WHERE id = ? OR truck_load_id = ?').get(input.truckId, input.truckId) as any;
    if (!load) throw new AppError(404, 'Truck load not found');

    const fromAlloc = db
      .prepare('SELECT * FROM truck_allocations WHERE truck_load_id = ? AND truck_load_item_id = ? AND godown_id = ?')
      .get(load.id, input.truckLoadItemId, input.fromGodownId) as any;
    if (!fromAlloc) throw new AppError(404, 'Source allocation not found');

    if (!['PLANNED', 'IN_TRANSIT', 'ARRIVED'].includes(fromAlloc.status)) {
      throw new AppError(
        409,
        `Reallocation blocked while allocation is in ${fromAlloc.status}. Hub Admin must Reopen / Void Count first.`
      );
    }

    if (fromAlloc.planned_qty < input.movedQty) {
      throw new AppError(400, `Cannot move ${input.movedQty}; source planned qty is ${fromAlloc.planned_qty}`);
    }

    db.prepare('UPDATE truck_allocations SET planned_qty = planned_qty - ? WHERE id = ?').run(input.movedQty, fromAlloc.id);

    const toAlloc = db
      .prepare('SELECT * FROM truck_allocations WHERE truck_load_id = ? AND truck_load_item_id = ? AND godown_id = ?')
      .get(load.id, input.truckLoadItemId, input.toGodownId) as any;

    if (toAlloc) {
      if (!['PLANNED', 'IN_TRANSIT', 'ARRIVED'].includes(toAlloc.status)) {
        throw new AppError(409, `Destination allocation is in ${toAlloc.status} and cannot receive reallocation`);
      }
      db.prepare('UPDATE truck_allocations SET planned_qty = planned_qty + ? WHERE id = ?').run(input.movedQty, toAlloc.id);
    } else {
      const nextStopStatus = load.status === 'DRAFT' ? 'PLANNED' : 'IN_TRANSIT';
      db.prepare(`
        INSERT INTO truck_allocations (
          id, truck_load_id, truck_load_item_id, godown_id, sku, stop_order, planned_qty, status
        ) VALUES (?, ?, ?, ?, ?, 99, ?, ?)
      `).run(uuidv4(), load.id, input.truckLoadItemId, input.toGodownId, fromAlloc.sku, input.movedQty, nextStopStatus);
    }

    db.prepare(`
      INSERT INTO truck_reallocation_logs (
        id, truck_load_id, truck_load_item_id, sku, from_godown_id, to_godown_id, moved_qty, reason, performed_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(uuidv4(), load.id, input.truckLoadItemId, fromAlloc.sku, input.fromGodownId, input.toGodownId, input.movedQty, input.reason.trim(), input.actorId);

    recordAudit({
      actorId: input.actorId,
      actorRole: 'SUPER_ADMIN',
      locationId: null,
      action: 'REALLOCATE_TRUCK_STOCK',
      entityType: 'TRUCK_LOAD',
      entityId: load.truck_load_id,
      details: {
        sku: fromAlloc.sku,
        fromGodownId: input.fromGodownId,
        toGodownId: input.toGodownId,
        movedQty: input.movedQty,
        reason: input.reason.trim(),
      },
    });
  })();

  sseHub.broadcast({ type: 'STOCK_UPDATED', locationId: input.fromGodownId, timestamp: new Date().toISOString() });
  sseHub.broadcast({ type: 'STOCK_UPDATED', locationId: input.toGodownId, timestamp: new Date().toISOString() });
  return { ok: true };
}

export function resolveAllocationStock(input: {
  allocationId: string;
  action: 'REALLOCATED_FROM_STOP' | 'REVISED_MANIFEST' | 'QUARANTINE_RETAINED' | 'WRITE_OFF' | 'RETURNED_TO_SUPPLIER';
  approveExcessQty?: number;
  note?: string;
  actorId: string;
}) {
  const db = getDb();
  let godownId = '';

  db.transaction(() => {
    const alloc = getScopedAllocationOrThrow(input.allocationId, null);
    godownId = alloc.godown_id;

    const pendingExcess = Math.max(0, (alloc.approved_good_qty ?? 0) - alloc.credited_good_qty);
    const excessToCredit = input.approveExcessQty ? Math.min(input.approveExcessQty, pendingExcess) : 0;

    if (excessToCredit > 0) {
      const { productId, godownProductId, inv } = ensureGodownInventoryRow(
        alloc.godown_id,
        alloc.sku,
        alloc.product_name,
        alloc.sales_unit,
        alloc.unit_weight_kg
      );
      const afterAvail = inv.available_qty + excessToCredit;
      db.prepare(`UPDATE inventory SET available_qty = ?, updated_at = datetime('now') WHERE id = ?`).run(
        afterAvail,
        inv.id
      );

      db.prepare(`
        INSERT INTO stock_movements (
          id, godown_id, sku, product_id, godown_product_id, ref_type, ref_id,
          change_qty, before_qty, after_qty, reason, note, batch_no, expiry_date, metadata_json, created_by
        ) VALUES (?, ?, ?, ?, ?, 'TRUCK_EXCESS_APPROVED', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        uuidv4(),
        alloc.godown_id,
        alloc.sku,
        productId,
        godownProductId,
        alloc.truck_load_code,
        excessToCredit,
        inv.available_qty,
        afterAvail,
        `Approved excess stock (${input.action})`,
        input.note?.trim() || null,
        alloc.batch_no || null,
        alloc.expiry_date || null,
        JSON.stringify({ truck_load_id: alloc.truck_load_code }),
        input.actorId
      );

      db.prepare(`UPDATE truck_allocations SET credited_good_qty = credited_good_qty + ? WHERE id = ?`).run(
        excessToCredit,
        alloc.id
      );
    }

    db.prepare(`
      UPDATE truck_allocations
      SET stock_resolution_status = 'STOCK_CLOSED',
          stock_resolution_action = ?,
          resolution_note = COALESCE(resolution_note || ' | ', '') || ?,
          resolved_by = ?,
          resolved_at = datetime('now')
      WHERE id = ?
    `).run(input.action, input.note?.trim() || input.action, input.actorId, alloc.id);

    recordAudit({
      actorId: input.actorId,
      actorRole: 'SUPER_ADMIN',
      locationId: alloc.godown_id,
      action: 'RESOLVE_ALLOCATION_STOCK',
      entityType: 'TRUCK_ALLOCATION',
      entityId: alloc.id,
      details: { action: input.action, excessToCredit },
    });
  })();

  sseHub.broadcast({ type: 'STOCK_UPDATED', locationId: godownId, timestamp: new Date().toISOString() });
  return { ok: true };
}

export function resolveAllocationClaim(input: {
  allocationId: string;
  financialClaimStatus: 'CLAIM_OPEN' | 'PARTIALLY_SETTLED' | 'SETTLED' | 'WRITTEN_OFF';
  claimType: 'SUPPLIER_CREDIT_NOTE' | 'TRANSPORTER_CLAIM' | 'WRITE_OFF' | 'REJECTED_RETURN' | 'NONE';
  creditNoteNo?: string;
  creditAmount?: number;
  claimRefNo?: string;
  claimOutcome?: string;
  claimDocUrl?: string;
  attachmentIds?: string[];
  resolutionNote?: string;
  actorId: string;
}) {
  // Enforce structured validation (422 Unprocessable Entity)
  if (input.claimType === 'SUPPLIER_CREDIT_NOTE') {
    if (!input.creditNoteNo?.trim() || !(Number(input.creditAmount) > 0)) {
      throw new AppError(422, 'Supplier Credit Note requires credit_note_no and a positive credit_amount');
    }
  } else if (input.claimType === 'TRANSPORTER_CLAIM') {
    if (!input.claimRefNo?.trim() || !input.claimOutcome?.trim()) {
      throw new AppError(422, 'Transporter Claim requires claim_ref_no and claim_outcome');
    }
  } else if (input.claimType === 'WRITE_OFF') {
    if (!input.resolutionNote?.trim() || input.resolutionNote.trim().length < 3) {
      throw new AppError(422, 'Write-off requires authorization resolution_note');
    }
  } else if (input.claimType === 'REJECTED_RETURN') {
    if (!input.claimDocUrl?.trim() && (!input.attachmentIds || input.attachmentIds.length === 0)) {
      throw new AppError(422, 'Rejected Return requires claim_doc_url or uploaded document');
    }
  }

  const db = getDb();
  let godownId = '';

  db.transaction(() => {
    const alloc = getScopedAllocationOrThrow(input.allocationId, null);
    godownId = alloc.godown_id;
    linkMediaAttachments(input.attachmentIds, 'CLAIM_DOC', alloc.id, alloc.godown_id);

    db.prepare(`
      UPDATE truck_allocations
      SET financial_claim_status = ?,
          claim_type = ?,
          credit_note_no = ?,
          credit_amount = ?,
          claim_ref_no = ?,
          claim_outcome = ?,
          claim_doc_url = ?,
          resolution_note = ?,
          resolved_by = ?,
          resolved_at = datetime('now')
      WHERE id = ?
    `).run(
      input.financialClaimStatus,
      input.claimType,
      input.creditNoteNo?.trim() || null,
      input.creditAmount ?? null,
      input.claimRefNo?.trim() || null,
      input.claimOutcome?.trim() || null,
      input.claimDocUrl?.trim() || null,
      input.resolutionNote?.trim() || null,
      input.actorId,
      alloc.id
    );

    recordAudit({
      actorId: input.actorId,
      actorRole: 'SUPER_ADMIN',
      locationId: alloc.godown_id,
      action: 'RESOLVE_FINANCIAL_CLAIM',
      entityType: 'TRUCK_ALLOCATION',
      entityId: alloc.id,
      details: {
        financialClaimStatus: input.financialClaimStatus,
        claimType: input.claimType,
        creditNoteNo: input.creditNoteNo,
        claimRefNo: input.claimRefNo,
      },
    });
  })();

  sseHub.broadcast({ type: 'STOCK_UPDATED', locationId: godownId, timestamp: new Date().toISOString() });
  return { ok: true };
}

export function quarantineOut(input: {
  godownId: string;
  sku: string;
  quantity: number;
  reason: string;
  referenceDoc: string;
  attachmentIds?: string[];
  note?: string;
  actorId: string;
  actorRole: UserRole;
}) {
  const db = getDb();
  const cleanSku = input.sku.trim().toUpperCase();

  const result = db.transaction(() => {
    const row = db
      .prepare(`
        SELECT gp.id as gp_id, p.id as product_id, p.sku, gp.sales_unit,
               i.id as inv_id, COALESCE(i.damaged_quarantine_qty, 0) as damaged_quarantine_qty
        FROM godown_products gp
        JOIN products p ON gp.product_id = p.id
        JOIN inventory i ON i.godown_product_id = gp.id
        WHERE gp.location_id = ? AND UPPER(p.sku) = ?
      `)
      .get(input.godownId, cleanSku) as any;

    if (!row) throw new AppError(404, `SKU ${cleanSku} not found in godown`);
    if (input.quantity <= 0) throw new AppError(400, 'Quantity must be positive');
    if (row.damaged_quarantine_qty < input.quantity) {
      throw new AppError(409, `Only ${row.damaged_quarantine_qty} ${row.sales_unit} in damaged quarantine`);
    }

    const afterQ = row.damaged_quarantine_qty - input.quantity;
    db.prepare(`UPDATE inventory SET damaged_quarantine_qty = ?, updated_at = datetime('now') WHERE id = ?`).run(
      afterQ,
      row.inv_id
    );

    const refId = input.referenceDoc.trim();
    linkMediaAttachments(input.attachmentIds, 'QUARANTINE_OUT_DOC', refId, input.godownId);

    db.prepare(`
      INSERT INTO stock_movements (
        id, godown_id, sku, product_id, godown_product_id, ref_type, ref_id,
        change_qty, before_qty, after_qty, reason, note, metadata_json, created_by
      ) VALUES (?, ?, ?, ?, ?, 'QUARANTINE_OUT', ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      uuidv4(),
      input.godownId,
      row.sku,
      row.product_id,
      row.gp_id,
      refId,
      -input.quantity,
      row.damaged_quarantine_qty,
      afterQ,
      input.reason.trim(),
      input.note?.trim() || null,
      JSON.stringify({ reference_doc: refId }),
      input.actorId
    );

    recordAudit({
      actorId: input.actorId,
      actorRole: input.actorRole,
      locationId: input.godownId,
      action: 'QUARANTINE_OUT',
      entityType: 'INVENTORY',
      entityId: row.sku,
      details: { quantity: input.quantity, afterQuarantine: afterQ, referenceDoc: refId, reason: input.reason.trim() },
    });

    return { ok: true, sku: row.sku, afterQuarantineQty: afterQ };
  })();

  sseHub.broadcast({ type: 'STOCK_UPDATED', locationId: input.godownId, timestamp: new Date().toISOString() });
  return result;
}

export function getNetworkStockMatrix(filters: { search?: string; category?: string; page?: number; limit?: number }) {
  const db = getDb();
  const godowns = db.prepare('SELECT id, name, code FROM locations WHERE is_active = 1 ORDER BY name ASC').all() as {
    id: string;
    name: string;
    code: string;
  }[];

  const conditions: string[] = ['p.is_active = 1'];
  const params: any[] = [];
  if (filters.search?.trim()) {
    const q = `%${filters.search.trim()}%`;
    conditions.push('(p.sku LIKE ? OR p.name LIKE ?)');
    params.push(q, q);
  }
  if (filters.category) {
    conditions.push('p.category_id = ?');
    params.push(filters.category);
  }

  const products = db
    .prepare(`
      SELECT p.id, p.sku, p.name, p.base_unit, c.name as category_name
      FROM products p
      JOIN categories c ON p.category_id = c.id
      WHERE ${conditions.join(' AND ')}
      ORDER BY c.sort_order ASC, p.sku ASC
    `)
    .all(...params) as any[];

  const invRows = db
    .prepare(`
      SELECT p.sku, i.location_id, i.available_qty, i.reserved_qty, COALESCE(i.damaged_quarantine_qty, 0) as damaged_quarantine_qty, gp.sales_unit
      FROM inventory i
      JOIN godown_products gp ON i.godown_product_id = gp.id
      JOIN products p ON i.product_id = p.id
      WHERE COALESCE(gp.is_archived, 0) = 0
    `)
    .all() as any[];

  const transitRows = db
    .prepare(`
      SELECT sku, SUM(planned_qty) as in_transit_qty
      FROM truck_allocations
      WHERE status IN ('PLANNED', 'IN_TRANSIT', 'ARRIVED', 'UNLOADING', 'COUNTED_BY_STAFF', 'RECOUNT_REQUESTED')
      GROUP BY sku
    `)
    .all() as { sku: string; in_transit_qty: number }[];

  const transitMap = new Map<string, number>(transitRows.map((r) => [r.sku, r.in_transit_qty]));
  const invMap = new Map<string, Map<string, any>>();
  for (const r of invRows) {
    if (!invMap.has(r.sku)) invMap.set(r.sku, new Map());
    invMap.get(r.sku)!.set(r.location_id, r);
  }

  const total = products.length;
  const limit = filters.limit && filters.limit > 0 ? Math.min(filters.limit, 100) : 15;
  const page = filters.page && filters.page > 0 ? filters.page : 1;
  const paged = products.slice((page - 1) * limit, page * limit);

  const rows = paged.map((p) => {
    const byGodown: Record<string, { available: number; reserved: number; quarantine: number; salesUnit?: string }> = {};
    let totalSellable = 0;
    let totalReserved = 0;
    let totalQuarantine = 0;
    const gMap = invMap.get(p.sku);
    for (const g of godowns) {
      const cell = gMap?.get(g.id);
      const avail = cell?.available_qty ?? 0;
      const res = cell?.reserved_qty ?? 0;
      const quar = cell?.damaged_quarantine_qty ?? 0;
      byGodown[g.id] = { available: avail, reserved: res, quarantine: quar, salesUnit: cell?.sales_unit };
      totalSellable += avail;
      totalReserved += res;
      totalQuarantine += quar;
    }
    return {
      sku: p.sku,
      name: p.name,
      categoryName: p.category_name,
      baseUnit: p.base_unit,
      byGodown,
      inTransitQty: transitMap.get(p.sku) ?? 0,
      totalReservedQty: totalReserved,
      totalQuarantineQty: totalQuarantine,
      totalSellableQty: totalSellable,
    };
  });

  return { godowns, rows, total, page, limit };
}

export function getNetworkSkuInTransit(sku: string) {
  const db = getDb();
  const cleanSku = sku.trim().toUpperCase();
  const stops = db
    .prepare(`
      SELECT ta.id, ta.sku, ta.planned_qty, ta.status, ta.stop_order,
             tl.id as truck_id, tl.truck_load_id as truck_code, tl.vehicle_no, tl.driver_name,
             tl.supplier_name, tl.expected_arrival_date,
             tli.batch_no, tli.expiry_date, tli.sales_unit,
             loc.id as godown_id, loc.name as godown_name, loc.code as godown_code
      FROM truck_allocations ta
      JOIN truck_loads tl ON ta.truck_load_id = tl.id
      JOIN truck_load_items tli ON ta.truck_load_item_id = tli.id
      JOIN locations loc ON ta.godown_id = loc.id
      WHERE UPPER(ta.sku) = ?
        AND ta.status IN ('PLANNED', 'IN_TRANSIT', 'ARRIVED', 'UNLOADING', 'COUNTED_BY_STAFF', 'RECOUNT_REQUESTED')
      ORDER BY tl.expected_arrival_date ASC, ta.stop_order ASC
    `)
    .all(cleanSku) as any[];
  return { sku: cleanSku, stops };
}

export function getGrnRecord(grnRefId: string, scopedGodownId: string | null) {
  const db = getDb();
  const grn = db
    .prepare(`
      SELECT gr.*, tl.truck_load_id as truck_code, tl.vehicle_no, tl.driver_name, tl.supplier_name,
             tl.supplier_invoice_no, tl.eway_bill_no,
             tli.product_name, tli.sales_unit, tli.unit_weight_kg, tli.hsn_code, tli.gst_rate,
             loc.name as godown_name, loc.code as godown_code, loc.address as godown_address,
             u.name as approved_by_name
      FROM grn_records gr
      JOIN truck_loads tl ON gr.truck_load_id = tl.id
      JOIN truck_allocations ta ON gr.allocation_id = ta.id
      JOIN truck_load_items tli ON ta.truck_load_item_id = tli.id
      JOIN locations loc ON gr.godown_id = loc.id
      JOIN users u ON gr.approved_by = u.id
      WHERE gr.grn_ref_id = ?
    `)
    .get(grnRefId) as any;

  if (!grn) throw new AppError(404, `GRN ${grnRefId} not found`);
  if (scopedGodownId && grn.godown_id !== scopedGodownId) {
    throw new AppError(403, 'Access denied: GRN belongs to another godown');
  }
  return grn;
}

export function getScopedStockMovements(filters: {
  godownId?: string | null;
  sku?: string;
  truckLoadId?: string;
  grnRefId?: string;
  refType?: string;
  dateFrom?: string;
  dateTo?: string;
  limit?: number;
}) {
  const db = getDb();
  const conditions: string[] = ['1=1'];
  const params: any[] = [];

  if (filters.godownId) {
    conditions.push('sm.godown_id = ?');
    params.push(filters.godownId);
  }
  if (filters.sku?.trim()) {
    conditions.push('UPPER(sm.sku) = ?');
    params.push(filters.sku.trim().toUpperCase());
  }
  if (filters.refType?.trim()) {
    conditions.push('sm.ref_type = ?');
    params.push(filters.refType.trim());
  }
  if (filters.grnRefId?.trim()) {
    conditions.push('sm.ref_id = ?');
    params.push(filters.grnRefId.trim());
  }
  if (filters.truckLoadId?.trim()) {
    conditions.push("COALESCE(sm.metadata_json, '') LIKE ?");
    params.push(`%${filters.truckLoadId.trim()}%`);
  }
  if (filters.dateFrom?.trim()) {
    conditions.push('sm.created_at >= ?');
    params.push(filters.dateFrom.trim());
  }
  if (filters.dateTo?.trim()) {
    conditions.push('sm.created_at <= ?');
    params.push(`${filters.dateTo.trim()} 23:59:59`);
  }

  const limit = Math.min(Math.max(filters.limit || 150, 1), 500);
  params.push(limit);

  return db
    .prepare(`
      SELECT sm.*, p.name as product_name, gp.sales_unit, u.name as actor_name,
             l.name as godown_name, l.code as godown_code
      FROM stock_movements sm
      JOIN products p ON sm.product_id = p.id
      JOIN godown_products gp ON sm.godown_product_id = gp.id
      JOIN users u ON sm.created_by = u.id
      JOIN locations l ON sm.godown_id = l.id
      WHERE ${conditions.join(' AND ')}
      ORDER BY sm.created_at DESC, sm.rowid DESC
      LIMIT ?
    `)
    .all(...params);
}
