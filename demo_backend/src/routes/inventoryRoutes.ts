import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { authenticate, enforceLocationScope, requireRole } from '../middleware/auth';
import { listCategories } from '../services/catalogService';
import {
  adjustInventoryByMode,
  clearSingleSkuStock,
  clearWholeGodownTable,
  commitInventoryImport,
  exportGodownInventoryFile,
  getInventoryPaginated,
  getSkuReservationsAndBatches,
  listImportBatches,
  listStockMovements,
  previewInventoryImport,
  restoreGodownSku,
  softDeleteGodownSku,
  updateInventorySkuDetails,
  type ImportMode,
} from '../services/inventoryUpgradeService';
import { quarantineOut } from '../services/truckDistributionService';
import { breakPackToLoose } from '../services/inventoryService';
import { AppError } from '../services/authService';

export const inventoryRouter = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

inventoryRouter.use(authenticate, requireRole('LOCATION_ADMIN', 'SUPER_ADMIN'));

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

inventoryRouter.post('/break-pack', (req, res, next) => {
  try {
    const godownId = resolveGodown(req, res);
    if (!godownId) return;
    const schema = z.object({
      looseProductId: z.string().min(1),
      packCount: z.number().int().positive(),
      idempotencyKey: z.string().min(4).max(120).optional(),
    });
    const parsed = schema.parse(req.body);
    const result = breakPackToLoose({
      godownId,
      looseProductId: parsed.looseProductId,
      packCount: parsed.packCount,
      actorId: req.user!.id,
      actorRole: req.user!.role,
      idempotencyKey: parsed.idempotencyKey,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

inventoryRouter.get('/', (req, res) => {
  const godownId = resolveGodown(req, res);
  if (!godownId) return;
  const page = typeof req.query.page === 'string' && Number(req.query.page) > 0 ? Number(req.query.page) : undefined;
  const limit = typeof req.query.limit === 'string' && Number(req.query.limit) > 0 ? Number(req.query.limit) : undefined;

  const result = getInventoryPaginated({
    godownId,
    search: typeof req.query.search === 'string' ? req.query.search : undefined,
    category: typeof req.query.category === 'string' ? req.query.category : undefined,
    status: (typeof req.query.status === 'string' ? req.query.status : 'all') as any,
    sort: typeof req.query.sort === 'string' ? req.query.sort : undefined,
    order: req.query.order === 'desc' ? 'desc' : 'asc',
    batchId: typeof req.query.batch_id === 'string' ? req.query.batch_id : undefined,
    includeArchived: req.query.include_archived === 'true',
    page,
    limit,
  });
  res.json({ ...result, categories: listCategories(), godownId });
});

inventoryRouter.get('/movements', (req, res) => {
  const godownId = resolveGodown(req, res);
  if (!godownId) return;
  const movements = listStockMovements({
    godownId,
    sku: typeof req.query.sku === 'string' ? req.query.sku : undefined,
    refId:
      (typeof req.query.ref_id === 'string' && req.query.ref_id) ||
      (typeof req.query.batch_id === 'string' && req.query.batch_id) ||
      undefined,
    type: typeof req.query.type === 'string' ? req.query.type : undefined,
    dateFrom: typeof req.query.date_from === 'string' ? req.query.date_from : undefined,
    dateTo: typeof req.query.date_to === 'string' ? req.query.date_to : undefined,
    limit: typeof req.query.limit === 'string' ? Number(req.query.limit) : undefined,
  });
  res.json({ movements });
});

inventoryRouter.get('/export', async (req, res, next) => {
  try {
    const godownId = resolveGodown(req, res);
    if (!godownId) return;
    const format = (typeof req.query.format === 'string' ? req.query.format : 'xlsx') as
      | 'xlsx'
      | 'csv'
      | 'template';
    if (!['xlsx', 'csv', 'template'].includes(format)) {
      throw new AppError(400, 'Invalid export format (use xlsx, csv, or template)');
    }
    const file = await exportGodownInventoryFile(godownId, format);
    res.setHeader('Content-Type', file.mimeType);
    res.setHeader('Content-Disposition', `attachment; filename="${file.filename}"`);
    res.send(file.buffer);
  } catch (err) {
    next(err);
  }
});

inventoryRouter.get('/import/history', (req, res) => {
  const godownId = resolveGodown(req, res);
  if (!godownId) return;
  res.json({ batches: listImportBatches(godownId) });
});

inventoryRouter.post('/import/preview', upload.single('file'), async (req, res, next) => {
  try {
    const godownId = resolveGodown(req, res);
    if (!godownId) return;
    if (!req.file) {
      throw new AppError(400, 'Upload a .csv or .xlsx file');
    }
    const mode = (req.body?.mode || 'catalog_upsert') as ImportMode;
    if (!['catalog_upsert', 'bulk_stock_in', 'set_physical_count'].includes(mode)) {
      throw new AppError(400, 'Invalid import mode');
    }
    let columnMapping: Record<string, string> | undefined;
    if (typeof req.body?.column_mapping === 'string' && req.body.column_mapping.trim()) {
      columnMapping = JSON.parse(req.body.column_mapping);
    }
    const preview = await previewInventoryImport({
      godownId,
      mode,
      filename: req.file.originalname,
      buffer: req.file.buffer,
      sheetName: typeof req.body?.sheet_name === 'string' ? req.body.sheet_name : undefined,
      columnMapping,
    });
    res.json(preview);
  } catch (err) {
    next(err);
  }
});

inventoryRouter.post('/import/commit', (req, res, next) => {
  try {
    const parsed = z
      .object({
        preview_token: z.string().min(1),
        skip_invalid: z.boolean().optional().default(false),
        idempotency_key: z.string().min(1),
      })
      .parse(req.body);

    const result = commitInventoryImport({
      previewToken: parsed.preview_token,
      skipInvalid: parsed.skip_invalid,
      idempotencyKey: parsed.idempotency_key,
      actorId: req.user!.id,
      actorRole: req.user!.role,
      scopedGodownId: req.user!.role === 'LOCATION_ADMIN' ? req.user!.locationId : null,
    });
    res.status(201).json(result);
  } catch (err) {
    next(err);
  }
});

inventoryRouter.post('/receive', (req, res, next) => {
  try {
    const godownId = resolveGodown(req, res);
    if (!godownId) return;
    const parsed = z
      .object({
        sku: z.string().min(1),
        quantity: z.number().positive(),
        unit_mode: z.enum(['base', 'pack']).optional(),
        reason: z.string().trim().min(2).optional(),
        note: z.string().optional(),
        batch_no: z.string().optional(),
        expiry_date: z.string().optional(),
      })
      .parse(req.body);

    const result = adjustInventoryByMode({
      godownId,
      sku: parsed.sku,
      mode: 'add',
      quantity: parsed.quantity,
      unitMode: parsed.unit_mode,
      reason: parsed.reason || 'New Purchase / Received from Supplier',
      note: parsed.note,
      batchNo: parsed.batch_no,
      expiryDate: parsed.expiry_date,
      refType: 'GRN',
      actorId: req.user!.id,
      actorRole: req.user!.role,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

inventoryRouter.post('/clear-all', (req, res, next) => {
  try {
    const godownId = resolveGodown(req, res);
    if (!godownId) return;
    const parsed = z
      .object({
        godown_id: z.string().min(1).optional(),
        mode: z.enum(['stock_only', 'archive_products']).optional().default('stock_only'),
        confirm_text: z.string().min(1),
        reason: z.string().trim().min(2),
        note: z.string().optional(),
      })
      .parse(req.body);

    const summary = clearWholeGodownTable({
      godownId,
      mode: parsed.mode,
      confirmText: parsed.confirm_text,
      reason: parsed.reason,
      note: parsed.note,
      actorId: req.user!.id,
      actorRole: req.user!.role,
    });
    res.json(summary);
  } catch (err) {
    next(err);
  }
});

inventoryRouter.post('/delete-all', (req, res, next) => {
  try {
    const godownId = resolveGodown(req, res);
    if (!godownId) return;
    const parsed = z
      .object({
        godown_id: z.string().min(1).optional(),
        confirm_text: z.string().min(1),
        reason: z.string().trim().min(2),
        note: z.string().optional(),
      })
      .parse(req.body);

    const summary = clearWholeGodownTable({
      godownId,
      mode: 'archive_products',
      confirmText: parsed.confirm_text,
      reason: parsed.reason,
      note: parsed.note,
      actorId: req.user!.id,
      actorRole: req.user!.role,
    });
    res.json(summary);
  } catch (err) {
    next(err);
  }
});

inventoryRouter.get('/:sku/reservations', (req, res) => {
  const godownId = resolveGodown(req, res);
  if (!godownId) return;
  const sku = Array.isArray(req.params.sku) ? req.params.sku[0] : req.params.sku;
  res.json(getSkuReservationsAndBatches(godownId, sku));
});

inventoryRouter.patch('/:sku', (req, res, next) => {
  try {
    const godownId = resolveGodown(req, res);
    if (!godownId) return;
    if (req.body && 'sku' in req.body && req.body.sku !== req.params.sku) {
      throw new AppError(400, 'SKU cannot be modified after creation');
    }
    const parsed = z
      .object({
        product_name: z.string().trim().min(1).optional(),
        category: z.string().min(1).optional(),
        sales_unit: z.string().min(1).optional(),
        unit_weight_kg: z.number().positive().optional(),
        godown_rate: z.number().positive().optional(),
        reorder_level: z.number().int().min(0).optional(),
        reason: z.string().optional(),
      })
      .parse(req.body);

    const sku = Array.isArray(req.params.sku) ? req.params.sku[0] : req.params.sku;
    updateInventorySkuDetails({
      godownId,
      sku,
      productName: parsed.product_name,
      categoryId: parsed.category,
      salesUnit: parsed.sales_unit,
      unitWeightKg: parsed.unit_weight_kg,
      godownRatePaise: parsed.godown_rate ? Math.round(parsed.godown_rate * 100) : undefined,
      reorderLevel: parsed.reorder_level,
      reason: parsed.reason,
      actorId: req.user!.id,
      actorRole: req.user!.role,
    });
    res.json({ ok: true });
  } catch (err) {
    next(err);
  }
});

inventoryRouter.post('/:sku/adjust', (req, res, next) => {
  try {
    const godownId = resolveGodown(req, res);
    if (!godownId) return;
    const parsed = z
      .object({
        mode: z.enum(['add', 'remove', 'set_exact']),
        quantity: z.number().min(0),
        unit_mode: z.enum(['base', 'pack']).optional(),
        reason: z.string().trim().min(2),
        note: z.string().optional(),
        batch_no: z.string().optional(),
        expiry_date: z.string().optional(),
        ref_type: z.enum(['MANUAL_ADJUST', 'GRN']).optional(),
      })
      .parse(req.body);

    const sku = Array.isArray(req.params.sku) ? req.params.sku[0] : req.params.sku;
    const result = adjustInventoryByMode({
      godownId,
      sku,
      mode: parsed.mode,
      quantity: parsed.quantity,
      unitMode: parsed.unit_mode,
      reason: parsed.reason,
      note: parsed.note,
      batchNo: parsed.batch_no,
      expiryDate: parsed.expiry_date,
      refType: parsed.ref_type,
      actorId: req.user!.id,
      actorRole: req.user!.role,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

inventoryRouter.post('/:sku/clear-stock', (req, res, next) => {
  try {
    const godownId = resolveGodown(req, res);
    if (!godownId) return;
    const parsed = z
      .object({
        reason: z.string().trim().min(2),
        note: z.string().optional(),
      })
      .parse(req.body);

    const sku = Array.isArray(req.params.sku) ? req.params.sku[0] : req.params.sku;
    const result = clearSingleSkuStock({
      godownId,
      sku,
      reason: parsed.reason,
      note: parsed.note,
      actorId: req.user!.id,
      actorRole: req.user!.role,
    });
    res.json(result);
  } catch (err) {
    next(err);
  }
});

inventoryRouter.post('/:sku/quarantine-out', (req, res, next) => {
  try {
    const godownId = resolveGodown(req, res);
    if (!godownId) return;
    const parsed = z
      .object({
        quantity: z.number().int().positive(),
        reason: z.string().trim().min(2),
        reference_doc: z.string().trim().min(2),
        attachment_ids: z.array(z.string()).optional(),
        note: z.string().optional(),
      })
      .parse(req.body);

    const sku = Array.isArray(req.params.sku) ? req.params.sku[0] : req.params.sku;
    res.json(
      quarantineOut({
        godownId,
        sku,
        quantity: parsed.quantity,
        reason: parsed.reason,
        referenceDoc: parsed.reference_doc,
        attachmentIds: parsed.attachment_ids,
        note: parsed.note,
        actorId: req.user!.id,
        actorRole: req.user!.role,
      })
    );
  } catch (err) {
    next(err);
  }
});

inventoryRouter.delete('/:sku', (req, res, next) => {
  try {
    const godownId = resolveGodown(req, res);
    if (!godownId) return;
    const sku = Array.isArray(req.params.sku) ? req.params.sku[0] : req.params.sku;
    res.json(softDeleteGodownSku({ godownId, sku, actorId: req.user!.id }));
  } catch (err) {
    next(err);
  }
});

inventoryRouter.post('/:sku/restore', (req, res, next) => {
  try {
    const godownId = resolveGodown(req, res);
    if (!godownId) return;
    const sku = Array.isArray(req.params.sku) ? req.params.sku[0] : req.params.sku;
    res.json(restoreGodownSku({ godownId, sku, actorId: req.user!.id }));
  } catch (err) {
    next(err);
  }
});
