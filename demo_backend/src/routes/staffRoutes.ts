import { Router } from 'express';
import { z } from 'zod';
import { authenticate, enforceLocationScope, requireRole } from '../middleware/auth';
import {
  createStaff,
  getHubOperationsDashboard,
  getStaffActivity,
  listStaff,
  setStaffStatus,
  updateStaff,
} from '../services/staffService';
import { AppError } from '../services/authService';
import { checkCustomerPhone, createHubCustomer, listHubZones } from '../services/customerHubService';

export const staffRouter = Router();
export const hubRouter = Router();

function resolveStaffGodown(req: any, res: any): string | null {
  if (req.user!.role === 'STAFF' || req.user!.role === 'GODOWN_STAFF') {
    if (!req.user!.locationId) {
      throw new AppError(403, 'Staff account is not assigned to any godown');
    }
    return req.user!.locationId;
  }
  const requested =
    (typeof req.query.godown_id === 'string' && req.query.godown_id) ||
    (typeof req.body?.godown_id === 'string' && req.body.godown_id) ||
    undefined;
  return enforceLocationScope(req, res, requested);
}

staffRouter.get(
  '/delivery-zones',
  authenticate,
  requireRole('STAFF', 'GODOWN_STAFF', 'LOCATION_ADMIN', 'SUPER_ADMIN'),
  (req, res, next) => {
    try {
      const godownId = resolveStaffGodown(req, res);
      if (!godownId) return;
      res.json({ zones: listHubZones(godownId) });
    } catch (err) {
      next(err);
    }
  }
);

staffRouter.get(
  '/customers/check-phone',
  authenticate,
  requireRole('STAFF', 'GODOWN_STAFF', 'LOCATION_ADMIN', 'SUPER_ADMIN'),
  (req, res, next) => {
    try {
      const godownId = resolveStaffGodown(req, res);
      if (!godownId) return;
      const phone = typeof req.query.phone === 'string' ? req.query.phone : '';
      res.json(checkCustomerPhone(phone, godownId));
    } catch (err) {
      next(err);
    }
  }
);

staffRouter.post(
  '/customers',
  authenticate,
  requireRole('STAFF', 'GODOWN_STAFF', 'LOCATION_ADMIN', 'SUPER_ADMIN'),
  (req, res, next) => {
    try {
      const godownId = resolveStaffGodown(req, res);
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
  }
);

staffRouter.use(authenticate, requireRole('LOCATION_ADMIN', 'SUPER_ADMIN'));
hubRouter.use(authenticate, requireRole('LOCATION_ADMIN', 'SUPER_ADMIN'));

function resolveGodown(req: any, res: any): string | null {
  const requested =
    (typeof req.query.godown_id === 'string' && req.query.godown_id) ||
    (typeof req.body?.godown_id === 'string' && req.body.godown_id) ||
    undefined;
  return enforceLocationScope(req, res, requested);
}

staffRouter.get('/', (req, res, next) => {
  try {
    const requested = typeof req.query.godown_id === 'string' ? req.query.godown_id : undefined;
    const godownId = req.user!.role === 'SUPER_ADMIN' ? requested || null : enforceLocationScope(req, res, requested);
    if (req.user!.role !== 'SUPER_ADMIN' && !godownId) return;

    const isActive =
      req.query.is_active === 'true' ? true : req.query.is_active === 'false' ? false : null;
    const staff = listStaff({
      godownId,
      isActive,
      search: typeof req.query.search === 'string' ? req.query.search : undefined,
    });
    res.json({ staff });
  } catch (err) {
    next(err);
  }
});

staffRouter.post('/', (req, res, next) => {
  try {
    const godownId = resolveGodown(req, res);
    if (!godownId && req.user!.role === 'SUPER_ADMIN') {
      throw new AppError(400, 'godown_id is required');
    }
    if (!godownId) return;

    const parsed = z
      .object({
        name: z.string().trim().min(2),
        phone: z.string().trim().min(8),
        password: z.string().min(4).default('Staff@123'),
        staff_code: z.string().trim().optional(),
      })
      .parse(req.body);

    const staff = createStaff({
      name: parsed.name,
      phone: parsed.phone,
      password: parsed.password,
      godownId,
      staffCode: parsed.staff_code,
      actorId: req.user!.id,
      actorRole: req.user!.role,
    });
    res.status(201).json({ staff });
  } catch (err) {
    next(err);
  }
});

staffRouter.patch('/:id', (req, res, next) => {
  try {
    const scopedGodownId = req.user!.role === 'SUPER_ADMIN' ? null : req.user!.locationId;
    const parsed = z
      .object({
        name: z.string().trim().min(2).optional(),
        phone: z.string().trim().min(8).optional(),
        password: z.string().min(4).optional(),
      })
      .parse(req.body);

    const staffId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    res.json(
      updateStaff({
        staffId,
        godownId: scopedGodownId,
        name: parsed.name,
        phone: parsed.phone,
        password: parsed.password,
        actorId: req.user!.id,
        actorRole: req.user!.role,
      })
    );
  } catch (err) {
    next(err);
  }
});

staffRouter.patch('/:id/status', (req, res, next) => {
  try {
    const scopedGodownId = req.user!.role === 'SUPER_ADMIN' ? null : req.user!.locationId;
    const parsed = z.object({ is_active: z.boolean() }).parse(req.body);
    const staffId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    res.json(
      setStaffStatus({
        staffId,
        godownId: scopedGodownId,
        isActive: parsed.is_active,
        actorId: req.user!.id,
        actorRole: req.user!.role,
      })
    );
  } catch (err) {
    next(err);
  }
});

staffRouter.get('/:id/activity', (req, res, next) => {
  try {
    const scopedGodownId = req.user!.role === 'SUPER_ADMIN' ? null : req.user!.locationId;
    const staffId = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    res.json(getStaffActivity(staffId, scopedGodownId));
  } catch (err) {
    next(err);
  }
});

hubRouter.get('/dashboard', (req, res, next) => {
  try {
    const requested = typeof req.query.godown_id === 'string' ? req.query.godown_id : undefined;
    const godownId =
      req.user!.role === 'SUPER_ADMIN' ? requested || 'loc_kolkata' : enforceLocationScope(req, res, requested);
    if (!godownId) return;
    res.json(getHubOperationsDashboard(godownId));
  } catch (err) {
    next(err);
  }
});

hubRouter.get('/zones', (req, res, next) => {
  try {
    const requested = typeof req.query.godown_id === 'string' ? req.query.godown_id : undefined;
    const godownId =
      req.user!.role === 'SUPER_ADMIN' ? requested || 'loc_kolkata' : enforceLocationScope(req, res, requested);
    if (!godownId) return;
    res.json({ zones: listHubZones(godownId) });
  } catch (err) {
    next(err);
  }
});
