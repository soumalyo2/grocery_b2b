import { Router } from 'express';
import { z } from 'zod';
import { authenticate, enforceLocationScope, requireRole } from '../middleware/auth';
import {
  archiveCustomer,
  checkCustomerPhone,
  createHubCustomer,
  exportHubCustomersFile,
  getHubCustomerDetail,
  listCustomerDues,
  listCustomerOrders,
  listHubCustomers,
  resetHubCustomerPassword,
  restoreCustomer,
  setCustomerStatus,
  updateHubCustomer,
} from '../services/customerHubService';

export const customerHubRouter = Router();

customerHubRouter.use(authenticate, requireRole('LOCATION_ADMIN', 'SUPER_ADMIN'));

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

customerHubRouter.get('/', (req, res, next) => {
  try {
    const godownId = resolveGodown(req, res);
    if (!godownId) return;
    const data = listHubCustomers({
      godownId,
      page: typeof req.query.page === 'string' ? Number(req.query.page) : 1,
      limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : 15,
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      status: (typeof req.query.status === 'string' ? req.query.status : 'all') as any,
      zoneRouteId: typeof req.query.zone_route_id === 'string' ? req.query.zone_route_id : undefined,
      sort: (typeof req.query.sort === 'string' ? req.query.sort : 'recent_order') as any,
      order: req.query.order === 'asc' ? 'asc' : 'desc',
    });
    res.json(data);
  } catch (err) {
    next(err);
  }
});

customerHubRouter.get('/check-phone', (req, res, next) => {
  try {
    const godownId = resolveGodown(req, res);
    if (!godownId) return;
    const phone = typeof req.query.phone === 'string' ? req.query.phone : '';
    res.json(checkCustomerPhone(phone, godownId));
  } catch (err) {
    next(err);
  }
});

customerHubRouter.get('/export', async (req, res, next) => {
  try {
    const godownId = resolveGodown(req, res);
    if (!godownId) return;
    const format = req.query.format === 'csv' ? 'csv' : 'xlsx';
    const file = await exportHubCustomersFile({
      godownId,
      format,
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
      status: (typeof req.query.status === 'string' ? req.query.status : 'all') as any,
      zoneRouteId: typeof req.query.zone_route_id === 'string' ? req.query.zone_route_id : undefined,
    });
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.send(file.buffer);
  } catch (err) {
    next(err);
  }
});

customerHubRouter.post('/', (req, res, next) => {
  try {
    const godownId = resolveGodown(req, res);
    if (!godownId) return;
    const parsed = z
      .object({
        shop_name: z.string().trim().min(1),
        owner_name: z.string().trim().min(1),
        account_type: z.enum(['WALKIN_CASH', 'REGULAR_B2B', 'CREDIT_B2B', 'HORECA']).default('REGULAR_B2B'),
        phone: z.string().trim().min(1),
        email: z.string().email().optional().or(z.literal('')),
        gstin: z.string().optional(),
        zone_route_id: z.string().optional(),
        address: z.string().optional(),
        landmark: z.string().optional(),
        pincode: z.string().optional(),
        credit_limit: z.number().nonnegative().default(0),
        opening_due_amount: z.number().nonnegative().default(0),
        opening_due_note: z.string().optional(),
        portal_login_enabled: z.boolean().default(false),
      })
      .parse(req.body);

    const out = createHubCustomer({
      godownId,
      shopName: parsed.shop_name,
      ownerName: parsed.owner_name,
      accountType: parsed.account_type,
      phone: parsed.phone,
      email: parsed.email || undefined,
      gstin: parsed.gstin || undefined,
      zoneRouteId: parsed.zone_route_id || undefined,
      address: parsed.address || undefined,
      landmark: parsed.landmark || undefined,
      pincode: parsed.pincode || undefined,
      creditLimit: parsed.credit_limit,
      openingDueAmount: parsed.opening_due_amount,
      openingDueNote: parsed.opening_due_note || undefined,
      portalLoginEnabled: parsed.portal_login_enabled,
      actorId: req.user!.id,
      actorRole: req.user!.role,
    });
    res.setHeader('Cache-Control', 'no-store');
    res.status(201).json(out);
  } catch (err) {
    next(err);
  }
});

customerHubRouter.get('/:id', (req, res, next) => {
  try {
    const godownId = resolveGodown(req, res);
    if (!godownId) return;
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    res.json(getHubCustomerDetail(id, godownId));
  } catch (err) {
    next(err);
  }
});

customerHubRouter.patch('/:id', (req, res, next) => {
  try {
    const godownId = resolveGodown(req, res);
    if (!godownId) return;
    const parsed = z
      .object({
        shop_name: z.string().trim().min(1).optional(),
        owner_name: z.string().trim().min(1).optional(),
        account_type: z.enum(['WALKIN_CASH', 'REGULAR_B2B', 'CREDIT_B2B', 'HORECA']).optional(),
        phone: z.string().trim().optional(),
        email: z.string().email().nullable().optional().or(z.literal('')),
        gstin: z.string().nullable().optional(),
        zone_route_id: z.string().nullable().optional(),
        address: z.string().nullable().optional(),
        landmark: z.string().nullable().optional(),
        pincode: z.string().nullable().optional(),
        credit_limit: z.number().nonnegative().optional(),
        customer_code: z.string().optional(),
        godown_id: z.string().optional(),
      })
      .parse(req.body);

    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    res.json(
      updateHubCustomer({
        customerId: id,
        godownId,
        shopName: parsed.shop_name,
        ownerName: parsed.owner_name,
        accountType: parsed.account_type,
        phone: parsed.phone,
        email: parsed.email === '' ? null : parsed.email,
        gstin: parsed.gstin,
        zoneRouteId: parsed.zone_route_id,
        address: parsed.address,
        landmark: parsed.landmark,
        pincode: parsed.pincode,
        creditLimit: parsed.credit_limit,
        customerCodeAttempt: parsed.customer_code,
        godownIdAttempt: parsed.godown_id,
        actorId: req.user!.id,
        actorRole: req.user!.role,
      })
    );
  } catch (err) {
    next(err);
  }
});

customerHubRouter.post('/:id/reset-password', (req, res, next) => {
  try {
    const godownId = resolveGodown(req, res);
    if (!godownId) return;
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    res.setHeader('Cache-Control', 'no-store');
    res.json(resetHubCustomerPassword(id, godownId, req.user!.id));
  } catch (err) {
    next(err);
  }
});

customerHubRouter.get('/:id/orders', (req, res, next) => {
  try {
    const godownId = resolveGodown(req, res);
    if (!godownId) return;
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    res.json(
      listCustomerOrders({
        customerId: id,
        godownId,
        page: typeof req.query.page === 'string' ? Number(req.query.page) : 1,
        limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : 10,
        status: (typeof req.query.status === 'string' ? req.query.status : 'all') as any,
        dateFrom: typeof req.query.date_from === 'string' ? req.query.date_from : undefined,
        dateTo: typeof req.query.date_to === 'string' ? req.query.date_to : undefined,
        search: typeof req.query.search === 'string' ? req.query.search : undefined,
      })
    );
  } catch (err) {
    next(err);
  }
});

customerHubRouter.get('/:id/dues', (req, res, next) => {
  try {
    const godownId = resolveGodown(req, res);
    if (!godownId) return;
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    res.json(
      listCustomerDues(
        id,
        godownId,
        typeof req.query.page === 'string' ? Number(req.query.page) : 1,
        typeof req.query.limit === 'string' ? Number(req.query.limit) : 20
      )
    );
  } catch (err) {
    next(err);
  }
});

customerHubRouter.patch('/:id/status', (req, res, next) => {
  try {
    const godownId = resolveGodown(req, res);
    if (!godownId) return;
    const parsed = z.object({ is_active: z.boolean() }).parse(req.body);
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    res.json(setCustomerStatus(id, godownId, parsed.is_active, req.user!.id));
  } catch (err) {
    next(err);
  }
});

customerHubRouter.delete('/:id', (req, res, next) => {
  try {
    const godownId = resolveGodown(req, res);
    if (!godownId) return;
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    res.json(archiveCustomer(id, godownId, req.user!.id));
  } catch (err) {
    next(err);
  }
});

customerHubRouter.post('/:id/restore', (req, res, next) => {
  try {
    const godownId = resolveGodown(req, res);
    if (!godownId) return;
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    res.json(restoreCustomer(id, godownId, req.user!.id));
  } catch (err) {
    next(err);
  }
});
