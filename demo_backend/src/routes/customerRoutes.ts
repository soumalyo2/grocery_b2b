import { Router } from 'express';
import { authenticate, requireRole } from '../middleware/auth';
import { listLocations } from '../services/adminManagementService';
import { listCategories, listGodownProducts } from '../services/catalogService';
import {
  addCustomerAddress,
  calculateDeliveryQuote,
  listCustomerAddresses,
  resolvePincode,
} from '../services/addressAndDeliveryService';
import {
  createBooking,
  getBookingById,
  getOperationalInvoice,
  listBookings,
  requestBookingCancellation,
} from '../services/bookingService';
import { addComplaintMessage, createComplaint, getComplaintThread, listComplaints } from '../services/complaintService';
import { listNotifications, markAllNotificationsRead, markNotificationRead } from '../services/notificationService';
import {
  addAddressSchema,
  addComplaintMessageSchema,
  cancelRequestSchema,
  createBookingSchema,
  createComplaintSchema,
  quoteSchema,
} from '../validation/schemas';
import { AppError } from '../services/authService';

export const customerRouter = Router();

customerRouter.use(authenticate, requireRole('CUSTOMER'));

customerRouter.get('/locations', (_req, res) => {
  res.json({ locations: listLocations(true) });
});

customerRouter.get('/pincode/:pincode', (req, res) => {
  const match = resolvePincode(req.params.pincode);
  if (!match) {
    res.status(404).json({ serviceable: false, error: `Pincode ${req.params.pincode} is not serviceable.` });
    return;
  }
  res.json({ serviceable: true, match });
});

customerRouter.get('/addresses', (req, res) => {
  res.json({ addresses: listCustomerAddresses(req.user!.id) });
});

customerRouter.post('/addresses', (req, res, next) => {
  try {
    const parsed = addAddressSchema.parse(req.body);
    const address = addCustomerAddress(req.user!.id, parsed);
    res.status(201).json({ address });
  } catch (err) {
    next(err);
  }
});

customerRouter.get('/catalog', (req, res, next) => {
  try {
    const locationId = typeof req.query.locationId === 'string' ? req.query.locationId : '';
    if (!locationId) throw new AppError(400, 'locationId query parameter is required');
    const categoryId = typeof req.query.categoryId === 'string' ? req.query.categoryId : undefined;
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const products = listGodownProducts({
      locationId,
      categoryId,
      search,
      enabledOnly: true,
    });
    res.json({ products, categories: listCategories() });
  } catch (err) {
    next(err);
  }
});

customerRouter.post('/quote', (req, res, next) => {
  try {
    const parsed = quoteSchema.parse(req.body);
    const quote = calculateDeliveryQuote(parsed);
    res.json({ quote });
  } catch (err) {
    next(err);
  }
});

customerRouter.get('/bookings', (req, res) => {
  res.json({ bookings: listBookings({ customerId: req.user!.id }) });
});

customerRouter.get('/bookings/:id', (req, res, next) => {
  try {
    const booking = getBookingById(req.params.id);
    if (booking.customerId !== req.user!.id) throw new AppError(403, 'Access denied');
    res.json({ booking });
  } catch (err) {
    next(err);
  }
});

customerRouter.post('/bookings', (req, res, next) => {
  try {
    const parsed = createBookingSchema.parse(req.body);
    const booking = createBooking({
      customerId: req.user!.id,
      ...parsed,
    });
    res.status(201).json({ booking });
  } catch (err) {
    next(err);
  }
});

customerRouter.post('/bookings/:id/cancel-request', (req, res, next) => {
  try {
    const parsed = cancelRequestSchema.parse(req.body);
    const booking = requestBookingCancellation({
      bookingId: req.params.id,
      customerId: req.user!.id,
      reason: parsed.reason,
    });
    res.json({ booking });
  } catch (err) {
    next(err);
  }
});

customerRouter.get('/bookings/:id/invoice', (req, res, next) => {
  try {
    const invoice = getOperationalInvoice(req.params.id, {
      id: req.user!.id,
      role: req.user!.role,
      locationId: null,
    });
    res.json({ invoice });
  } catch (err) {
    next(err);
  }
});

customerRouter.get('/complaints', (req, res) => {
  res.json({ complaints: listComplaints({ customerId: req.user!.id }) });
});

customerRouter.post('/complaints', (req, res, next) => {
  try {
    const parsed = createComplaintSchema.parse(req.body);
    const complaint = createComplaint({ customerId: req.user!.id, ...parsed });
    res.status(201).json({ complaint });
  } catch (err) {
    next(err);
  }
});

customerRouter.get('/complaints/:id', (req, res, next) => {
  try {
    const complaint = getComplaintThread(req.params.id, {
      id: req.user!.id,
      role: 'CUSTOMER',
      locationId: null,
    });
    res.json({ complaint });
  } catch (err) {
    next(err);
  }
});

customerRouter.post('/complaints/:id/messages', (req, res, next) => {
  try {
    const parsed = addComplaintMessageSchema.parse(req.body);
    const complaint = addComplaintMessage({
      complaintId: req.params.id,
      senderId: req.user!.id,
      senderRole: 'CUSTOMER',
      senderLocationId: null,
      message: parsed.message,
    });
    res.status(201).json({ complaint });
  } catch (err) {
    next(err);
  }
});

customerRouter.get('/notifications', (req, res) => {
  res.json({ notifications: listNotifications({ userId: req.user!.id, role: 'CUSTOMER' }) });
});

customerRouter.post('/notifications/read-all', (req, res) => {
  markAllNotificationsRead(req.user!.id);
  res.json({ ok: true });
});

customerRouter.post('/notifications/:id/read', (req, res) => {
  markNotificationRead(req.params.id);
  res.json({ ok: true });
});
