import { Router } from 'express';
import { z } from 'zod';
import { authenticate, enforceLocationScope, requireRole } from '../middleware/auth';
import {
  collectDueTransaction,
  getCustomerOpenDueItems,
  getReceiptDetail,
  listCustomersWithDues,
  listDueReceipts,
} from '../services/dueCollectionService';

export const dueRouter = Router();

dueRouter.use(authenticate, requireRole('STAFF', 'GODOWN_STAFF', 'LOCATION_ADMIN', 'SUPER_ADMIN'));

function resolveGodown(req: any, res: any): string | null {
  const requested =
    (typeof req.query.godown_id === 'string' && req.query.godown_id) ||
    (typeof req.body?.godown_id === 'string' && req.body.godown_id) ||
    undefined;
  const scoped = enforceLocationScope(req, res, requested);
  if (!scoped && req.user?.role === 'SUPER_ADMIN' && !requested) {
    return 'loc_kolkata';
  }
  return scoped;
}

dueRouter.get('/customers', (req, res, next) => {
  try {
    const godownId = resolveGodown(req, res);
    if (!godownId) return;
    res.json(listCustomersWithDues(godownId));
  } catch (err) {
    next(err);
  }
});

dueRouter.get('/customers/:id/open-items', (req, res, next) => {
  try {
    const godownId = resolveGodown(req, res);
    if (!godownId) return;
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    res.json(getCustomerOpenDueItems(id, godownId));
  } catch (err) {
    next(err);
  }
});

dueRouter.post('/collect', (req, res, next) => {
  try {
    const godownId = resolveGodown(req, res);
    if (!godownId) return;
    const parsed = z
      .object({
        customer_id: z.string().min(1),
        allocation_mode: z.enum(['SPECIFIC', 'FIFO']),
        target_id: z.string().optional(),
        idempotency_key: z.string().min(1),
        note: z.string().max(500).optional(),
        payments: z
          .array(
            z.object({
              payment_mode: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE']),
              amount_paise: z.number().int().positive(),
              reference_no: z.string().max(120).optional(),
            })
          )
          .min(1),
      })
      .parse(req.body);

    res.json(
      collectDueTransaction({
        godownId,
        customerId: parsed.customer_id,
        allocationMode: parsed.allocation_mode,
        targetId: parsed.target_id,
        idempotencyKey: parsed.idempotency_key,
        note: parsed.note,
        payments: parsed.payments.map((p) => ({
          paymentMode: p.payment_mode,
          amountPaise: p.amount_paise,
          referenceNo: p.reference_no,
        })),
        actorId: req.user!.id,
        actorRole: req.user!.role,
      })
    );
  } catch (err) {
    next(err);
  }
});

dueRouter.get('/receipts', (req, res, next) => {
  try {
    const godownId = resolveGodown(req, res);
    if (!godownId) return;
    res.json(
      listDueReceipts({
        godownId,
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
        mode: typeof req.query.mode === 'string' ? req.query.mode : undefined,
        dateFrom: typeof req.query.date_from === 'string' ? req.query.date_from : undefined,
        dateTo: typeof req.query.date_to === 'string' ? req.query.date_to : undefined,
        page: typeof req.query.page === 'string' ? Number(req.query.page) : 1,
        limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : 15,
      })
    );
  } catch (err) {
    next(err);
  }
});

dueRouter.get('/receipts/:receiptNo', (req, res, next) => {
  try {
    const godownId = resolveGodown(req, res);
    if (!godownId) return;
    const receiptNo = Array.isArray(req.params.receiptNo) ? req.params.receiptNo[0] : req.params.receiptNo;
    res.json({ receipt: getReceiptDetail(receiptNo, godownId) });
  } catch (err) {
    next(err);
  }
});
