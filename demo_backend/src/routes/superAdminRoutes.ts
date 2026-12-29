import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../middleware/auth';
import { getDb } from '../database/db';
import {
  createSuperAdminStaff,
  listSuperAdminStaff,
  resetSuperAdminStaffPassword,
  setSuperAdminStaffStatus,
  updateSuperAdminStaff,
} from '../services/staffService';
import {
  assignLocationToBranch,
  assignUserBranch,
  createBranch,
  createItemRate,
  listBranches,
  listItemRates,
  updateBranch,
  updateCustomerBillingCycle,
  updateItemRate,
} from '../services/posMasterService';
import {
  createLocationAdmin,
  deleteOrArchiveCustomerAccount,
  listAdmins,
  listCustomers,
  listLocations,
  resetAdminPassword,
  resetCustomerPassword,
  setLocationActive,
  updateLocationAdmin,
} from '../services/adminManagementService';
import {
  assignProductToLocation,
  createGodownScopedProduct,
  listAllGlobalProducts,
  listCategories,
  listGlobalProductsWithHubs,
  listGodownProducts,
  listRateHistory,
  updateGodownProductConfig,
} from '../services/catalogService';
import {
  addServiceablePincode,
  listDeliveryRules,
  listServiceablePincodes,
  removeServiceablePincode,
  updateDeliveryRule,
} from '../services/addressAndDeliveryService';
import { getOperationalInvoice, listBookings, overrideBookingDecision } from '../services/bookingService';
import { adjustGodownStock, listStockLedger, transferGodownStock } from '../services/inventoryService';
import { addComplaintMessage, getComplaintThread, listComplaints, updateComplaintStatus } from '../services/complaintService';
import { getDashboardMetrics, listAuditLogs } from '../services/reportService';
import {
  addComplaintMessageSchema,
  addPincodeSchema,
  adjustStockSchema,
  assignProductToHubSchema,
  createAdminSchema,
  createGodownScopedProductSchema,
  deleteCustomerSchema,
  overrideBookingSchema,
  resetAdminPasswordSchema,
  resetCustomerPasswordSchema,
  transferStockSchema,
  updateAdminSchema,
  updateComplaintSchema,
  updateDeliveryRuleSchema,
  updateGodownProductSchema,
} from '../validation/schemas';
import { AppError } from '../services/authService';

export const superAdminRouter = Router();

superAdminRouter.use(authenticate, requireRole('SUPER_ADMIN'));

superAdminRouter.get('/dashboard', (req, res) => {
  const locationId = typeof req.query.locationId === 'string' && req.query.locationId ? req.query.locationId : null;
  res.json({
    metrics: getDashboardMetrics(locationId),
    recentBookings: listBookings({ locationId }).slice(0, 10),
    recentLogs: listAuditLogs({ locationId, limit: 15 }),
  });
});

superAdminRouter.get('/locations', (_req, res) => {
  const locations = listLocations(false);
  const admins = listAdmins();
  const pincodes = listServiceablePincodes();
  const enriched = locations.map((loc) => ({
    ...loc,
    assignedAdmins: admins.filter((a) => a.locationId === loc.id && a.isActive),
    pincodes: pincodes.filter((p) => p.locationId === loc.id),
    metrics: getDashboardMetrics(loc.id),
  }));
  res.json({ locations: enriched });
});

superAdminRouter.patch('/locations/:id/status', (req, res, next) => {
  try {
    res.json({ location: setLocationActive(req.params.id, Boolean(req.body.isActive), req.user!.id) });
  } catch (err) {
    next(err);
  }
});

// Phase 4: Branches, Godown-to-Branch, Staff-to-Branch, Item Rates & Customer Billing Cycle
const branchSchema = z.object({
  code: z.string().trim().min(2).max(30),
  name: z.string().trim().min(2).max(120),
  address: z.string().trim().min(2).max(300),
  city: z.string().trim().min(2).max(80),
  pincode: z.string().trim().min(4).max(12),
  gstin: z.string().trim().max(30).nullable().optional(),
  isActive: z.boolean().optional(),
});

const itemRateCreateSchema = z.object({
  productId: z.string().min(1),
  unitType: z.enum(['BOX', 'BAG', 'KG', 'G', 'LITER', 'ML', 'PIECE']),
  isLoose: z.boolean(),
  baseUnit: z.enum(['box', 'kg', 'liter']),
  conversionFactor: z.number().positive(),
  sellingPricePaise: z.number().int().min(0),
  hsnCode: z.string().max(30).nullable().optional(),
  gstRatePercent: z.number().min(0).max(100).optional(),
  isActive: z.boolean().optional(),
});

const itemRateUpdateSchema = itemRateCreateSchema.omit({ productId: true }).partial();

superAdminRouter.get('/branches', (_req, res) => {
  res.json({ branches: listBranches() });
});

superAdminRouter.post('/branches', (req, res, next) => {
  try {
    const parsed = branchSchema.parse(req.body);
    res.status(201).json({ branch: createBranch(parsed, req.user!.id) });
  } catch (err) {
    next(err);
  }
});

superAdminRouter.patch('/branches/:id', (req, res, next) => {
  try {
    const parsed = branchSchema.partial().parse(req.body);
    res.json({ branch: updateBranch(req.params.id, parsed, req.user!.id) });
  } catch (err) {
    next(err);
  }
});

superAdminRouter.patch('/locations/:id/branch', (req, res, next) => {
  try {
    const branchId = typeof req.body.branchId === 'string' && req.body.branchId ? req.body.branchId : null;
    res.json({ location: assignLocationToBranch(req.params.id, branchId, req.user!.id) });
  } catch (err) {
    next(err);
  }
});

superAdminRouter.patch('/admins/:id/branch', (req, res, next) => {
  try {
    const branchId = typeof req.body.branchId === 'string' && req.body.branchId ? req.body.branchId : null;
    res.json({ user: assignUserBranch(req.params.id, branchId, req.user!.id) });
  } catch (err) {
    next(err);
  }
});

superAdminRouter.get('/item-rates', (req, res) => {
  const productId = typeof req.query.productId === 'string' && req.query.productId ? req.query.productId : undefined;
  res.json({ itemRates: listItemRates(productId) });
});

superAdminRouter.post('/item-rates', (req, res, next) => {
  try {
    const parsed = itemRateCreateSchema.parse(req.body);
    res.status(201).json({ itemRate: createItemRate(parsed, req.user!.id) });
  } catch (err) {
    next(err);
  }
});

superAdminRouter.patch('/item-rates/:id', (req, res, next) => {
  try {
    const parsed = itemRateUpdateSchema.parse(req.body);
    res.json({ itemRate: updateItemRate(req.params.id, parsed, req.user!.id) });
  } catch (err) {
    next(err);
  }
});

superAdminRouter.patch('/customers/:id/billing', (req, res, next) => {
  try {
    const parsed = z
      .object({
        customerType: z.enum(['DAILY', 'MONTHLY']).optional(),
        creditLimitPaise: z.number().int().min(0).optional(),
      })
      .parse(req.body);
    res.json({
      customer: updateCustomerBillingCycle(req.params.id, parsed, req.user!.id, req.user!.role),
    });
  } catch (err) {
    next(err);
  }
});

superAdminRouter.get('/pincodes', (req, res) => {
  const locationId = typeof req.query.locationId === 'string' ? req.query.locationId : undefined;
  res.json({ pincodes: listServiceablePincodes(locationId) });
});

superAdminRouter.post('/pincodes', (req, res, next) => {
  try {
    const parsed = addPincodeSchema.parse(req.body);
    res.status(201).json({ pincode: addServiceablePincode(parsed, req.user!.id) });
  } catch (err) {
    next(err);
  }
});

superAdminRouter.delete('/pincodes/:id', (req, res, next) => {
  try {
    removeServiceablePincode(req.params.id, req.user!.id);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

superAdminRouter.get('/delivery-rules', (_req, res) => {
  res.json({ rules: listDeliveryRules() });
});

superAdminRouter.put('/delivery-rules/:locationId', (req, res, next) => {
  try {
    const parsed = updateDeliveryRuleSchema.parse(req.body);
    res.json({ rule: updateDeliveryRule(req.params.locationId, parsed, req.user!.id) });
  } catch (err) {
    next(err);
  }
});

superAdminRouter.get('/admins', (_req, res) => {
  res.json({ admins: listAdmins() });
});

superAdminRouter.post('/admins', (req, res, next) => {
  try {
    const parsed = createAdminSchema.parse(req.body);
    res.status(201).json({ admin: createLocationAdmin(parsed, req.user!.id) });
  } catch (err) {
    next(err);
  }
});

superAdminRouter.patch('/admins/:id', (req, res, next) => {
  try {
    const parsed = updateAdminSchema.parse(req.body);
    res.json({ admin: updateLocationAdmin(req.params.id, parsed, req.user!.id) });
  } catch (err) {
    next(err);
  }
});

superAdminRouter.post('/admins/:id/reset-password', (req, res, next) => {
  try {
    const parsed = resetAdminPasswordSchema.parse(req.body);
    resetAdminPassword(req.params.id, parsed.newPassword, req.user!.id);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

superAdminRouter.get('/staff', (req, res, next) => {
  try {
    const locationId = typeof req.query.locationId === 'string' && req.query.locationId ? req.query.locationId : undefined;
    const status =
      req.query.status === 'active' || req.query.status === 'inactive' ? req.query.status : 'all';
    const q = typeof req.query.q === 'string' ? req.query.q : undefined;
    res.json(listSuperAdminStaff({ locationId, status, q }));
  } catch (err) {
    next(err);
  }
});

superAdminRouter.post('/staff', (req, res, next) => {
  try {
    const parsed = z
      .object({
        name: z.string().trim().min(2, 'Name is required'),
        phone: z.string().trim().min(10, '10-digit phone is required'),
        email: z.string().trim().optional().or(z.literal('')),
        locationId: z.string().trim().min(1, 'Hub assignment is required'),
        passwordMode: z.enum(['generate', 'manual']).default('generate'),
        password: z.string().optional(),
        mustChangePassword: z.boolean().default(true),
      })
      .parse(req.body);
    const out = createSuperAdminStaff({
      ...parsed,
      email: parsed.email || undefined,
      actorId: req.user!.id,
      actorRole: req.user!.role,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.status(201).json(out);
  } catch (err) {
    next(err);
  }
});

superAdminRouter.patch('/staff/:id', (req, res, next) => {
  try {
    const parsed = z
      .object({
        name: z.string().trim().min(2).optional(),
        phone: z.string().trim().min(10).optional(),
        email: z.string().trim().nullable().optional(),
        locationId: z.string().trim().min(1).optional(),
        auditReason: z.string().trim().optional(),
      })
      .parse(req.body);
    res.json(
      updateSuperAdminStaff({
        staffId: req.params.id,
        ...parsed,
        actorId: req.user!.id,
        actorRole: req.user!.role,
      })
    );
  } catch (err) {
    next(err);
  }
});

superAdminRouter.post('/staff/:id/reset-password', (req, res, next) => {
  try {
    const out = resetSuperAdminStaffPassword({
      staffId: req.params.id,
      actorId: req.user!.id,
      actorRole: req.user!.role,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.json(out);
  } catch (err) {
    next(err);
  }
});

superAdminRouter.post('/staff/:id/status', (req, res, next) => {
  try {
    const parsed = z
      .object({
        isActive: z.boolean(),
        auditReason: z.string().trim().optional(),
      })
      .parse(req.body);
    res.json(
      setSuperAdminStaffStatus({
        staffId: req.params.id,
        isActive: parsed.isActive,
        auditReason: parsed.auditReason,
        actorId: req.user!.id,
        actorRole: req.user!.role,
      })
    );
  } catch (err) {
    next(err);
  }
});

superAdminRouter.get('/customers', (req, res) => {
  const search = typeof req.query.search === 'string' ? req.query.search : undefined;
  const locationId = typeof req.query.locationId === 'string' && req.query.locationId ? req.query.locationId : null;
  res.json({ customers: listCustomers({ search, locationId }) });
});

superAdminRouter.get('/customers/:customerId/bookings', (req, res) => {
  const appBookings = listBookings({ customerId: req.params.customerId });
  const db = getDb();
  const invRows = db
    .prepare(`
      SELECT i.*, l.name AS godown_name
      FROM invoices i
      LEFT JOIN locations l ON l.id = i.godown_id
      WHERE i.customer_id = ?
      ORDER BY i.created_at DESC
    `)
    .all(req.params.customerId) as any[];
  const mappedInvoices = invRows.map((inv) => ({
    id: inv.id,
    bookingNumber: inv.invoice_number,
    orderType: inv.order_type || 'WALK_IN',
    locationId: inv.godown_id,
    locationName: inv.godown_name || 'Hub',
    grandTotalPaise: inv.total_amount_paise ?? 0,
    paidAmountPaise: inv.paid_amount_paise ?? 0,
    dueAmountPaise: inv.due_amount_paise ?? 0,
    status: (inv.due_amount_paise ?? 0) === 0 ? 'DELIVERED' : 'ACCEPTED',
    paymentStatus: (inv.due_amount_paise ?? 0) === 0 ? 'PAID' : (inv.paid_amount_paise ?? 0) > 0 ? 'PARTIAL' : 'UNPAID',
    createdAt: inv.created_at,
    source: 'INVOICE',
  }));
  const combined = [...appBookings.map((b: any) => ({ ...b, source: 'BOOKING' })), ...mappedInvoices].sort(
    (a, b) => String(b.createdAt || '').localeCompare(String(a.createdAt || ''))
  );
  res.json({ bookings: combined });
});

superAdminRouter.post('/customers/:customerId/reset-password', (req, res, next) => {
  try {
    const parsed = resetCustomerPasswordSchema.parse(req.body);
    resetCustomerPassword(req.params.customerId, parsed.newPassword, parsed.reason, req.user!.id);
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

superAdminRouter.delete('/customers/:customerId', (req, res, next) => {
  try {
    const parsed = deleteCustomerSchema.parse(req.body);
    const result = deleteOrArchiveCustomerAccount(req.params.customerId, parsed.reason, req.user!.id);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

superAdminRouter.get('/invoices/:bookingId', (req, res, next) => {
  try {
    const invoice = getOperationalInvoice(req.params.bookingId, {
      id: req.user!.id,
      role: req.user!.role,
      locationId: null,
    });
    res.json({ invoice });
  } catch (err) {
    next(err);
  }
});

superAdminRouter.get('/bookings', (req, res) => {
  res.json({
    bookings: listBookings({
      locationId: typeof req.query.locationId === 'string' ? req.query.locationId : undefined,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
    }),
  });
});

superAdminRouter.post('/bookings/:id/override', (req, res, next) => {
  try {
    const parsed = overrideBookingSchema.parse(req.body);
    const booking = overrideBookingDecision({
      bookingId: req.params.id,
      newStatus: parsed.newStatus,
      reason: parsed.reason,
      actorId: req.user!.id,
    });
    res.json({ booking });
  } catch (err) {
    next(err);
  }
});

superAdminRouter.get('/catalog/global', (_req, res) => {
  res.json({ products: listAllGlobalProducts(), categories: listCategories() });
});

superAdminRouter.get('/catalog/products-overview', (_req, res) => {
  res.json({ products: listGlobalProductsWithHubs(), categories: listCategories() });
});

superAdminRouter.post('/catalog/products', (req, res, next) => {
  try {
    const parsed = createGodownScopedProductSchema.parse(req.body);
    const result = createGodownScopedProduct(parsed, {
      id: req.user!.id,
      role: 'SUPER_ADMIN',
      locationId: null,
    });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

superAdminRouter.post('/catalog/products/:productId/assign-hub', (req, res, next) => {
  try {
    const parsed = assignProductToHubSchema.parse(req.body);
    const item = assignProductToLocation(req.params.productId, parsed, req.user!.id);
    res.status(201).json({ item });
  } catch (err) {
    next(err);
  }
});

superAdminRouter.get('/catalog/godown-products', (req, res) => {
  const locationId = typeof req.query.locationId === 'string' && req.query.locationId ? req.query.locationId : undefined;
  const search = typeof req.query.search === 'string' ? req.query.search : undefined;
  const lowStockOnly = req.query.lowStockOnly === 'true';
  res.json({
    items: listGodownProducts({ locationId, search, lowStockOnly, enabledOnly: false }),
    categories: listCategories(),
  });
});

superAdminRouter.patch('/catalog/godown-products/:id', (req, res, next) => {
  try {
    const parsed = updateGodownProductSchema.parse(req.body);
    res.json({ item: updateGodownProductConfig(req.params.id, parsed, req.user!.id) });
  } catch (err) {
    next(err);
  }
});

superAdminRouter.get('/catalog/rate-history', (req, res) => {
  const locationId = typeof req.query.locationId === 'string' ? req.query.locationId : undefined;
  res.json({ history: listRateHistory(locationId) });
});

superAdminRouter.post('/inventory/adjust', (req, res, next) => {
  try {
    const parsed = adjustStockSchema.parse(req.body);
    if (!parsed.locationId) throw new AppError(400, 'locationId is required');
    res.json({
      inventory: adjustGodownStock({
        locationId: parsed.locationId,
        godownProductId: parsed.godownProductId,
        deltaQty: parsed.deltaQty,
        reason: parsed.reason,
        actorId: req.user!.id,
        actorRole: 'SUPER_ADMIN',
      }),
    });
  } catch (err) {
    next(err);
  }
});

superAdminRouter.post('/inventory/transfer', (req, res, next) => {
  try {
    const parsed = transferStockSchema.parse(req.body);
    transferGodownStock({ ...parsed, actorId: req.user!.id });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

superAdminRouter.get('/inventory/ledger', (req, res) => {
  const locationId = typeof req.query.locationId === 'string' ? req.query.locationId : undefined;
  res.json({ ledger: listStockLedger({ locationId }) });
});

superAdminRouter.get('/complaints', (req, res) => {
  const locationId = typeof req.query.locationId === 'string' ? req.query.locationId : undefined;
  const status = typeof req.query.status === 'string' ? req.query.status : undefined;
  const search = typeof req.query.search === 'string' ? req.query.search : undefined;
  const escalatedOnly = req.query.escalatedOnly === 'true';
  res.json({ complaints: listComplaints({ locationId, status, search, escalatedOnly }) });
});

superAdminRouter.get('/complaints/:id', (req, res, next) => {
  try {
    const complaint = getComplaintThread(req.params.id, {
      id: req.user!.id,
      role: 'SUPER_ADMIN',
      locationId: null,
    });
    res.json({ complaint });
  } catch (err) {
    next(err);
  }
});

superAdminRouter.post('/complaints/:id/messages', (req, res, next) => {
  try {
    const parsed = addComplaintMessageSchema.parse(req.body);
    const complaint = addComplaintMessage({
      complaintId: req.params.id,
      senderId: req.user!.id,
      senderRole: 'SUPER_ADMIN',
      senderLocationId: null,
      message: parsed.message,
    });
    res.status(201).json({ complaint });
  } catch (err) {
    next(err);
  }
});

superAdminRouter.patch('/complaints/:id', (req, res, next) => {
  try {
    const parsed = updateComplaintSchema.parse(req.body);
    res.json({
      complaint: updateComplaintStatus({
        complaintId: req.params.id,
        status: parsed.status,
        resolutionNotes: parsed.resolutionNotes,
        actorId: req.user!.id,
        actorRole: 'SUPER_ADMIN',
        actorLocationId: null,
      }),
    });
  } catch (err) {
    next(err);
  }
});

superAdminRouter.get('/audit-logs', (req, res) => {
  res.json({
    logs: listAuditLogs({
      locationId: typeof req.query.locationId === 'string' ? req.query.locationId : undefined,
      action: typeof req.query.action === 'string' ? req.query.action : undefined,
    }),
  });
});
