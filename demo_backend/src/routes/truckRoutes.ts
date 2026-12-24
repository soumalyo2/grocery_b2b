import { Router } from 'express';
import { z } from 'zod';
import { authenticate, enforceLocationScope, requireRole } from '../middleware/auth';
import {
  approveAllocationGrn,
  assignAllocationStaff,
  cancelTruckLoad,
  createTruckLoad,
  dispatchTruckLoad,
  getGrnRecord,
  getNetworkSkuInTransit,
  getNetworkStockMatrix,
  getScopedStockMovements,
  getTruckLoadDetail,
  listHubAllocations,
  listTruckLoads,
  markAllocationArrived,
  reallocateTruckAllocation,
  refuseAllocation,
  reopenCountForReallocation,
  requestRecount,
  resolveAllocationClaim,
  resolveAllocationStock,
  startUnloading,
  submitStaffCount,
} from '../services/truckDistributionService';
import { listCategories } from '../services/catalogService';

export const truckLoadRouter = Router();
export const allocationRouter = Router();
export const grnRouter = Router();
export const networkStockRouter = Router();
export const stockMovementRouter = Router();

function scopedGodown(req: any, res: any): string | null | undefined {
  if (req.user!.role === 'SUPER_ADMIN') {
    return typeof req.query.godown_id === 'string' ? req.query.godown_id : null;
  }
  const requested =
    (typeof req.query.godown_id === 'string' && req.query.godown_id) ||
    (typeof req.body?.godown_id === 'string' && req.body.godown_id) ||
    undefined;
  const resolved = enforceLocationScope(req, res, requested);
  return resolved === null ? undefined : resolved;
}

// ---------- TRUCK LOADS ----------
truckLoadRouter.use(authenticate, requireRole('SUPER_ADMIN', 'LOCATION_ADMIN', 'GODOWN_STAFF'));

truckLoadRouter.get('/', (req, res, next) => {
  try {
    const godownId = scopedGodown(req, res);
    if (godownId === undefined) return;
    const loads = listTruckLoads({
      role: req.user!.role,
      godownId,
      staffUserId: req.user!.id,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
    });
    res.json({ truckLoads: loads });
  } catch (err) {
    next(err);
  }
});

truckLoadRouter.get('/:id', (req, res, next) => {
  try {
    const godownId = scopedGodown(req, res);
    if (godownId === undefined) return;
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const load = getTruckLoadDetail(id, req.user!.role, godownId, req.user!.id);
    res.json({ truckLoad: load });
  } catch (err) {
    next(err);
  }
});

truckLoadRouter.post('/', requireRole('SUPER_ADMIN'), (req, res, next) => {
  try {
    const parsed = z
      .object({
        vehicle_no: z.string().trim().min(3),
        driver_name: z.string().trim().min(2),
        driver_phone: z.string().optional(),
        supplier_name: z.string().trim().min(2),
        supplier_gstin: z.string().optional(),
        supplier_invoice_no: z.string().optional(),
        eway_bill_no: z.string().optional(),
        invoice_photo_url: z.string().optional(),
        expected_arrival_date: z.string().min(8),
        is_blind_count: z.boolean().optional().default(false),
        notes: z.string().optional(),
        items: z
          .array(
            z.object({
              sku: z.string().min(1),
              product_name: z.string().min(1),
              hsn_code: z.string().optional(),
              gst_rate: z.number().min(0).max(100).optional(),
              sales_unit: z.string().min(1),
              unit_weight_kg: z.number().positive(),
              batch_no: z.string().optional().default(''),
              expiry_date: z.string().optional(),
              expected_total_weight_kg: z.number().positive().optional(),
              total_loaded_qty: z.number().int().positive(),
              unit_cost: z.number().nonnegative().optional(),
              allocations: z
                .array(
                  z.object({
                    godown_id: z.string().min(1),
                    stop_order: z.number().int().positive().optional(),
                    planned_qty: z.number().int().nonnegative(),
                  })
                )
                .min(1),
            })
          )
          .min(1),
      })
      .parse(req.body);

    const truckLoad = createTruckLoad({
      vehicleNo: parsed.vehicle_no,
      driverName: parsed.driver_name,
      driverPhone: parsed.driver_phone,
      supplierName: parsed.supplier_name,
      supplierGstin: parsed.supplier_gstin,
      supplierInvoiceNo: parsed.supplier_invoice_no,
      ewayBillNo: parsed.eway_bill_no,
      invoicePhotoUrl: parsed.invoice_photo_url,
      expectedArrivalDate: parsed.expected_arrival_date,
      isBlindCount: parsed.is_blind_count,
      notes: parsed.notes,
      items: parsed.items.map((it) => ({
        sku: it.sku,
        productName: it.product_name,
        hsnCode: it.hsn_code,
        gstRate: it.gst_rate,
        salesUnit: it.sales_unit,
        unitWeightKg: it.unit_weight_kg,
        batchNo: it.batch_no,
        expiryDate: it.expiry_date,
        expectedTotalWeightKg: it.expected_total_weight_kg,
        totalLoadedQty: it.total_loaded_qty,
        unitCost: it.unit_cost,
        allocations: it.allocations.map((a) => ({
          godownId: a.godown_id,
          stopOrder: a.stop_order,
          plannedQty: a.planned_qty,
        })),
      })),
      actorId: req.user!.id,
    });
    res.status(201).json({ truckLoad });
  } catch (err) {
    next(err);
  }
});

truckLoadRouter.post('/:id/dispatch', requireRole('SUPER_ADMIN'), (req, res, next) => {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    res.json({ truckLoad: dispatchTruckLoad(id, req.user!.id) });
  } catch (err) {
    next(err);
  }
});

truckLoadRouter.post('/:id/cancel', requireRole('SUPER_ADMIN'), (req, res, next) => {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const parsed = z.object({ reason: z.string().trim().min(2).default('Cancelled by Super Admin') }).parse(req.body || {});
    res.json(cancelTruckLoad(id, parsed.reason, req.user!.id));
  } catch (err) {
    next(err);
  }
});

truckLoadRouter.post('/:id/reallocate', requireRole('SUPER_ADMIN'), (req, res, next) => {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const parsed = z
      .object({
        truck_load_item_id: z.string().min(1),
        from_godown_id: z.string().min(1),
        to_godown_id: z.string().min(1),
        moved_qty: z.number().int().positive(),
        reason: z.string().trim().min(2),
      })
      .parse(req.body);

    res.json(
      reallocateTruckAllocation({
        truckId: id,
        truckLoadItemId: parsed.truck_load_item_id,
        fromGodownId: parsed.from_godown_id,
        toGodownId: parsed.to_godown_id,
        movedQty: parsed.moved_qty,
        reason: parsed.reason,
        actorId: req.user!.id,
      })
    );
  } catch (err) {
    next(err);
  }
});

// ---------- ALLOCATIONS / RECEIVING LIFECYCLE ----------
allocationRouter.use(authenticate, requireRole('SUPER_ADMIN', 'LOCATION_ADMIN', 'GODOWN_STAFF', 'STAFF'));

allocationRouter.get('/', (req, res, next) => {
  try {
    const godownId = scopedGodown(req, res);
    if (godownId === undefined) return;
    const allocations = listHubAllocations({
      role: req.user!.role,
      godownId,
      staffUserId: req.user!.id,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
    });
    res.json({ allocations });
  } catch (err) {
    next(err);
  }
});

allocationRouter.post('/:id/arrive', requireRole('LOCATION_ADMIN', 'SUPER_ADMIN'), (req, res, next) => {
  try {
    const godownId = scopedGodown(req, res);
    if (godownId === undefined) return;
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    res.json(markAllocationArrived(id, godownId, req.user!.id, req.user!.role));
  } catch (err) {
    next(err);
  }
});

allocationRouter.post('/:id/refuse', requireRole('LOCATION_ADMIN', 'SUPER_ADMIN'), (req, res, next) => {
  try {
    const godownId = scopedGodown(req, res);
    if (godownId === undefined) return;
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const parsed = z
      .object({
        reason: z.string().trim().min(3),
        return_doc_url: z.string().optional(),
        attachment_ids: z.array(z.string()).optional(),
      })
      .parse(req.body);
    res.json(
      refuseAllocation({
        allocationId: id,
        scopedGodownId: godownId,
        reason: parsed.reason,
        returnDocUrl: parsed.return_doc_url,
        attachmentIds: parsed.attachment_ids,
        actorId: req.user!.id,
        actorRole: req.user!.role,
      })
    );
  } catch (err) {
    next(err);
  }
});

allocationRouter.post('/:id/assign', requireRole('LOCATION_ADMIN', 'SUPER_ADMIN'), (req, res, next) => {
  try {
    const godownId = scopedGodown(req, res);
    if (godownId === undefined) return;
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const parsed = z
      .object({
        lead_staff_id: z.string().min(1),
        helper_ids: z.array(z.string()).optional(),
        reassign_reason: z.string().optional(),
      })
      .parse(req.body);
    res.json(
      assignAllocationStaff({
        allocationId: id,
        scopedGodownId: godownId,
        leadStaffId: parsed.lead_staff_id,
        helperIds: parsed.helper_ids,
        reassignReason: parsed.reassign_reason,
        actorId: req.user!.id,
        actorRole: req.user!.role,
      })
    );
  } catch (err) {
    next(err);
  }
});

allocationRouter.post('/:id/start-unloading', (req, res, next) => {
  try {
    const godownId = scopedGodown(req, res);
    if (godownId === undefined) return;
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    res.json(startUnloading(id, godownId, req.user!.id, req.user!.role));
  } catch (err) {
    next(err);
  }
});

allocationRouter.post('/:id/count', (req, res, next) => {
  try {
    const godownId = scopedGodown(req, res);
    if (godownId === undefined) return;
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const parsed = z
      .object({
        good_qty: z.number().int().nonnegative(),
        damaged_qty: z.number().int().nonnegative().default(0),
        weighbridge_weight_kg: z.number().positive().optional(),
        attachment_ids: z.array(z.string()).optional(),
        note: z.string().optional(),
        client_submission_id: z.string().optional(),
      })
      .parse(req.body);

    res.json(
      submitStaffCount({
        allocationId: id,
        scopedGodownId: godownId,
        goodQty: parsed.good_qty,
        damagedQty: parsed.damaged_qty,
        weighbridgeWeightKg: parsed.weighbridge_weight_kg,
        attachmentIds: parsed.attachment_ids,
        note: parsed.note,
        clientSubmissionId: parsed.client_submission_id,
        actorId: req.user!.id,
        actorRole: req.user!.role,
      })
    );
  } catch (err) {
    next(err);
  }
});

allocationRouter.post('/:id/request-recount', requireRole('LOCATION_ADMIN', 'SUPER_ADMIN'), (req, res, next) => {
  try {
    const godownId = scopedGodown(req, res);
    if (godownId === undefined) return;
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const parsed = z.object({ reason: z.string().trim().min(2) }).parse(req.body);
    res.json(requestRecount(id, godownId, parsed.reason, req.user!.id, req.user!.role));
  } catch (err) {
    next(err);
  }
});

allocationRouter.post('/:id/reopen-count', requireRole('LOCATION_ADMIN', 'SUPER_ADMIN'), (req, res, next) => {
  try {
    const godownId = scopedGodown(req, res);
    if (godownId === undefined) return;
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const parsed = z.object({ reason: z.string().trim().min(2) }).parse(req.body);
    res.json(reopenCountForReallocation(id, godownId, parsed.reason, req.user!.id, req.user!.role));
  } catch (err) {
    next(err);
  }
});

allocationRouter.post('/:id/approve', requireRole('LOCATION_ADMIN', 'SUPER_ADMIN'), (req, res, next) => {
  try {
    const godownId = scopedGodown(req, res);
    if (godownId === undefined) return;
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const parsed = z
      .object({
        approve_idempotency_key: z.string().min(1),
        approved_good_qty: z.number().int().nonnegative().optional(),
        approved_damaged_qty: z.number().int().nonnegative().optional(),
        admin_override_reason: z.string().optional(),
        admin_note: z.string().optional(),
        weighbridge_weight_kg: z.number().positive().optional(),
        attachment_ids: z.array(z.string()).optional(),
      })
      .parse(req.body);

    res.json(
      approveAllocationGrn({
        allocationId: id,
        scopedGodownId: godownId,
        approveIdempotencyKey: parsed.approve_idempotency_key,
        approvedGoodQty: parsed.approved_good_qty,
        approvedDamagedQty: parsed.approved_damaged_qty,
        adminOverrideReason: parsed.admin_override_reason,
        adminNote: parsed.admin_note,
        weighbridgeWeightKg: parsed.weighbridge_weight_kg,
        attachmentIds: parsed.attachment_ids,
        actorId: req.user!.id,
        actorRole: req.user!.role,
      })
    );
  } catch (err) {
    next(err);
  }
});

allocationRouter.post('/:id/resolve-stock', requireRole('SUPER_ADMIN'), (req, res, next) => {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const parsed = z
      .object({
        action: z.enum([
          'REALLOCATED_FROM_STOP',
          'REVISED_MANIFEST',
          'QUARANTINE_RETAINED',
          'WRITE_OFF',
          'RETURNED_TO_SUPPLIER',
        ]),
        approve_excess_qty: z.number().int().nonnegative().optional(),
        note: z.string().optional(),
      })
      .parse(req.body);

    res.json(
      resolveAllocationStock({
        allocationId: id,
        action: parsed.action,
        approveExcessQty: parsed.approve_excess_qty,
        note: parsed.note,
        actorId: req.user!.id,
      })
    );
  } catch (err) {
    next(err);
  }
});

allocationRouter.post('/:id/resolve-claim', requireRole('SUPER_ADMIN'), (req, res, next) => {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const parsed = z
      .object({
        financial_claim_status: z.enum(['CLAIM_OPEN', 'PARTIALLY_SETTLED', 'SETTLED', 'WRITTEN_OFF']),
        claim_type: z.enum(['SUPPLIER_CREDIT_NOTE', 'TRANSPORTER_CLAIM', 'WRITE_OFF', 'REJECTED_RETURN', 'NONE']),
        credit_note_no: z.string().optional(),
        credit_amount: z.number().optional(),
        claim_ref_no: z.string().optional(),
        claim_outcome: z.string().optional(),
        claim_doc_url: z.string().optional(),
        attachment_ids: z.array(z.string()).optional(),
        resolution_note: z.string().optional(),
      })
      .parse(req.body);

    res.json(
      resolveAllocationClaim({
        allocationId: id,
        financialClaimStatus: parsed.financial_claim_status,
        claimType: parsed.claim_type,
        creditNoteNo: parsed.credit_note_no,
        creditAmount: parsed.credit_amount,
        claimRefNo: parsed.claim_ref_no,
        claimOutcome: parsed.claim_outcome,
        claimDocUrl: parsed.claim_doc_url,
        attachmentIds: parsed.attachment_ids,
        resolutionNote: parsed.resolution_note,
        actorId: req.user!.id,
      })
    );
  } catch (err) {
    next(err);
  }
});

// ---------- GRN RECORDS ----------
grnRouter.use(authenticate, requireRole('SUPER_ADMIN', 'LOCATION_ADMIN'));

grnRouter.get('/:grnRefId', (req, res, next) => {
  try {
    const godownId = req.user!.role === 'SUPER_ADMIN' ? null : req.user!.locationId;
    const refId = Array.isArray(req.params.grnRefId) ? req.params.grnRefId[0] : req.params.grnRefId;
    res.json({ grn: getGrnRecord(refId, godownId) });
  } catch (err) {
    next(err);
  }
});

grnRouter.get('/:grnRefId/pdf', (req, res, next) => {
  try {
    const godownId = req.user!.role === 'SUPER_ADMIN' ? null : req.user!.locationId;
    const refId = Array.isArray(req.params.grnRefId) ? req.params.grnRefId[0] : req.params.grnRefId;
    const g = getGrnRecord(refId, godownId);
    const html = `<!doctype html>
<html>
<head>
  <meta charset="utf-8" />
  <title>GRN ${g.grn_ref_id}</title>
  <style>
    body { font-family: Arial, sans-serif; padding: 28px; color: #1A2E40; max-width: 780px; margin: auto; }
    .hdr { display: flex; justify-content: space-between; border-bottom: 2px solid #1A2E40; padding-bottom: 12px; margin-bottom: 16px; }
    .grid { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; font-size: 13px; margin-bottom: 18px; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 10px; }
    th, td { border: 1px solid #D9D2C5; padding: 8px 10px; text-align: left; }
    th { background: #F3EDE4; }
    .sig { margin-top: 32px; display: flex; justify-content: space-between; font-size: 12px; color: #555; }
  </style>
</head>
<body>
  <div class="hdr">
    <div>
      <h2 style="margin:0">M. I. Traders — Goods Received Note</h2>
      <div style="font-size:13px;color:#4B6B88">${g.godown_name} (${g.godown_code})</div>
    </div>
    <div style="text-align:right">
      <div style="font-weight:800;font-size:16px">${g.grn_ref_id}</div>
      <div style="font-size:12px">Approved: ${g.approved_at}</div>
    </div>
  </div>
  <div class="grid">
    <div><strong>Truck Load:</strong> ${g.truck_code} (${g.vehicle_no})</div>
    <div><strong>Supplier:</strong> ${g.supplier_name}</div>
    <div><strong>Driver:</strong> ${g.driver_name}</div>
    <div><strong>Invoice / E-Way:</strong> ${g.supplier_invoice_no || '—'} / ${g.eway_bill_no || '—'}</div>
  </div>
  <table>
    <thead>
      <tr><th>SKU</th><th>Product</th><th>Batch / Exp</th><th>Planned</th><th>Good (Credited)</th><th>Damaged</th><th>Shortage</th><th>Excess</th></tr>
    </thead>
    <tbody>
      <tr>
        <td>${g.sku}</td>
        <td>${g.product_name}</td>
        <td>${g.batch_no || '—'} ${g.expiry_date ? `/ ${g.expiry_date}` : ''}</td>
        <td>${g.planned_qty} ${g.sales_unit}</td>
        <td>${g.approved_good_qty} (${g.credited_good_qty})</td>
        <td>${g.damaged_qty}</td>
        <td>${g.shortage_qty}</td>
        <td>${g.excess_qty}</td>
      </tr>
    </tbody>
  </table>
  <div class="sig">
    <div>Approved By: ${g.approved_by_name}</div>
    <div>Weighbridge: ${g.weighbridge_weight_kg ? `${g.weighbridge_weight_kg} kg (${g.weight_variance_pct ?? 0}% var)` : 'N/A'}</div>
  </div>
  <script>window.print();</script>
</body>
</html>`;
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.send(html);
  } catch (err) {
    next(err);
  }
});

// ---------- NETWORK STOCK (SUPER ADMIN ONLY) ----------
networkStockRouter.use(authenticate, requireRole('SUPER_ADMIN'));

networkStockRouter.get('/', (req, res, next) => {
  try {
    const data = getNetworkStockMatrix({
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      category: typeof req.query.category === 'string' ? req.query.category : undefined,
      page: typeof req.query.page === 'string' ? Number(req.query.page) : 1,
      limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : 15,
    });
    res.json({ ...data, categories: listCategories() });
  } catch (err) {
    next(err);
  }
});

networkStockRouter.get('/:sku/in-transit', (req, res, next) => {
  try {
    const sku = Array.isArray(req.params.sku) ? req.params.sku[0] : req.params.sku;
    res.json(getNetworkSkuInTransit(sku));
  } catch (err) {
    next(err);
  }
});

// ---------- SCOPED STOCK MOVEMENTS ----------
stockMovementRouter.use(authenticate, requireRole('SUPER_ADMIN', 'LOCATION_ADMIN'));

stockMovementRouter.get('/', (req, res, next) => {
  try {
    const godownId = scopedGodown(req, res);
    if (godownId === undefined) return;
    const movements = getScopedStockMovements({
      godownId,
      sku: typeof req.query.sku === 'string' ? req.query.sku : undefined,
      truckLoadId: typeof req.query.truck_load_id === 'string' ? req.query.truck_load_id : undefined,
      grnRefId: typeof req.query.grn_ref_id === 'string' ? req.query.grn_ref_id : undefined,
      refType: typeof req.query.ref_type === 'string' ? req.query.ref_type : undefined,
      dateFrom: typeof req.query.date_from === 'string' ? req.query.date_from : undefined,
      dateTo: typeof req.query.date_to === 'string' ? req.query.date_to : undefined,
      limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined,
    });
    res.json({ movements });
  } catch (err) {
    next(err);
  }
});
