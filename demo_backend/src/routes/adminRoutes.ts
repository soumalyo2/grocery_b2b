import { Router } from 'express';
import { authenticate, enforceLocationScope, requireRole } from '../middleware/auth';
import { getDashboardMetrics, listAuditLogs } from '../services/reportService';
import {
  acceptBooking,
  decideCancellationRequest,
  getBookingById,
  getOperationalInvoice,
  listBookings,
  rejectBooking,
  updateDeliveryProgress,
} from '../services/bookingService';
import { adjustGodownStock, listStockLedger } from '../services/inventoryService';
import { createGodownScopedProduct, listCategories, listGodownProducts } from '../services/catalogService';
import { listCustomers, listDeliveryOpsResources, listLocations } from '../services/adminManagementService';
import { addComplaintMessage, getComplaintThread, listComplaints, updateComplaintStatus } from '../services/complaintService';
import { listNotifications, markNotificationRead } from '../services/notificationService';
import {
  addComplaintMessageSchema,
  adjustStockSchema,
  cancelDecisionSchema,
  createGodownScopedProductSchema,
  deliveryUpdateSchema,
  rejectBookingSchema,
  updateComplaintSchema,
} from '../validation/schemas';
import { AppError } from '../services/authService';

export const adminRouter = Router();

adminRouter.use(authenticate, requireRole('LOCATION_ADMIN', 'SUPER_ADMIN'));

function resolveAdminLocation(req: any, res: any): string | null {
  const requested =
    (typeof req.query.locationId === 'string' && req.query.locationId) ||
    (typeof req.body?.locationId === 'string' && req.body.locationId) ||
    undefined;

  const scoped = enforceLocationScope(req, res, requested);
  if (!scoped && req.user?.role === 'SUPER_ADMIN' && !requested) {
    return 'loc_kolkata';
  }
  return scoped;
}

adminRouter.get('/dashboard', (req, res) => {
  const locationId = resolveAdminLocation(req, res);
  if (!locationId) return;
  const metrics = getDashboardMetrics(locationId);
  const recentBookings = listBookings({ locationId }).slice(0, 10);
  const lowStockItems = listGodownProducts({ locationId, lowStockOnly: true });
  const location = listLocations().find((l) => l.id === locationId) || null;
  res.json({ location, metrics, recentBookings, lowStockItems });
});

adminRouter.get('/bookings', (req, res) => {
  const locationId = resolveAdminLocation(req, res);
  if (!locationId) return;
  const bookings = listBookings({
    locationId,
    status: typeof req.query.status === 'string' ? req.query.status : undefined,
    search: typeof req.query.search === 'string' ? req.query.search : undefined,
    dateFrom: typeof req.query.dateFrom === 'string' ? req.query.dateFrom : undefined,
    dateTo: typeof req.query.dateTo === 'string' ? req.query.dateTo : undefined,
  });
  res.json({ bookings });
});

adminRouter.get('/bookings/:id', (req, res, next) => {
  try {
    const locationId = resolveAdminLocation(req, res);
    if (!locationId) return;
    const booking = getBookingById(req.params.id);
    if (req.user!.role === 'LOCATION_ADMIN' && booking.locationId !== locationId) {
      throw new AppError(403, 'Access denied: booking belongs to another godown');
    }
    res.json({ booking });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/invoices/:bookingId', (req, res, next) => {
  try {
    const invoice = getOperationalInvoice(req.params.bookingId, {
      id: req.user!.id,
      role: req.user!.role,
      locationId: req.user!.locationId,
    });
    res.json({ invoice });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/bookings/:id/accept', (req, res, next) => {
  try {
    const booking = acceptBooking({
      bookingId: req.params.id,
      actorId: req.user!.id,
      actorRole: req.user!.role,
      actorLocationId: req.user!.locationId,
    });
    res.json({ booking });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/bookings/:id/reject', (req, res, next) => {
  try {
    const parsed = rejectBookingSchema.parse(req.body);
    const booking = rejectBooking({
      bookingId: req.params.id,
      reason: parsed.reason,
      actorId: req.user!.id,
      actorRole: req.user!.role,
      actorLocationId: req.user!.locationId,
    });
    res.json({ booking });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/bookings/:id/cancellation-decision', (req, res, next) => {
  try {
    const parsed = cancelDecisionSchema.parse(req.body);
    const booking = decideCancellationRequest({
      bookingId: req.params.id,
      approve: parsed.approve,
      note: parsed.note,
      actorId: req.user!.id,
      actorRole: req.user!.role,
      actorLocationId: req.user!.locationId,
    });
    res.json({ booking });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/bookings/:id/delivery', (req, res, next) => {
  try {
    const parsed = deliveryUpdateSchema.parse(req.body);
    const booking = updateDeliveryProgress({
      bookingId: req.params.id,
      ...parsed,
      actorId: req.user!.id,
      actorRole: req.user!.role,
      actorLocationId: req.user!.locationId,
    });
    res.json({ booking });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/delivery-resources', (req, res) => {
  const locationId = resolveAdminLocation(req, res);
  if (!locationId) return;
  res.json(listDeliveryOpsResources(locationId));
});

adminRouter.get('/inventory', (req, res) => {
  const locationId = resolveAdminLocation(req, res);
  if (!locationId) return;
  const items = listGodownProducts({
    locationId,
    categoryId: typeof req.query.categoryId === 'string' ? req.query.categoryId : undefined,
    search: typeof req.query.search === 'string' ? req.query.search : undefined,
    lowStockOnly: req.query.lowStockOnly === 'true',
    enabledOnly: false,
  });
  res.json({ items, categories: listCategories() });
});

adminRouter.post('/inventory/adjust', (req, res, next) => {
  try {
    const parsed = adjustStockSchema.parse(req.body);
    const locationId = enforceLocationScope(req, res, parsed.locationId);
    if (!locationId) return;
    const updated = adjustGodownStock({
      locationId,
      godownProductId: parsed.godownProductId,
      deltaQty: parsed.deltaQty,
      reason: parsed.reason,
      actorId: req.user!.id,
      actorRole: req.user!.role,
    });
    res.json({ inventory: updated });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/inventory/ledger', (req, res) => {
  const locationId = resolveAdminLocation(req, res);
  if (!locationId) return;
  res.json({ ledger: listStockLedger({ locationId }) });
});

adminRouter.get('/categories', (_req, res) => {
  res.json({ categories: listCategories() });
});

adminRouter.post('/products', (req, res, next) => {
  try {
    const parsed = createGodownScopedProductSchema.parse(req.body);
    const result = createGodownScopedProduct(parsed, {
      id: req.user!.id,
      role: req.user!.role as 'LOCATION_ADMIN' | 'SUPER_ADMIN',
      locationId: req.user!.locationId,
    });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/customers', (req, res) => {
  const locationId = resolveAdminLocation(req, res);
  if (!locationId) return;
  const customers = listCustomers({
    locationId,
    search: typeof req.query.search === 'string' ? req.query.search : undefined,
  });
  res.json({ customers });
});

adminRouter.get('/customers/:customerId/bookings', (req, res) => {
  const locationId = resolveAdminLocation(req, res);
  if (!locationId) return;
  res.json({ bookings: listBookings({ locationId, customerId: req.params.customerId }) });
});

adminRouter.get('/complaints', (req, res) => {
  const locationId = resolveAdminLocation(req, res);
  if (!locationId) return;
  res.json({
    complaints: listComplaints({
      locationId,
      status: typeof req.query.status === 'string' ? req.query.status : undefined,
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
    }),
  });
});

adminRouter.get('/complaints/:id', (req, res, next) => {
  try {
    const complaint = getComplaintThread(req.params.id, {
      id: req.user!.id,
      role: req.user!.role,
      locationId: req.user!.locationId,
    });
    res.json({ complaint });
  } catch (err) {
    next(err);
  }
});

adminRouter.post('/complaints/:id/messages', (req, res, next) => {
  try {
    const parsed = addComplaintMessageSchema.parse(req.body);
    const complaint = addComplaintMessage({
      complaintId: req.params.id,
      senderId: req.user!.id,
      senderRole: req.user!.role,
      senderLocationId: req.user!.locationId,
      message: parsed.message,
    });
    res.status(201).json({ complaint });
  } catch (err) {
    next(err);
  }
});

adminRouter.patch('/complaints/:id', (req, res, next) => {
  try {
    const parsed = updateComplaintSchema.parse(req.body);
    const complaint = updateComplaintStatus({
      complaintId: req.params.id,
      status: parsed.status,
      resolutionNotes: parsed.resolutionNotes,
      actorId: req.user!.id,
      actorRole: req.user!.role,
      actorLocationId: req.user!.locationId,
    });
    res.json({ complaint });
  } catch (err) {
    next(err);
  }
});

adminRouter.get('/notifications', (req, res) => {
  const locationId = resolveAdminLocation(req, res);
  if (!locationId) return;
  res.json({ notifications: listNotifications({ locationId, role: 'LOCATION_ADMIN' }) });
});

adminRouter.post('/notifications/:id/read', (req, res) => {
  markNotificationRead(req.params.id);
  res.json({ ok: true });
});

adminRouter.get('/audit-logs', (req, res) => {
  const locationId = resolveAdminLocation(req, res);
  if (!locationId) return;
  res.json({ logs: listAuditLogs({ locationId }) });
});
