import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../middleware/auth';
import {
  assignProductToWarehouse,
  createCanvasNote,
  createWarehouse,
  deleteCanvasNote,
  getWarehouseDetail,
  getWarehouseMap,
  quickAdjustWarehouseStock,
  reassignWarehouseHub,
  saveCanvasLayouts,
  searchWarehouseSkuPicker,
  transferBetweenWarehouses,
  updateCanvasNote,
  updateWarehouse,
} from '../services/warehouseMapService';

export const warehouseMapRouter = Router();

warehouseMapRouter.use(authenticate, requireRole('SUPER_ADMIN', 'LOCATION_ADMIN', 'GODOWN_STAFF', 'STAFF'));

warehouseMapRouter.get('/', (req, res, next) => {
  try {
    res.json(getWarehouseMap(req.user!));
  } catch (err) {
    next(err);
  }
});

warehouseMapRouter.post('/warehouses', requireRole('SUPER_ADMIN', 'LOCATION_ADMIN'), (req, res, next) => {
  try {
    const parsed = z
      .object({
        hubId: z.string().min(1),
        name: z.string().trim().min(2).max(80),
        spaceTag: z.string().trim().max(40).optional().nullable(),
        spaceNotes: z.string().trim().max(400).optional().nullable(),
      })
      .parse(req.body);
    res.status(201).json({ warehouse: createWarehouse(parsed, req.user!) });
  } catch (err) {
    next(err);
  }
});

warehouseMapRouter.patch('/warehouses/:id', requireRole('SUPER_ADMIN', 'LOCATION_ADMIN'), (req, res, next) => {
  try {
    const parsed = z
      .object({
        name: z.string().trim().min(2).max(80).optional(),
        spaceTag: z.string().trim().max(40).optional().nullable(),
        spaceNotes: z.string().trim().max(400).optional().nullable(),
        isActive: z.boolean().optional(),
      })
      .parse(req.body);
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    res.json({ warehouse: updateWarehouse(id, parsed, req.user!) });
  } catch (err) {
    next(err);
  }
});

warehouseMapRouter.post('/warehouses/:id/reassign-hub', requireRole('SUPER_ADMIN'), (req, res, next) => {
  try {
    const parsed = z
      .object({
        targetHubId: z.string().min(1),
        idempotencyKey: z.string().min(4).max(120).optional(),
      })
      .parse(req.body);
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    res.json(reassignWarehouseHub(id, parsed, req.user!));
  } catch (err) {
    next(err);
  }
});

warehouseMapRouter.get('/warehouses/:id/detail', (req, res, next) => {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    res.json(getWarehouseDetail(id, req.user!));
  } catch (err) {
    next(err);
  }
});

warehouseMapRouter.get('/warehouses/:id/sku-picker', requireRole('SUPER_ADMIN', 'LOCATION_ADMIN'), (req, res, next) => {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    const search = typeof req.query.search === 'string' ? req.query.search : undefined;
    const category = typeof req.query.category === 'string' ? req.query.category : undefined;
    res.json({ items: searchWarehouseSkuPicker(id, { search, category }, req.user!) });
  } catch (err) {
    next(err);
  }
});

warehouseMapRouter.post('/warehouses/:id/assign-product', requireRole('SUPER_ADMIN', 'LOCATION_ADMIN'), (req, res, next) => {
  try {
    const parsed = z
      .object({
        productId: z.string().min(1),
        qtyMilli: z.number().int().positive(),
        note: z.string().trim().max(240).optional().nullable(),
        idempotencyKey: z.string().min(4).max(120).optional(),
      })
      .parse(req.body);
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    res.status(201).json(assignProductToWarehouse(id, parsed, req.user!));
  } catch (err) {
    next(err);
  }
});

warehouseMapRouter.post('/transfer', requireRole('SUPER_ADMIN', 'LOCATION_ADMIN'), (req, res, next) => {
  try {
    const parsed = z
      .object({
        sourceWarehouseId: z.string().min(1),
        targetWarehouseId: z.string().min(1),
        productId: z.string().min(1),
        qtyMilli: z.number().int().positive(),
        mode: z.enum(['SPLIT', 'MOVE_ALL']),
        note: z.string().trim().max(240).optional().nullable(),
        idempotencyKey: z.string().min(4).max(120).optional(),
      })
      .parse(req.body);
    res.json(transferBetweenWarehouses(parsed, req.user!));
  } catch (err) {
    next(err);
  }
});

warehouseMapRouter.post('/warehouses/:id/quick-adjust', (req, res, next) => {
  try {
    const parsed = z
      .object({
        productId: z.string().min(1),
        direction: z.enum(['IN', 'OUT']),
        qtyMilli: z.number().int().positive(),
        note: z.string().trim().max(240).optional().nullable(),
        idempotencyKey: z.string().min(4).max(120).optional(),
      })
      .parse(req.body);
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    res.json(quickAdjustWarehouseStock(id, parsed, req.user!));
  } catch (err) {
    next(err);
  }
});

warehouseMapRouter.put('/layout', requireRole('SUPER_ADMIN', 'LOCATION_ADMIN'), (req, res, next) => {
  try {
    const parsed = z
      .object({
        layouts: z.array(
          z.object({
            nodeKey: z.string().min(1),
            x: z.number().finite(),
            y: z.number().finite(),
          })
        ),
      })
      .parse(req.body);
    res.json(saveCanvasLayouts(parsed.layouts, req.user!));
  } catch (err) {
    next(err);
  }
});

warehouseMapRouter.post('/notes', requireRole('SUPER_ADMIN', 'LOCATION_ADMIN'), (req, res, next) => {
  try {
    const parsed = z
      .object({
        hubId: z.string().optional().nullable(),
        text: z.string().max(400).default(''),
        colorTone: z.enum(['ochre', 'sage', 'steel', 'sand']).optional(),
      })
      .parse(req.body);
    res.status(201).json({ note: createCanvasNote(parsed, req.user!) });
  } catch (err) {
    next(err);
  }
});

warehouseMapRouter.patch('/notes/:id', requireRole('SUPER_ADMIN', 'LOCATION_ADMIN'), (req, res, next) => {
  try {
    const parsed = z
      .object({
        text: z.string().max(400).optional(),
        colorTone: z.enum(['ochre', 'sage', 'steel', 'sand']).optional(),
      })
      .parse(req.body);
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    res.json({ note: updateCanvasNote(id, parsed, req.user!) });
  } catch (err) {
    next(err);
  }
});

warehouseMapRouter.delete('/notes/:id', requireRole('SUPER_ADMIN', 'LOCATION_ADMIN'), (req, res, next) => {
  try {
    const id = Array.isArray(req.params.id) ? req.params.id[0] : req.params.id;
    res.json(deleteCanvasNote(id, req.user!));
  } catch (err) {
    next(err);
  }
});
