import { Router } from 'express';
import { z } from 'zod';
import {
  authenticate,
  enforceBranchScope,
  enforceInvoiceImmutability,
  enforceLocationScope,
  requireRole,
} from '../middleware/auth';
import { getDb } from '../database/db';
import { recordAudit } from '../services/auditService';
import { createNotification } from '../services/notificationService';
import {
  collectDueInstallment,
  createInvoice,
  getCustomerDueSummary,
  getInvoiceById,
  getPosContext,
  listInvoices,
  processItemReturn,
  updateInvoiceDispatch,
} from '../services/invoiceService';
import { updateCustomerBillingCycle } from '../services/posMasterService';

export const invoiceRouter = Router();

invoiceRouter.use(authenticate);

const createInvoiceSchema = z
  .object({
    branchId: z.string().min(1),
    godownId: z.string().min(1),
    customerId: z.string().min(1).optional(),
    walkin_customer: z
      .object({
        name: z.string().trim().min(1, 'Walk-in name is required'),
        phone: z.string().trim().min(10, 'Valid phone number is required'),
        address: z.string().trim().optional(),
      })
      .optional(),
    bookingId: z.string().nullable().optional(),
    orderType: z.enum(['WALK_IN', 'DELIVERY', 'ADMIN_ASSISTED']),
    fulfillmentType: z.enum(['WALK_IN', 'DELIVERY', 'PICKUP']).optional(),
    deliveryFeePaise: z.number().int().min(0).optional(),
    deliveryNote: z.string().max(300).nullable().optional(),
    idempotencyKey: z.string().max(120).nullable().optional(),
    confirmCreditOverride: z.boolean().optional(),
    isTaxEnabled: z.boolean().optional(),
    notes: z.string().max(1000).nullable().optional(),
    items: z
      .array(
        z.object({
          productId: z.string().min(1),
          itemRateId: z.string().nullable().optional(),
          qty: z.number().positive(),
          unitType: z.enum(['BOX', 'BAG', 'KG', 'G', 'LITER', 'ML', 'PIECE']).optional(),
          isLoose: z.boolean().optional(),
          conversionFactor: z.number().positive().optional(),
          unitPricePaise: z.number().int().min(0).optional(),
          gstRatePercent: z.number().min(0).optional(),
        })
      )
      .min(1),
    payments: z
      .array(
        z.object({
          paymentMode: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'CREDIT_ADJUSTMENT']),
          amountPaise: z.number().int().positive(),
          referenceNo: z.string().max(120).nullable().optional(),
          notes: z.string().max(500).nullable().optional(),
        })
      )
      .optional(),
  })
  .refine((data) => Boolean(data.customerId || data.walkin_customer), {
    message: 'Either customerId or walkin_customer is required',
  });

const collectInstallmentSchema = z.object({
  customerId: z.string().min(1).optional(),
  paymentMode: z.enum(['CASH', 'UPI', 'BANK_TRANSFER', 'CREDIT_ADJUSTMENT']),
  amountPaise: z.number().int().positive(),
  referenceNo: z.string().max(120).nullable().optional(),
  notes: z.string().max(500).nullable().optional(),
});

const processReturnSchema = z.object({
  invoiceItemId: z.string().min(1),
  returnQty: z.number().positive(),
  refundMode: z.enum(['CASH', 'UPI', 'STORE_CREDIT']).nullable().optional(),
  reason: z.string().trim().min(2).max(500),
});

invoiceRouter.post(
  '/',
  requireRole('SUPER_ADMIN', 'LOCATION_ADMIN', 'STAFF', 'GODOWN_STAFF'),
  (req, res, next) => {
    try {
      const payload = createInvoiceSchema.parse(req.body);
      const scopedBranch = enforceBranchScope(req, res, payload.branchId);
      if (req.user?.role === 'STAFF' && !scopedBranch) return;
      if (req.user?.role === 'GODOWN_STAFF' || req.user?.role === 'STAFF') {
        const scopedGodown = enforceLocationScope(req, res, payload.godownId);
        if (!scopedGodown) return;
      }
      const invoice = createInvoice(payload, req.user!);
      res.status(201).json({ invoice });
    } catch (err) {
      next(err);
    }
  }
);

invoiceRouter.post(
  '/:id/settlement-request',
  requireRole('CUSTOMER'),
  (req, res, next) => {
    try {
      const invoiceId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const parsed = z
        .object({
          method: z.enum(['UPI', 'CASH_PICKUP']),
          referenceNote: z.string().trim().max(300).optional().nullable(),
        })
        .parse(req.body);

      const invoice = getInvoiceById(invoiceId, req.user!);
      const db = getDb();
      const admins = db
        .prepare(
          `SELECT id FROM users WHERE is_active = 1 AND (role = 'SUPER_ADMIN' OR (role = 'LOCATION_ADMIN' AND location_id = ?))`
        )
        .all(invoice.godown_id) as { id: string }[];

      const desc =
        parsed.method === 'CASH_PICKUP'
          ? `${req.user!.name} requested Cash Pickup for ${invoice.invoice_number} (Due ₹${(
              invoice.due_amount_paise / 100
            ).toFixed(2)})${parsed.referenceNote ? ` · Note: ${parsed.referenceNote}` : ''}`
          : `${req.user!.name} submitted UPI payment reference for ${invoice.invoice_number} (Due ₹${(
              invoice.due_amount_paise / 100
            ).toFixed(2)})${parsed.referenceNote ? ` · UTR/Ref: ${parsed.referenceNote}` : ''}`;

      for (const admin of admins) {
        createNotification({
          userId: admin.id,
          locationId: invoice.godown_id,
          title: 'Due Settlement Verification Requested',
          message: desc,
        });
      }

      recordAudit({
        actorId: req.user!.id,
        actorRole: req.user!.role,
        locationId: invoice.godown_id,
        action: 'INVOICE_SETTLEMENT_REQUESTED',
        entityType: 'INVOICE',
        entityId: invoice.id,
        details: desc,
      });

      res.status(201).json({ ok: true, message: 'Settlement request sent for staff verification' });
    } catch (err) {
      next(err);
    }
  }
);

invoiceRouter.get('/', (req, res, next) => {
  try {
    const branchId = typeof req.query.branchId === 'string' ? req.query.branchId : undefined;
    const godownId = typeof req.query.godownId === 'string' ? req.query.godownId : undefined;
    const customerId = typeof req.query.customerId === 'string' ? req.query.customerId : undefined;
    const invoices = listInvoices({ branchId, godownId, customerId }, req.user!);
    res.json({ invoices });
  } catch (err) {
    next(err);
  }
});

invoiceRouter.get(
  '/pos-context',
  requireRole('SUPER_ADMIN', 'LOCATION_ADMIN', 'STAFF', 'GODOWN_STAFF'),
  (req, res, next) => {
    try {
      const context = getPosContext(req.user!);
      res.json(context);
    } catch (err) {
      next(err);
    }
  }
);

invoiceRouter.get(
  '/due-summary',
  requireRole('SUPER_ADMIN', 'LOCATION_ADMIN', 'STAFF', 'GODOWN_STAFF'),
  (req, res, next) => {
    try {
      const customers = getCustomerDueSummary(req.user!);
      res.json({ customers });
    } catch (err) {
      next(err);
    }
  }
);

invoiceRouter.patch(
  '/customers/:id/billing',
  requireRole('SUPER_ADMIN', 'LOCATION_ADMIN'),
  (req, res, next) => {
    try {
      const customerId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const parsed = z
        .object({
          customerType: z.enum(['DAILY', 'MONTHLY']).optional(),
          creditLimitPaise: z.number().int().min(0).optional(),
        })
        .parse(req.body);
      res.json({
        customer: updateCustomerBillingCycle(customerId, parsed, req.user!.id, req.user!.role),
      });
    } catch (err) {
      next(err);
    }
  }
);

invoiceRouter.get('/:id', (req, res, next) => {
  try {
    const invoiceId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const invoice = getInvoiceById(invoiceId, req.user!);
    res.json({ invoice });
  } catch (err) {
    next(err);
  }
});

// Explicitly enforce immutability for locked invoices against STAFF edits/deletes
const handleLockedMutation = [
  enforceInvoiceImmutability,
  requireRole('SUPER_ADMIN', 'LOCATION_ADMIN'),
  (_req: any, res: any) => {
    res.status(403).json({ error: 'Finalized invoices are locked; use returns or due collection endpoints' });
  },
];

invoiceRouter.put('/:id', ...handleLockedMutation);
invoiceRouter.patch('/:id', ...handleLockedMutation);
invoiceRouter.delete('/:id', ...handleLockedMutation);

invoiceRouter.patch(
  '/:id/dispatch',
  requireRole('SUPER_ADMIN', 'LOCATION_ADMIN', 'STAFF', 'GODOWN_STAFF'),
  (req, res, next) => {
    try {
      const invoiceId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const parsed = z
        .object({
          ewayBillNo: z.string().trim().max(40).nullable().optional(),
          transportMode: z.string().trim().max(40).nullable().optional(),
          supplyType: z.string().trim().max(40).nullable().optional(),
          transactionType: z.string().trim().max(40).nullable().optional(),
          approxDistanceKm: z.number().int().nonnegative().nullable().optional(),
          ewayGeneratedAt: z.string().trim().max(60).nullable().optional(),
          ewayValidUpto: z.string().trim().max(60).nullable().optional(),
          transporterId: z.string().trim().max(60).nullable().optional(),
          transporterName: z.string().trim().max(120).nullable().optional(),
          transportDocNo: z.string().trim().max(60).nullable().optional(),
          transportDocDate: z.string().trim().max(40).nullable().optional(),
          vehicleNo: z.string().trim().max(40).nullable().optional(),
          cewbNo: z.string().trim().max(40).nullable().optional(),
        })
        .parse(req.body);
      const invoice = updateInvoiceDispatch(invoiceId, parsed, req.user!);
      res.json({ invoice });
    } catch (err) {
      next(err);
    }
  }
);

invoiceRouter.post(
  '/:id/payments',
  requireRole('SUPER_ADMIN', 'LOCATION_ADMIN', 'STAFF', 'GODOWN_STAFF'),
  (req, res, next) => {
    try {
      const parsed = collectInstallmentSchema.parse(req.body);
      const invoiceId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const invoice = collectDueInstallment(
        {
          invoiceId,
          customerId: parsed.customerId ?? '',
          paymentMode: parsed.paymentMode,
          amountPaise: parsed.amountPaise,
          referenceNo: parsed.referenceNo,
          notes: parsed.notes,
        },
        req.user!
      );
      res.status(201).json({ invoice });
    } catch (err) {
      next(err);
    }
  }
);

invoiceRouter.post(
  '/:id/settlement-request',
  requireRole('CUSTOMER'),
  (req, res, next) => {
    try {
      const invoiceId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const parsed = z
        .object({
          method: z.enum(['UPI', 'CASH_PICKUP']),
          referenceNote: z.string().trim().max(300).optional().nullable(),
        })
        .parse(req.body);

      const invoice = getInvoiceById(invoiceId, req.user!);
      const db = getDb();
      const admins = db
        .prepare(
          `SELECT id FROM users WHERE is_active = 1 AND (role = 'SUPER_ADMIN' OR (role = 'LOCATION_ADMIN' AND location_id = ?))`
        )
        .all(invoice.godown_id) as { id: string }[];

      const desc =
        parsed.method === 'CASH_PICKUP'
          ? `${req.user!.name} requested Cash Pickup for ${invoice.invoice_number} (Due ₹${(
              invoice.due_amount_paise / 100
            ).toFixed(2)})${parsed.referenceNote ? ` · Note: ${parsed.referenceNote}` : ''}`
          : `${req.user!.name} submitted UPI payment reference for ${invoice.invoice_number} (Due ₹${(
              invoice.due_amount_paise / 100
            ).toFixed(2)})${parsed.referenceNote ? ` · UTR/Ref: ${parsed.referenceNote}` : ''}`;

      for (const admin of admins) {
        createNotification({
          userId: admin.id,
          locationId: invoice.godown_id,
          title: 'Due Settlement Verification Requested',
          message: desc,
        });
      }

      recordAudit({
        actorId: req.user!.id,
        actorRole: req.user!.role,
        locationId: invoice.godown_id,
        action: 'INVOICE_SETTLEMENT_REQUESTED',
        entityType: 'INVOICE',
        entityId: invoice.id,
        details: desc,
      });

      res.status(201).json({ ok: true, message: 'Settlement request sent for staff verification' });
    } catch (err) {
      next(err);
    }
  }
);

invoiceRouter.post(
  '/:id/returns',
  requireRole('SUPER_ADMIN', 'LOCATION_ADMIN', 'STAFF', 'GODOWN_STAFF'),
  (req, res, next) => {
    try {
      const parsed = processReturnSchema.parse(req.body);
      const invoiceId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const invoice = processItemReturn(
        {
          invoiceId,
          invoiceItemId: parsed.invoiceItemId,
          returnQty: parsed.returnQty,
          refundMode: parsed.refundMode ?? null,
          reason: parsed.reason,
        },
        req.user!
      );
      res.status(201).json({ invoice });
    } catch (err) {
      next(err);
    }
  }
);

invoiceRouter.post(
  '/:id/settlement-request',
  requireRole('CUSTOMER'),
  (req, res, next) => {
    try {
      const invoiceId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
      const parsed = z
        .object({
          method: z.enum(['UPI', 'CASH_PICKUP']),
          referenceNote: z.string().trim().max(300).optional().nullable(),
        })
        .parse(req.body);

      const invoice = getInvoiceById(invoiceId, req.user!);
      const db = getDb();
      const admins = db
        .prepare(
          `SELECT id FROM users WHERE is_active = 1 AND (role = 'SUPER_ADMIN' OR (role = 'LOCATION_ADMIN' AND location_id = ?))`
        )
        .all(invoice.godown_id) as { id: string }[];

      const desc =
        parsed.method === 'CASH_PICKUP'
          ? `${req.user!.name} requested Cash Pickup for ${invoice.invoice_number} (Due ₹${(
              invoice.due_amount_paise / 100
            ).toFixed(2)})${parsed.referenceNote ? ` · Note: ${parsed.referenceNote}` : ''}`
          : `${req.user!.name} submitted UPI payment reference for ${invoice.invoice_number} (Due ₹${(
              invoice.due_amount_paise / 100
            ).toFixed(2)})${parsed.referenceNote ? ` · UTR/Ref: ${parsed.referenceNote}` : ''}`;

      for (const admin of admins) {
        createNotification({
          userId: admin.id,
          locationId: invoice.godown_id,
          title: 'Due Settlement Verification Requested',
          message: desc,
        });
      }

      recordAudit({
        actorId: req.user!.id,
        actorRole: req.user!.role,
        locationId: invoice.godown_id,
        action: 'INVOICE_SETTLEMENT_REQUESTED',
        entityType: 'INVOICE',
        entityId: invoice.id,
        details: desc,
      });

      res.status(201).json({ ok: true, message: 'Settlement request sent for staff verification' });
    } catch (err) {
      next(err);
    }
  }
);
