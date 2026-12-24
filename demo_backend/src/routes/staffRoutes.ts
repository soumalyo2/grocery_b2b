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
import { listHubZones } from '../services/customerHubService';

export const staffRouter = Router();
export const hubRouter = Router();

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
