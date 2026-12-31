import crypto from 'crypto';
import ExcelJS from 'exceljs';
import { parse as parseCsv } from 'csv-parse/sync';
import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../database/db';
import { AppError } from './authService';
import { recordAudit } from './auditService';
import { syncWarehouseStockFromHubEvent } from './warehouseMapService';
import { sseHub } from './sseHub';
import { computeRatePerBaseUnitPaise } from '../../../shared/validation';
import type { UserRole } from '../../../shared/types';

export type ImportMode = 'catalog_upsert' | 'bulk_stock_in' | 'set_physical_count';

const ALLOWED_SALES_UNITS = new Set(['Bag', 'Sack', 'Tin', 'Carton', 'Piece', 'Box', 'Crate', 'Bottle', 'Packet', 'Pouch']);

function normalizeSalesUnit(raw: string): string | null {
  const clean = raw.trim().toLowerCase();
  for (const u of ALLOWED_SALES_UNITS) {
    if (u.toLowerCase() === clean) return u;
  }
  return null;
}

function stripNumericText(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'number') return String(val);
  let s = String(val).replace(/\uFEFF/g, '').trim();
  s = s.replace(/₹/g, '').replace(/,/g, '').trim();
  return s;
}

function parseNumberLoose(val: unknown): number | null {
  const s = stripNumericText(val);
  if (!s) return null;
  // Tolerate trailing unit labels like "120 Bags" or "25 kg"
  const m = s.match(/^(-?\d+(?:\.\d+)?)\s*(?:[a-zA-Z]+.*)?$/);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

function parseExcelDate(val: unknown): string | null {
  if (val === null || val === undefined || val === '') return null;
  if (val instanceof Date && !Number.isNaN(val.getTime())) {
    return val.toISOString().slice(0, 10);
  }
  if (typeof val === 'number' && val > 20000 && val < 80000) {
    // Excel serial date (days since 1899-12-30)
    const utcMs = Math.round((val - 25569) * 86400 * 1000);
    const d = new Date(utcMs);
    if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  }
  const s = String(val).trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  const parsed = new Date(s);
  if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
  return null;
}

function unwrapExcelCell(cellValue: any): unknown {
  if (cellValue === null || cellValue === undefined) return '';
  if (typeof cellValue === 'object') {
    if ('result' in cellValue && cellValue.result !== undefined) {
      return cellValue.result;
    }
    if ('text' in cellValue && typeof cellValue.text === 'string') {
      return cellValue.text;
    }
    if ('richText' in cellValue && Array.isArray(cellValue.richText)) {
      return cellValue.richText.map((r: any) => r.text || '').join('');
    }
    if (cellValue instanceof Date) return cellValue;
  }
  return cellValue;
}

export function getInventoryList(params: {
  godownId: string;
  search?: string;
  category?: string;
  status?: 'all' | 'low' | 'out';
  sort?: string;
  order?: 'asc' | 'desc';
  batchId?: string;
  includeArchived?: boolean;
}) {
  const db = getDb();
  const conditions: string[] = ['gp.location_id = ?'];
  const sqlParams: any[] = [params.godownId];

  if (!params.includeArchived) {
    conditions.push('COALESCE(gp.is_archived, 0) = 0');
  }
  if (params.category) {
    conditions.push('p.category_id = ?');
    sqlParams.push(params.category);
  }
  if (params.search?.trim()) {
    const q = `%${params.search.trim()}%`;
    conditions.push('(p.name LIKE ? OR p.sku LIKE ? OR c.name LIKE ?)');
    sqlParams.push(q, q, q);
  }
  if (params.status === 'out') {
    conditions.push('i.available_qty <= 0');
  } else if (params.status === 'low') {
    conditions.push('i.available_qty > 0 AND i.available_qty <= i.low_stock_threshold');
  }
  if (params.batchId?.trim()) {
    conditions.push(
      'EXISTS (SELECT 1 FROM stock_movements sm WHERE sm.godown_id = gp.location_id AND sm.sku = p.sku AND sm.ref_id = ?)'
    );
    sqlParams.push(params.batchId.trim());
  }

  const dir = params.order === 'desc' ? 'DESC' : 'ASC';
  let orderSql = 'c.sort_order ASC, p.sku ASC';
  if (params.sort === 'name') orderSql = `p.name ${dir}`;
  else if (params.sort === 'rate') orderSql = `gp.rate_paise ${dir}`;
  else if (params.sort === 'available') orderSql = `i.available_qty ${dir}, p.sku ASC`;
  else if (params.sort === 'reserved') orderSql = `i.reserved_qty ${dir}, p.sku ASC`;
  else if (params.sort === 'sku') orderSql = `p.sku ${dir}`;

  const rows = db
    .prepare(`
      SELECT
        gp.id as godown_product_id, gp.location_id, gp.product_id,
        gp.sales_unit, gp.base_unit, gp.conversion_factor_millis,
        gp.allow_fractional_sales_unit, gp.min_order_qty, gp.max_order_qty,
        gp.shipping_weight_grams, gp.rate_paise, gp.is_enabled,
        COALESCE(gp.is_archived, 0) as is_archived, gp.deleted_at,
        p.sku, p.name, p.variety, p.category_id, p.description, p.image_key, p.is_active as is_global_active,
        p.is_loose, p.pack_label, p.pack_size_milli, p.min_qty_milli, p.qty_step_milli, p.allow_custom_qty, p.source_product_id,
        c.name as category_name,
        l.name as location_name, l.code as location_code,
        i.available_qty, i.reserved_qty, i.available_qty_milli, i.reserved_qty_milli, i.low_stock_threshold, COALESCE(i.damaged_quarantine_qty, 0) as damaged_quarantine_qty
      FROM godown_products gp
      JOIN products p ON gp.product_id = p.id
      JOIN categories c ON p.category_id = c.id
      JOIN locations l ON gp.location_id = l.id
      JOIN inventory i ON i.godown_product_id = gp.id
      WHERE ${conditions.join(' AND ')}
      ORDER BY ${orderSql}
    `)
    .all(...sqlParams) as any[];

  return rows.map((r) => {
    const isLoose = r.is_loose === 1;
    const availMilli = isLoose
      ? Number(r.available_qty_milli ?? r.available_qty * 1000)
      : Number(r.available_qty ?? 0) * 1000;
    const resMilli = isLoose
      ? Number(r.reserved_qty_milli ?? r.reserved_qty * 1000)
      : Number(r.reserved_qty ?? 0) * 1000;
    const availQty = isLoose ? Number((availMilli / 1000).toFixed(3)) : r.available_qty;
    const resQty = isLoose ? Number((resMilli / 1000).toFixed(3)) : r.reserved_qty;

    return {
      godownProductId: r.godown_product_id,
      productId: r.product_id,
      sku: r.sku,
      name: r.name,
      variety: r.variety ?? null,
      categoryId: r.category_id,
      categoryName: r.category_name,
      locationId: r.location_id,
      locationName: r.location_name,
      locationCode: r.location_code,
      baseUnit: r.base_unit,
      salesUnit: r.sales_unit,
      conversionFactorMillis: r.conversion_factor_millis,
      unitWeightKg: Number((r.conversion_factor_millis / 1000).toFixed(3)),
      allowFractionalSalesUnit: isLoose || r.allow_fractional_sales_unit === 1,
      minOrderQty: r.min_order_qty,
      maxOrderQty: r.max_order_qty,
      shippingWeightGrams: r.shipping_weight_grams,
      ratePaise: r.rate_paise,
      ratePerBaseUnitPaise: isLoose ? r.rate_paise : computeRatePerBaseUnitPaise(r.rate_paise, r.conversion_factor_millis),
      isEnabled: r.is_enabled === 1,
      isArchived: r.is_archived === 1,
      deletedAt: r.deleted_at ?? null,
      availableSalesQty: availQty,
      reservedSalesQty: resQty,
      availableQtyMilli: availMilli,
      reservedQtyMilli: resMilli,
      isLoose,
      packLabel: r.pack_label ?? null,
      packSizeMilli: r.pack_size_milli ?? null,
      sourceProductId: r.source_product_id ?? null,
      damagedQuarantineQty: r.damaged_quarantine_qty ?? 0,
      lowStockThreshold: r.low_stock_threshold,
      isLowStock: availMilli > 0 && availMilli <= Number(r.low_stock_threshold || 0) * 1000,
      isOutOfStock: availMilli <= 0,
      description: r.description,
      imageKey: r.image_key,
    };
  });
}

export function getInventoryPaginated(params: {
  godownId: string;
  search?: string;
  category?: string;
  status?: 'all' | 'low' | 'out';
  sort?: string;
  order?: 'asc' | 'desc';
  batchId?: string;
  includeArchived?: boolean;
  page?: number;
  limit?: number;
}) {
  const allFiltered = getInventoryList(params);
  const allActive = getInventoryList({
    godownId: params.godownId,
    includeArchived: false,
  });

  const low_stock_count = allActive.filter((i) => i.isLowStock).length;
  const out_of_stock_count = allActive.filter((i) => i.isOutOfStock).length;
  const total_active_skus = allActive.length;
  const total = allFiltered.length;

  const limit = params.limit && params.limit > 0 ? Math.min(params.limit, 200) : total || 15;
  const totalPages = Math.max(1, Math.ceil(total / limit));
  const page = params.page && params.page > 0 ? Math.min(params.page, totalPages) : 1;
  const items = params.page || params.limit ? allFiltered.slice((page - 1) * limit, page * limit) : allFiltered;

  return {
    items,
    total,
    page,
    limit,
    low_stock_count,
    out_of_stock_count,
    total_active_skus,
  };
}

export function getSkuReservationsAndBatches(godownId: string, sku: string) {
  const db = getDb();
  const cleanSku = sku.trim().toUpperCase();

  const holds = db
    .prepare(`
      SELECT b.id as booking_id, b.booking_number, b.status, b.created_at,
             COALESCE(c.shop_name, u.name) as buyer_name, u.phone as buyer_phone,
             bi.qty, bi.sales_unit_snapshot as sales_unit
      FROM booking_items bi
      JOIN bookings b ON bi.booking_id = b.id
      JOIN products p ON bi.product_id = p.id
      JOIN users u ON b.customer_id = u.id
      LEFT JOIN customers c ON c.user_id = u.id
      WHERE b.location_id = ?
        AND UPPER(p.sku) = ?
        AND b.status IN ('PENDING', 'ACCEPTED', 'PREPARING', 'PACKED', 'VEHICLE_ASSIGNED', 'OUT_FOR_DELIVERY', 'CANCELLATION_REQUESTED')
      ORDER BY b.created_at DESC
    `)
    .all(godownId, cleanSku) as any[];

  const batches = db
    .prepare(`
      SELECT id, batch_no, expiry_date, qty, note, created_at
      FROM inventory_batches
      WHERE godown_id = ? AND UPPER(sku) = ? AND qty > 0
      ORDER BY CASE WHEN expiry_date IS NULL THEN 1 ELSE 0 END, expiry_date ASC, created_at ASC
    `)
    .all(godownId, cleanSku) as any[];

  return {
    sku: cleanSku,
    godownId,
    holds: holds.map((h) => ({
      bookingId: h.booking_id,
      bookingNumber: h.booking_number,
      status: h.status,
      buyerName: h.buyer_name,
      buyerPhone: h.buyer_phone,
      qty: h.qty,
      salesUnit: h.sales_unit,
      createdAt: h.created_at,
      // Demo reservation TTL: 24h from creation when PENDING
      holdExpiresAt:
        h.status === 'PENDING'
          ? new Date(new Date(h.created_at.replace(' ', 'T') + 'Z').getTime() + 24 * 3600 * 1000).toISOString()
          : null,
    })),
    batches: batches.map((b) => ({
      id: b.id,
      batchNo: b.batch_no,
      expiryDate: b.expiry_date,
      qty: b.qty,
      note: b.note,
      createdAt: b.created_at,
    })),
  };
}

export function updateInventorySkuDetails(input: {
  godownId: string;
  sku: string;
  productName?: string;
  categoryId?: string;
  salesUnit?: string;
  unitWeightKg?: number;
  godownRatePaise?: number;
  reorderLevel?: number;
  reason?: string;
  actorId: string;
  actorRole: UserRole;
}) {
  const db = getDb();
  const cleanSku = input.sku.trim().toUpperCase();

  db.transaction(() => {
    const row = db
      .prepare(`
        SELECT gp.*, p.sku, p.name as product_name, p.category_id, i.id as inv_id, i.available_qty, i.reserved_qty, i.low_stock_threshold
        FROM godown_products gp
        JOIN products p ON gp.product_id = p.id
        JOIN inventory i ON i.godown_product_id = gp.id
        WHERE gp.location_id = ? AND UPPER(p.sku) = ? AND COALESCE(gp.is_archived, 0) = 0
      `)
      .get(input.godownId, cleanSku) as any;

    if (!row) {
      throw new AppError(404, `SKU ${cleanSku} not found in godown`);
    }

    if (input.godownRatePaise !== undefined && !(input.godownRatePaise > 0)) {
      throw new AppError(400, 'Godown rate must be greater than 0');
    }
    if (input.unitWeightKg !== undefined && !(input.unitWeightKg > 0)) {
      throw new AppError(400, 'Unit weight must be greater than 0');
    }
    if (input.reorderLevel !== undefined && input.reorderLevel < 0) {
      throw new AppError(400, 'Reorder level cannot be negative');
    }

    if (input.actorRole === 'SUPER_ADMIN' && (input.productName || input.categoryId)) {
      const refCount = db
        .prepare('SELECT COUNT(*) as cnt FROM godown_products WHERE product_id = ?')
        .get(row.product_id) as { cnt: number };
      if (refCount.cnt <= 1) {
        db.prepare(`UPDATE products SET name = COALESCE(?, name), category_id = COALESCE(?, category_id), updated_at = datetime('now') WHERE id = ?`).run(
          input.productName?.trim() || null,
          input.categoryId || null,
          row.product_id
        );
      }
    }

    const nextSalesUnit = input.salesUnit ? normalizeSalesUnit(input.salesUnit) || input.salesUnit.trim() : row.sales_unit;
    const nextConvMillis = input.unitWeightKg
      ? Math.round(input.unitWeightKg * 1000)
      : row.conversion_factor_millis;
    const nextRatePaise = input.godownRatePaise ?? row.rate_paise;
    const nextReorder = input.reorderLevel ?? row.low_stock_threshold;

    db.prepare(`
      UPDATE godown_products
      SET sales_unit = ?, conversion_factor_millis = ?, rate_paise = ?,
          shipping_weight_grams = ?, updated_at = datetime('now')
      WHERE id = ? AND location_id = ?
    `).run(nextSalesUnit, nextConvMillis, nextRatePaise, nextConvMillis, row.id, input.godownId);

    if (input.reorderLevel !== undefined) {
      db.prepare(`UPDATE inventory SET low_stock_threshold = ?, updated_at = datetime('now') WHERE id = ?`).run(
        nextReorder,
        row.inv_id
      );
    }

    const rateChanged = nextRatePaise !== row.rate_paise || nextConvMillis !== row.conversion_factor_millis;
    if (rateChanged) {
      db.prepare(`
        INSERT INTO rate_history (
          id, godown_product_id, location_id, product_id,
          previous_rate_paise, new_rate_paise, previous_conversion_millis, new_conversion_millis,
          actor_id, reason
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        uuidv4(),
        row.id,
        input.godownId,
        row.product_id,
        row.rate_paise,
        nextRatePaise,
        row.conversion_factor_millis,
        nextConvMillis,
        input.actorId,
        input.reason?.trim() || 'Inline rate / unit update'
      );
    }

    db.prepare(`
      INSERT INTO stock_movements (
        id, godown_id, sku, product_id, godown_product_id, ref_type, ref_id,
        change_qty, before_qty, after_qty, reason, note, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, NULL, 0, ?, ?, ?, ?, ?)
    `).run(
      uuidv4(),
      input.godownId,
      row.sku,
      row.product_id,
      row.id,
      rateChanged ? 'RATE_CHANGE' : 'PRODUCT_EDIT',
      row.available_qty,
      row.available_qty,
      input.reason?.trim() || (rateChanged ? `Rate updated to ₹${(nextRatePaise / 100).toFixed(2)}` : 'Product details updated'),
      null,
      input.actorId
    );

    recordAudit({
      actorId: input.actorId,
      actorRole: input.actorRole,
      locationId: input.godownId,
      action: rateChanged ? 'GODOWN_RATE_UPDATED' : 'PRODUCT_DETAILS_UPDATED',
      entityType: 'GODOWN_PRODUCT',
      entityId: row.id,
      details: {
        sku: row.sku,
        previousRatePaise: row.rate_paise,
        newRatePaise: nextRatePaise,
        salesUnit: nextSalesUnit,
        unitWeightKg: nextConvMillis / 1000,
      },
    });
  })();

  sseHub.broadcast({ type: 'RATE_UPDATED', locationId: input.godownId, timestamp: new Date().toISOString() });
  sseHub.broadcast({ type: 'PRODUCT_UPDATED', locationId: input.godownId, timestamp: new Date().toISOString() });
}

export function adjustInventoryByMode(input: {
  godownId: string;
  sku: string;
  mode: 'add' | 'remove' | 'set_exact';
  quantity: number;
  unitMode?: 'base' | 'pack';
  reason: string;
  note?: string;
  batchNo?: string;
  expiryDate?: string;
  refType?: 'MANUAL_ADJUST' | 'GRN';
  actorId: string;
  actorRole: UserRole;
}) {
  const db = getDb();
  const cleanSku = input.sku.trim().toUpperCase();

  if (!Number.isFinite(input.quantity) || input.quantity < 0) {
    throw new AppError(400, 'Quantity must be a non-negative number');
  }
  if ((input.mode === 'add' || input.mode === 'remove') && input.quantity <= 0) {
    throw new AppError(400, 'Quantity must be greater than 0');
  }

  let result: any;

  db.transaction(() => {
    const row = db
      .prepare(`
        SELECT gp.id as gp_id, gp.sales_unit, p.id as product_id, p.sku, p.is_loose, p.pack_size_milli,
               i.id as inv_id, i.available_qty, i.reserved_qty, i.available_qty_milli, i.reserved_qty_milli
        FROM godown_products gp
        JOIN products p ON gp.product_id = p.id
        JOIN inventory i ON i.godown_product_id = gp.id
        WHERE gp.location_id = ? AND UPPER(p.sku) = ? AND COALESCE(gp.is_archived, 0) = 0
      `)
      .get(input.godownId, cleanSku) as any;

    if (!row) {
      throw new AppError(404, `SKU ${cleanSku} not found in this godown`);
    }

    const isLoose = row.is_loose === 1;
    if (!isLoose && !Number.isInteger(input.quantity)) {
      throw new AppError(400, 'Quantity must be a non-negative whole number for packaged SKUs');
    }

    let delta = 0;
    let nextAvailable = row.available_qty;
    let deltaMilli = 0;
    let nextAvailMilli = Number(row.available_qty_milli ?? row.available_qty * 1000);
    const currAvailMilli = Number(row.available_qty_milli ?? row.available_qty * 1000);
    const currResMilli = Number(row.reserved_qty_milli ?? row.reserved_qty * 1000);

    if (isLoose) {
      let qtyMilli = 0;
      if (input.unitMode === 'pack') {
        if (!Number.isInteger(input.quantity)) {
          throw new AppError(400, 'Pack count must be a whole number');
        }
        qtyMilli = input.quantity * Number(row.pack_size_milli || 1000);
      } else {
        qtyMilli = Math.round(input.quantity * 1000);
      }

      if (input.mode === 'add') {
        deltaMilli = qtyMilli;
        nextAvailMilli = currAvailMilli + qtyMilli;
      } else if (input.mode === 'remove') {
        if (qtyMilli > currAvailMilli) {
          throw new AppError(400, `Cannot remove ${(qtyMilli / 1000).toFixed(3)} ${row.sales_unit}; only ${(currAvailMilli / 1000).toFixed(3)} available`);
        }
        deltaMilli = -qtyMilli;
        nextAvailMilli = currAvailMilli - qtyMilli;
      } else {
        if (qtyMilli < currResMilli) {
          throw new AppError(409, `Physical count (${(qtyMilli / 1000).toFixed(3)}) cannot be less than reserved stock (${(currResMilli / 1000).toFixed(3)})`);
        }
        nextAvailMilli = qtyMilli - currResMilli;
        deltaMilli = nextAvailMilli - currAvailMilli;
      }

      nextAvailable = Math.floor(nextAvailMilli / 1000);
      delta = nextAvailable - row.available_qty;
    } else {
      const qty = Math.trunc(input.quantity);
      if (input.mode === 'add') {
        delta = qty;
        nextAvailable = row.available_qty + qty;
      } else if (input.mode === 'remove') {
        if (qty > row.available_qty) {
          throw new AppError(400, `Cannot remove ${qty} ${row.sales_unit}(s); only ${row.available_qty} available`);
        }
        delta = -qty;
        nextAvailable = row.available_qty - qty;
      } else {
        if (qty < row.reserved_qty) {
          throw new AppError(
            409,
            `Physical count (${qty}) cannot be less than reserved stock (${row.reserved_qty})`
          );
        }
        const nextAvail = qty - row.reserved_qty;
        delta = nextAvail - row.available_qty;
        nextAvailable = nextAvail;
      }
      deltaMilli = delta * 1000;
      nextAvailMilli = nextAvailable * 1000;
    }

    db.prepare(`UPDATE inventory SET available_qty = ?, available_qty_milli = ?, updated_at = datetime('now') WHERE id = ?`).run(
      nextAvailable,
      nextAvailMilli,
      row.inv_id
    );

    const refType =
      input.refType ||
      (input.reason.toLowerCase().includes('purchase') || input.reason.toLowerCase().includes('supplier')
        ? 'GRN'
        : 'MANUAL_ADJUST');

    db.prepare(`
      INSERT INTO stock_ledger (
        id, location_id, godown_product_id, product_id, change_type,
        delta_available_qty, delta_reserved_qty, after_available_qty, after_reserved_qty,
        qty_delta_milli, after_available_qty_milli, after_reserved_qty_milli,
        reference_id, reason, actor_id
      ) VALUES (?, ?, ?, ?, 'ADJUSTMENT', ?, 0, ?, ?, ?, ?, ?, NULL, ?, ?)
    `).run(
      uuidv4(),
      input.godownId,
      row.gp_id,
      row.product_id,
      delta,
      nextAvailable,
      row.reserved_qty,
      deltaMilli,
      nextAvailMilli,
      currResMilli,
      input.note ? `${input.reason} — ${input.note}` : input.reason,
      input.actorId
    );

    if (delta !== 0) {
      syncWarehouseStockFromHubEvent(db, {
        hubId: input.godownId,
        productId: row.product_id,
        deltaMilli: delta * 1000,
        eventType: 'QUICK_OUT',
        refType: 'CLEAR_STOCK',
        note: input.reason,
        actorId: input.actorId,
      });
    }

    db.prepare(`
      INSERT INTO stock_movements (
        id, godown_id, sku, product_id, godown_product_id, ref_type, ref_id,
        change_qty, before_qty, after_qty, reason, note, batch_no, expiry_date, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      uuidv4(),
      input.godownId,
      row.sku,
      row.product_id,
      row.gp_id,
      refType,
      delta,
      row.available_qty,
      nextAvailable,
      input.reason,
      input.note?.trim() || null,
      input.batchNo?.trim() || null,
      input.expiryDate?.trim() || null,
      input.actorId
    );

    if (input.mode === 'add' && input.batchNo?.trim()) {
      db.prepare(`
        INSERT INTO inventory_batches (id, godown_id, product_id, sku, batch_no, expiry_date, qty, note, created_by)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        uuidv4(),
        input.godownId,
        row.product_id,
        row.sku,
        input.batchNo.trim(),
        input.expiryDate?.trim() || null,
        delta,
        input.note?.trim() || input.reason,
        input.actorId
      );
    }

    recordAudit({
      actorId: input.actorId,
      actorRole: input.actorRole,
      locationId: input.godownId,
      action: 'STOCK_ADJUSTED',
      entityType: 'INVENTORY',
      entityId: row.inv_id,
      details: {
        sku: row.sku,
        mode: input.mode,
        delta,
        beforeAvailable: row.available_qty,
        afterAvailable: nextAvailable,
        reason: input.reason,
      },
    });

    result = { sku: row.sku, beforeAvailable: row.available_qty, afterAvailable: nextAvailable, delta };
  })();

  sseHub.broadcast({ type: 'STOCK_UPDATED', locationId: input.godownId, timestamp: new Date().toISOString() });
  return result;
}

export function clearSingleSkuStock(input: {
  godownId: string;
  sku: string;
  reason: string;
  note?: string;
  actorId: string;
  actorRole: UserRole;
}) {
  const db = getDb();
  const cleanSku = input.sku.trim().toUpperCase();

  let cleared: any;
  db.transaction(() => {
    const row = db
      .prepare(`
        SELECT gp.id as gp_id, p.id as product_id, p.sku, i.id as inv_id, i.available_qty, i.reserved_qty
        FROM godown_products gp
        JOIN products p ON gp.product_id = p.id
        JOIN inventory i ON i.godown_product_id = gp.id
        WHERE gp.location_id = ? AND UPPER(p.sku) = ? AND COALESCE(gp.is_archived, 0) = 0
      `)
      .get(input.godownId, cleanSku) as any;

    if (!row) throw new AppError(404, `SKU ${cleanSku} not found`);

    const delta = -row.available_qty;
    db.prepare(`UPDATE inventory SET available_qty = 0, updated_at = datetime('now') WHERE id = ?`).run(row.inv_id);

    db.prepare(`
      INSERT INTO stock_ledger (
        id, location_id, godown_product_id, product_id, change_type,
        delta_available_qty, delta_reserved_qty, after_available_qty, after_reserved_qty,
        reference_id, reason, actor_id
      ) VALUES (?, ?, ?, ?, 'ADJUSTMENT', ?, 0, 0, ?, NULL, ?, ?)
    `).run(
      uuidv4(),
      input.godownId,
      row.gp_id,
      row.product_id,
      delta,
      row.reserved_qty,
      input.note ? `${input.reason} — ${input.note}` : input.reason,
      input.actorId
    );

    if (delta !== 0) {
      syncWarehouseStockFromHubEvent(db, {
        hubId: input.godownId,
        productId: row.product_id,
        deltaMilli: delta * 1000,
        eventType: 'QUICK_OUT',
        refType: 'CLEAR_STOCK',
        note: input.reason,
        actorId: input.actorId,
      });
    }

    db.prepare(`
      INSERT INTO stock_movements (
        id, godown_id, sku, product_id, godown_product_id, ref_type, ref_id,
        change_qty, before_qty, after_qty, reason, note, created_by
      ) VALUES (?, ?, ?, ?, ?, 'CLEAR_STOCK', NULL, ?, ?, 0, ?, ?, ?)
    `).run(
      uuidv4(),
      input.godownId,
      row.sku,
      row.product_id,
      row.gp_id,
      delta,
      row.available_qty,
      input.reason,
      input.note?.trim() || null,
      input.actorId
    );

    cleared = { sku: row.sku, beforeAvailable: row.available_qty, afterAvailable: 0 };
  })();

  sseHub.broadcast({ type: 'STOCK_UPDATED', locationId: input.godownId, timestamp: new Date().toISOString() });
  return cleared;
}

export function softDeleteGodownSku(input: {
  godownId: string;
  sku: string;
  actorId: string;
}) {
  const db = getDb();
  const cleanSku = input.sku.trim().toUpperCase();

  db.transaction(() => {
    const row = db
      .prepare(`
        SELECT gp.id as gp_id, gp.sales_unit, p.id as product_id, p.sku, i.reserved_qty
        FROM godown_products gp
        JOIN products p ON gp.product_id = p.id
        JOIN inventory i ON i.godown_product_id = gp.id
        WHERE gp.location_id = ? AND UPPER(p.sku) = ? AND COALESCE(gp.is_archived, 0) = 0
      `)
      .get(input.godownId, cleanSku) as any;

    if (!row) throw new AppError(404, `SKU ${cleanSku} not found`);
    if (row.reserved_qty > 0) {
      throw new AppError(
        409,
        `Cannot delete ${row.sku} — ${row.reserved_qty} ${row.sales_unit} is reserved for an active order. Fulfill or cancel that order first.`
      );
    }

    db.prepare(`
      UPDATE godown_products
      SET is_archived = 1, is_enabled = 0, deleted_at = datetime('now'), deleted_by = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(input.actorId, row.gp_id);

    recordAudit({
      actorId: input.actorId,
      actorRole: 'SUPER_ADMIN',
      locationId: input.godownId,
      action: 'GODOWN_PRODUCT_ARCHIVED',
      entityType: 'GODOWN_PRODUCT',
      entityId: row.gp_id,
      details: { sku: row.sku },
    });
  })();

  sseHub.broadcast({ type: 'PRODUCT_UPDATED', locationId: input.godownId, timestamp: new Date().toISOString() });
  return { ok: true, sku: cleanSku };
}

export function restoreGodownSku(input: { godownId: string; sku: string; actorId: string }) {
  const db = getDb();
  const cleanSku = input.sku.trim().toUpperCase();

  db.transaction(() => {
    const row = db
      .prepare(`
        SELECT gp.id as gp_id, p.sku
        FROM godown_products gp
        JOIN products p ON gp.product_id = p.id
        WHERE gp.location_id = ? AND UPPER(p.sku) = ? AND COALESCE(gp.is_archived, 0) = 1
      `)
      .get(input.godownId, cleanSku) as any;

    if (!row) throw new AppError(404, `Archived SKU ${cleanSku} not found`);

    db.prepare(`
      UPDATE godown_products
      SET is_archived = 0, is_enabled = 1, deleted_at = NULL, deleted_by = NULL, updated_at = datetime('now')
      WHERE id = ?
    `).run(row.gp_id);
  })();

  sseHub.broadcast({ type: 'PRODUCT_UPDATED', locationId: input.godownId, timestamp: new Date().toISOString() });
  return { ok: true, sku: cleanSku };
}

export function clearWholeGodownTable(input: {
  godownId: string;
  mode: 'stock_only' | 'archive_products';
  confirmText: string;
  reason: string;
  note?: string;
  actorId: string;
  actorRole?: UserRole;
}) {
  const db = getDb();
  let summary: { clearedCount: number; skippedSkus: string[]; mode: string; batchRef: string } = {
    clearedCount: 0,
    skippedSkus: [],
    mode: input.mode,
    batchRef: '',
  };

  db.transaction(() => {
    const loc = db.prepare('SELECT id, name, code FROM locations WHERE id = ?').get(input.godownId) as
      | { id: string; name: string; code: string }
      | undefined;
    if (!loc) throw new AppError(404, 'Godown not found');

    const normalizedConfirm = input.confirmText.trim().toUpperCase();
    const validPhrases =
      input.mode === 'stock_only'
        ? [`CLEAR ${loc.code.toUpperCase()} STOCK`, `CLEAR ${loc.name.toUpperCase()}`]
        : [`DELETE ${loc.code.toUpperCase()} INVENTORY`, `CLEAR ${loc.name.toUpperCase()}`];

    if (!validPhrases.includes(normalizedConfirm)) {
      throw new AppError(400, `Confirmation phrase must match "${validPhrases[0]}"`);
    }

    const rows = db
      .prepare(`
        SELECT gp.id as gp_id, p.id as product_id, p.sku, i.id as inv_id, i.available_qty, i.reserved_qty
        FROM godown_products gp
        JOIN products p ON gp.product_id = p.id
        JOIN inventory i ON i.godown_product_id = gp.id
        WHERE gp.location_id = ? AND COALESCE(gp.is_archived, 0) = 0
      `)
      .all(input.godownId) as any[];

    const batchRef = `CLR-${Date.now().toString().slice(-6)}`;
    summary.batchRef = batchRef;

    for (const r of rows) {
      if (input.mode === 'stock_only') {
        if (r.available_qty !== 0) {
          db.prepare(`UPDATE inventory SET available_qty = 0, updated_at = datetime('now') WHERE id = ?`).run(r.inv_id);
          db.prepare(`
            INSERT INTO stock_movements (
              id, godown_id, sku, product_id, godown_product_id, ref_type, ref_id,
              change_qty, before_qty, after_qty, reason, note, created_by
            ) VALUES (?, ?, ?, ?, ?, 'BULK_CLEAR', ?, ?, ?, 0, ?, ?, ?)
          `).run(
            uuidv4(),
            input.godownId,
            r.sku,
            r.product_id,
            r.gp_id,
            batchRef,
            -r.available_qty,
            r.available_qty,
            input.reason,
            input.note?.trim() || null,
            input.actorId
          );
          summary.clearedCount++;
        }
      } else {
        if (r.reserved_qty > 0) {
          summary.skippedSkus.push(r.sku);
        } else {
          db.prepare(`
            UPDATE godown_products
            SET is_archived = 1, is_enabled = 0, deleted_at = datetime('now'), deleted_by = ?, updated_at = datetime('now')
            WHERE id = ?
          `).run(input.actorId, r.gp_id);
          db.prepare(`
            INSERT INTO stock_movements (
              id, godown_id, sku, product_id, godown_product_id, ref_type, ref_id,
              change_qty, before_qty, after_qty, reason, note, created_by
            ) VALUES (?, ?, ?, ?, ?, 'BULK_CLEAR', ?, ?, ?, 0, ?, ?, ?)
          `).run(
            uuidv4(),
            input.godownId,
            r.sku,
            r.product_id,
            r.gp_id,
            batchRef,
            -r.available_qty,
            r.available_qty,
            input.reason,
            input.note?.trim() || 'Archived hub catalog',
            input.actorId
          );
          summary.clearedCount++;
        }
      }
    }

    recordAudit({
      actorId: input.actorId,
      actorRole: input.actorRole || 'LOCATION_ADMIN',
      locationId: input.godownId,
      action: 'BULK_CLEAR_GODOWN',
      entityType: 'INVENTORY',
      entityId: batchRef,
      details: summary,
    });
  })();

  sseHub.broadcast({ type: 'STOCK_UPDATED', locationId: input.godownId, timestamp: new Date().toISOString() });
  sseHub.broadcast({ type: 'PRODUCT_UPDATED', locationId: input.godownId, timestamp: new Date().toISOString() });
  return summary;
}

export function listStockMovements(filters: {
  godownId: string;
  sku?: string;
  refId?: string;
  type?: string;
  dateFrom?: string;
  dateTo?: string;
  limit?: number;
}) {
  const db = getDb();
  const conditions: string[] = ['sm.godown_id = ?'];
  const params: any[] = [filters.godownId];

  if (filters.sku?.trim()) {
    conditions.push('UPPER(sm.sku) = ?');
    params.push(filters.sku.trim().toUpperCase());
  }
  if (filters.refId?.trim()) {
    conditions.push('sm.ref_id = ?');
    params.push(filters.refId.trim());
  }
  if (filters.type?.trim()) {
    conditions.push('sm.ref_type = ?');
    params.push(filters.type.trim());
  }
  if (filters.dateFrom?.trim()) {
    conditions.push('sm.created_at >= ?');
    params.push(filters.dateFrom.trim());
  }
  if (filters.dateTo?.trim()) {
    conditions.push('sm.created_at <= ?');
    params.push(filters.dateTo.trim() + ' 23:59:59');
  }

  const limit = Math.min(Math.max(filters.limit || 150, 1), 500);
  params.push(limit);

  const smRows = db
    .prepare(`
      SELECT sm.*, p.name as product_name, gp.sales_unit, u.name as actor_name
      FROM stock_movements sm
      JOIN products p ON sm.product_id = p.id
      JOIN godown_products gp ON sm.godown_product_id = gp.id
      JOIN users u ON sm.created_by = u.id
      WHERE ${conditions.join(' AND ')}
      ORDER BY sm.created_at DESC, sm.rowid DESC
      LIMIT ?
    `)
    .all(...params) as any[];

  if (smRows.length > 0 || filters.refId || filters.type) {
    return smRows.map((r) => ({
      id: r.id,
      godownId: r.godown_id,
      sku: r.sku,
      productName: r.product_name,
      salesUnit: r.sales_unit,
      refType: r.ref_type,
      refId: r.ref_id,
      changeQty: r.change_qty,
      beforeQty: r.before_qty,
      afterQty: r.after_qty,
      reason: r.reason,
      note: r.note,
      batchNo: r.batch_no,
      expiryDate: r.expiry_date,
      actorName: r.actor_name,
      createdAt: r.created_at,
    }));
  }

  // Fallback to legacy stock_ledger if no stock_movements recorded yet
  const slRows = db
    .prepare(`
      SELECT sl.*, p.name as product_name, p.sku, gp.sales_unit, u.name as actor_name
      FROM stock_ledger sl
      JOIN products p ON sl.product_id = p.id
      JOIN godown_products gp ON sl.godown_product_id = gp.id
      JOIN users u ON sl.actor_id = u.id
      WHERE sl.location_id = ?
      ORDER BY sl.created_at DESC, sl.rowid DESC
      LIMIT ?
    `)
    .all(filters.godownId, limit) as any[];

  return slRows.map((r) => ({
    id: r.id,
    godownId: r.location_id,
    sku: r.sku,
    productName: r.product_name,
    salesUnit: r.sales_unit,
    refType: r.change_type,
    refId: r.reference_id,
    changeQty: r.delta_available_qty,
    beforeQty: r.after_available_qty - r.delta_available_qty,
    afterQty: r.after_available_qty,
    reason: r.reason || r.change_type,
    note: null,
    batchNo: null,
    expiryDate: null,
    actorName: r.actor_name,
    createdAt: r.created_at,
  }));
}

export async function exportGodownInventoryFile(godownId: string, format: 'xlsx' | 'csv' | 'template') {
  const items = format === 'template' ? [] : getInventoryList({ godownId });

  if (format === 'csv') {
    const headers = [
      'sku',
      'product_name',
      'category',
      'sales_unit',
      'unit_weight_kg',
      'godown_rate',
      'available_qty',
      'reserved_qty',
      'reorder_level',
    ];
    const esc = (v: string | number) => `"${String(v ?? '').replace(/"/g, '""')}"`;
    const lines = [
      headers.join(','),
      ...items.map((it) =>
        [
          it.sku,
          it.name,
          it.categoryName,
          it.salesUnit,
          it.unitWeightKg,
          (it.ratePaise / 100).toFixed(2),
          it.availableSalesQty,
          it.reservedSalesQty,
          it.lowStockThreshold,
        ]
          .map(esc)
          .join(',')
      ),
    ];
    return {
      filename: `godown-inventory-${godownId}.csv`,
      mimeType: 'text/csv; charset=utf-8',
      buffer: Buffer.from('\uFEFF' + lines.join('\r\n'), 'utf8'),
    };
  }

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(format === 'template' ? 'Inventory Template' : 'Godown Inventory');
  ws.columns = [
    { header: 'sku', key: 'sku', width: 14 },
    { header: 'product_name', key: 'product_name', width: 32 },
    { header: 'category', key: 'category', width: 22 },
    { header: 'sales_unit', key: 'sales_unit', width: 12 },
    { header: 'unit_weight_kg', key: 'unit_weight_kg', width: 15 },
    { header: 'godown_rate', key: 'godown_rate', width: 14 },
    { header: 'quantity', key: 'quantity', width: 12 },
    { header: 'reorder_level', key: 'reorder_level', width: 14 },
    { header: 'batch_no', key: 'batch_no', width: 14 },
    { header: 'expiry_date', key: 'expiry_date', width: 14 },
    { header: 'note', key: 'note', width: 24 },
  ];

  ws.getRow(1).font = { bold: true };

  if (format === 'template') {
    ws.addRow({
      sku: 'PUL-099',
      product_name: 'Toor Dal Premium (Example)',
      category: 'Pulses & Dal',
      sales_unit: 'Bag',
      unit_weight_kg: 25,
      godown_rate: 2950,
      quantity: 50,
      reorder_level: 15,
      batch_no: 'B-2026-01',
      expiry_date: '2027-06-30',
      note: 'Opening stock sample row',
    });
  } else {
    for (const it of items) {
      ws.addRow({
        sku: it.sku,
        product_name: it.name,
        category: it.categoryName,
        sales_unit: it.salesUnit,
        unit_weight_kg: it.unitWeightKg,
        godown_rate: Number((it.ratePaise / 100).toFixed(2)),
        quantity: it.availableSalesQty,
        reorder_level: it.lowStockThreshold,
        batch_no: '',
        expiry_date: '',
        note: `Reserved: ${it.reservedSalesQty}`,
      });
    }
  }

  const arrBuf = await wb.xlsx.writeBuffer();
  return {
    filename: format === 'template' ? 'godown-import-template.xlsx' : `godown-inventory-${godownId}.xlsx`,
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from(arrBuf),
  };
}

// ---------- 4-Step Import Preview & Transactional Commit ----------

export interface ParsedPreviewRow {
  rowNumber: number;
  sku: string;
  productName: string;
  categoryName: string;
  salesUnit: string;
  unitWeightKg: number | null;
  godownRateRupees: number | null;
  quantity: number | null;
  reorderLevel: number | null;
  batchNo: string | null;
  expiryDate: string | null;
  note: string | null;
  action: 'NEW' | 'UPDATE' | 'ERROR';
  diffSummary: string;
  error: string | null;
}

interface PreviewSession {
  token: string;
  godownId: string;
  mode: ImportMode;
  filename: string;
  fileHash: string;
  rows: ParsedPreviewRow[];
  createdAt: number;
}

const previewStore = new Map<string, PreviewSession>();

const HEADER_ALIASES: Record<string, string> = {
  sku: 'sku',
  'item code': 'sku',
  'sku code': 'sku',
  code: 'sku',
  product_name: 'product_name',
  'product name': 'product_name',
  product: 'product_name',
  name: 'product_name',
  category: 'category',
  'category name': 'category',
  sales_unit: 'sales_unit',
  'sales unit': 'sales_unit',
  unit: 'sales_unit',
  unit_weight_kg: 'unit_weight_kg',
  'unit weight': 'unit_weight_kg',
  'weight (kg)': 'unit_weight_kg',
  weight: 'unit_weight_kg',
  godown_rate: 'godown_rate',
  'godown rate': 'godown_rate',
  rate: 'godown_rate',
  price: 'godown_rate',
  quantity: 'quantity',
  qty: 'quantity',
  available: 'quantity',
  available_qty: 'quantity',
  stock: 'quantity',
  reorder_level: 'reorder_level',
  'reorder level': 'reorder_level',
  'low stock': 'reorder_level',
  batch_no: 'batch_no',
  batch: 'batch_no',
  expiry_date: 'expiry_date',
  expiry: 'expiry_date',
  note: 'note',
  notes: 'note',
};

function autoMapHeaders(headers: string[], overrideMapping?: Record<string, string>): Record<string, string> {
  const mapped: Record<string, string> = {};
  for (const h of headers) {
    const clean = h.replace(/\uFEFF/g, '').trim();
    const lower = clean.toLowerCase();
    if (overrideMapping && overrideMapping[clean]) {
      mapped[clean] = overrideMapping[clean];
    } else if (HEADER_ALIASES[lower]) {
      mapped[clean] = HEADER_ALIASES[lower];
    }
  }
  return mapped;
}

export async function previewInventoryImport(input: {
  godownId: string;
  mode: ImportMode;
  filename: string;
  buffer: Buffer;
  sheetName?: string;
  columnMapping?: Record<string, string>;
}) {
  const fileHash = crypto.createHash('sha256').update(input.buffer).digest('hex');
  const ext = input.filename.toLowerCase().split('.').pop() || '';
  let sheetNames: string[] = [];
  let rawRecords: Record<string, unknown>[] = [];
  let detectedHeaders: string[] = [];

  if (ext === 'csv') {
    const text = input.buffer.toString('utf8').replace(/^\uFEFF/, '');
    const parsed = parseCsv(text, {
      columns: true,
      skip_empty_lines: true,
      trim: true,
      relax_column_count: true,
    }) as Record<string, unknown>[];
    rawRecords = parsed;
    if (parsed.length > 0) detectedHeaders = Object.keys(parsed[0]);
  } else {
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(input.buffer as any);
    sheetNames = wb.worksheets.map((w) => w.name);
    const ws = (input.sheetName ? wb.getWorksheet(input.sheetName) : wb.worksheets[0]) || wb.worksheets[0];
    if (!ws) throw new AppError(400, 'No worksheet found in Excel file');

    const headerRow = ws.getRow(1);
    const colIndexToHeader = new Map<number, string>();
    headerRow.eachCell((cell, colNumber) => {
      const h = String(unwrapExcelCell(cell.value) ?? '').trim();
      if (h) {
        colIndexToHeader.set(colNumber, h);
        detectedHeaders.push(h);
      }
    });

    ws.eachRow((row, rowNumber) => {
      if (rowNumber === 1) return;
      const obj: Record<string, unknown> = {};
      let hasAnyValue = false;
      colIndexToHeader.forEach((header, colNum) => {
        const val = unwrapExcelCell(row.getCell(colNum).value);
        if (val !== '' && val !== null && val !== undefined) hasAnyValue = true;
        obj[header] = val;
      });
      if (hasAnyValue) rawRecords.push(obj);
    });
  }

  if (rawRecords.length > 5000) {
    throw new AppError(400, 'Import capped at 5,000 rows per file');
  }

  const mapping = autoMapHeaders(detectedHeaders, input.columnMapping);
  const reverseMap: Record<string, string> = {};
  for (const [srcHeader, targetField] of Object.entries(mapping)) {
    if (targetField && targetField !== 'reserved') reverseMap[targetField] = srcHeader;
  }

  const db = getDb();
  const existingRows = db
    .prepare(`
      SELECT p.sku, p.name, gp.sales_unit, gp.conversion_factor_millis, gp.rate_paise,
             i.available_qty, i.reserved_qty, i.low_stock_threshold, COALESCE(i.damaged_quarantine_qty, 0) as damaged_quarantine_qty
      FROM godown_products gp
      JOIN products p ON gp.product_id = p.id
      JOIN inventory i ON i.godown_product_id = gp.id
      WHERE gp.location_id = ? AND COALESCE(gp.is_archived, 0) = 0
    `)
    .all(input.godownId) as any[];
  const existingBySku = new Map(existingRows.map((r) => [String(r.sku).toUpperCase(), r]));

  const seenSkuKeys = new Set<string>();
  const previewRows: ParsedPreviewRow[] = [];

  rawRecords.forEach((rec, i) => {
    const rowNumber = i + 2;
    const getVal = (field: string) => (reverseMap[field] ? rec[reverseMap[field]] : undefined);

    const rawSku = String(getVal('sku') ?? '').trim().toUpperCase();
    const productName = String(getVal('product_name') ?? '').trim();
    const categoryName = String(getVal('category') ?? '').trim() || 'Staples';
    const rawUnit = String(getVal('sales_unit') ?? '').trim() || 'Bag';
    const normalizedUnit = normalizeSalesUnit(rawUnit);
    const unitWeightKg = parseNumberLoose(getVal('unit_weight_kg'));
    const godownRateRupees = parseNumberLoose(getVal('godown_rate'));
    const quantityRaw = parseNumberLoose(getVal('quantity'));
    const quantity = quantityRaw !== null ? Math.trunc(quantityRaw) : null;
    const reorderRaw = parseNumberLoose(getVal('reorder_level'));
    const reorderLevel = reorderRaw !== null ? Math.trunc(reorderRaw) : null;
    const batchNo = getVal('batch_no') !== undefined && String(getVal('batch_no')).trim()
      ? String(getVal('batch_no')).trim()
      : null;
    const expiryDate = parseExcelDate(getVal('expiry_date'));
    const note = getVal('note') !== undefined && String(getVal('note')).trim()
      ? String(getVal('note')).trim()
      : null;

    let error: string | null = null;
    if (!rawSku) error = 'SKU is required';

    const dupKey = input.mode === 'bulk_stock_in' && batchNo ? `${rawSku}::${batchNo}` : rawSku;
    if (!error && seenSkuKeys.has(dupKey)) {
      error = `Duplicate SKU ${rawSku} in file`;
    }
    if (rawSku) seenSkuKeys.add(dupKey);

    const existing = existingBySku.get(rawSku);

    if (!error && input.mode === 'catalog_upsert') {
      if (!existing && !productName) error = 'product_name is required for new SKU';
      if (!normalizedUnit) error = `Unsupported sales_unit "${rawUnit}"`;
      if (unitWeightKg !== null && !(unitWeightKg > 0)) error = 'unit_weight_kg must be > 0';
      if (godownRateRupees !== null && !(godownRateRupees > 0)) error = 'godown_rate must be > 0';
      if (!existing && (godownRateRupees === null || unitWeightKg === null)) {
        error = 'New SKU requires unit_weight_kg and godown_rate > 0';
      }
    } else if (!error && (input.mode === 'bulk_stock_in' || input.mode === 'set_physical_count')) {
      if (!existing) {
        error = `SKU ${rawSku} does not exist in this godown`;
      } else if (quantity === null || quantity < 0) {
        error = 'quantity must be an integer >= 0';
      } else if (input.mode === 'set_physical_count' && quantity < existing.reserved_qty) {
        error = `Count ${quantity} is below reserved ${existing.reserved_qty}`;
      }
    }

    let action: 'NEW' | 'UPDATE' | 'ERROR' = error ? 'ERROR' : existing ? 'UPDATE' : 'NEW';
    let diffSummary = '—';
    if (!error) {
      if (input.mode === 'catalog_upsert') {
        if (!existing) {
          diffSummary = `New SKU · ${normalizedUnit} (${unitWeightKg} kg) · ₹${godownRateRupees?.toFixed(2)}`;
        } else {
          const oldRate = (existing.rate_paise / 100).toFixed(2);
          const newRate = godownRateRupees !== null ? godownRateRupees.toFixed(2) : oldRate;
          diffSummary = `Rate: ₹${oldRate} → ₹${newRate}`;
        }
      } else if (input.mode === 'bulk_stock_in' && existing && quantity !== null) {
        diffSummary = `${existing.available_qty} ${existing.sales_unit}s → ${existing.available_qty + quantity} ${existing.sales_unit}s (+${quantity})`;
      } else if (input.mode === 'set_physical_count' && existing && quantity !== null) {
        const targetAvail = quantity - existing.reserved_qty;
        diffSummary = `Avail: ${existing.available_qty} → ${targetAvail} (Physical: ${quantity})`;
      }
    }

    previewRows.push({
      rowNumber,
      sku: rawSku,
      productName: productName || existing?.name || '',
      categoryName,
      salesUnit: normalizedUnit || rawUnit,
      unitWeightKg,
      godownRateRupees,
      quantity,
      reorderLevel,
      batchNo,
      expiryDate,
      note,
      action,
      diffSummary,
      error,
    });
  });

  const previewToken = uuidv4();
  previewStore.set(previewToken, {
    token: previewToken,
    godownId: input.godownId,
    mode: input.mode,
    filename: input.filename,
    fileHash,
    rows: previewRows,
    createdAt: Date.now(),
  });

  const summary = {
    totalRows: previewRows.length,
    newSkus: previewRows.filter((r) => r.action === 'NEW').length,
    updates: previewRows.filter((r) => r.action === 'UPDATE').length,
    errors: previewRows.filter((r) => r.action === 'ERROR').length,
  };

  return {
    preview_token: previewToken,
    file_hash: fileHash,
    sheet_names: sheetNames,
    detected_headers: detectedHeaders,
    column_mapping: mapping,
    summary,
    rows: previewRows,
  };
}

export function commitInventoryImport(input: {
  previewToken: string;
  skipInvalid: boolean;
  idempotencyKey: string;
  actorId: string;
  actorRole: UserRole;
  scopedGodownId?: string | null;
}) {
  const db = getDb();

  const existingBatch = db
    .prepare('SELECT * FROM import_batches WHERE idempotency_key = ?')
    .get(input.idempotencyKey) as any;
  if (existingBatch) {
    return {
      batchId: existingBatch.batch_id,
      insertedCount: existingBatch.inserted_count,
      updatedCount: existingBatch.updated_count,
      failedCount: existingBatch.failed_count,
      idempotentReplay: true,
    };
  }

  const session = previewStore.get(input.previewToken);
  if (!session) {
    throw new AppError(404, 'Import preview session expired or not found; please re-preview file');
  }
  if (input.scopedGodownId && session.godownId !== input.scopedGodownId) {
    throw new AppError(403, 'Access denied: preview belongs to another godown');
  }

  const errorRows = session.rows.filter((r) => r.action === 'ERROR');
  if (errorRows.length > 0 && !input.skipInvalid) {
    throw new AppError(400, `Import has ${errorRows.length} invalid row(s). Fix them or choose Skip Invalid Rows.`);
  }

  const validRows = session.rows.filter((r) => r.action !== 'ERROR');
  const ymd = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const batchId = `IMP-${ymd}-${Math.floor(1000 + Math.random() * 9000)}`;

  let insertedCount = 0;
  let updatedCount = 0;

  db.transaction(() => {
    const categories = db.prepare('SELECT id, name FROM categories').all() as { id: string; name: string }[];
    const catByName = new Map(categories.map((c) => [c.name.toLowerCase(), c.id]));
    const fallbackCatId = categories[0]?.id || 'cat_pulses';

    for (const r of validRows) {
      if (session.mode === 'catalog_upsert') {
        const existingProd = db.prepare('SELECT id, base_unit FROM products WHERE UPPER(sku) = ?').get(r.sku) as
          | { id: string; base_unit: 'kg' | 'L' }
          | undefined;
        const catId = catByName.get(r.categoryName.toLowerCase()) || fallbackCatId;

        if (!existingProd) {
          const prodId = uuidv4();
          const gpId = uuidv4();
          const invId = uuidv4();
          const baseUnit: 'kg' | 'L' = r.salesUnit === 'Tin' || r.salesUnit === 'Bottle' ? 'L' : 'kg';
          const convMillis = Math.round((r.unitWeightKg || 25) * 1000);
          const ratePaise = Math.round((r.godownRateRupees || 0) * 100);

          db.prepare(`
            INSERT INTO products (id, sku, name, category_id, base_unit, description, image_key, is_active)
            VALUES (?, ?, ?, ?, ?, '', ?, 1)
          `).run(prodId, r.sku, r.productName, catId, baseUnit, baseUnit === 'L' ? 'oil' : 'staples');

          db.prepare(`
            INSERT INTO godown_products (
              id, location_id, product_id, sales_unit, base_unit, conversion_factor_millis,
              allow_fractional_sales_unit, min_order_qty, max_order_qty, shipping_weight_grams, rate_paise, is_enabled
            ) VALUES (?, ?, ?, ?, ?, ?, 0, 1, 500, ?, ?, 1)
          `).run(gpId, session.godownId, prodId, r.salesUnit, baseUnit, convMillis, convMillis, ratePaise);

          db.prepare(`
            INSERT INTO inventory (id, godown_product_id, location_id, product_id, available_qty, reserved_qty, low_stock_threshold)
            VALUES (?, ?, ?, ?, 0, 0, ?)
          `).run(invId, gpId, session.godownId, prodId, r.reorderLevel ?? 15);

          db.prepare(`
            INSERT INTO stock_movements (
              id, godown_id, sku, product_id, godown_product_id, ref_type, ref_id,
              change_qty, before_qty, after_qty, reason, note, created_by
            ) VALUES (?, ?, ?, ?, ?, 'IMPORT_BATCH', ?, 0, 0, 0, 'Catalog Upsert (New SKU)', ?, ?)
          `).run(uuidv4(), session.godownId, r.sku, prodId, gpId, batchId, r.note, input.actorId);

          insertedCount++;
        } else {
          if (r.productName) {
            db.prepare(`UPDATE products SET name = ?, category_id = ?, updated_at = datetime('now') WHERE id = ?`).run(
              r.productName,
              catId,
              existingProd.id
            );
          }
          const gp = db
            .prepare('SELECT id, rate_paise, conversion_factor_millis, sales_unit FROM godown_products WHERE location_id = ? AND product_id = ?')
            .get(session.godownId, existingProd.id) as any;

          if (gp) {
            const nextConv = r.unitWeightKg ? Math.round(r.unitWeightKg * 1000) : gp.conversion_factor_millis;
            const nextRate = r.godownRateRupees ? Math.round(r.godownRateRupees * 100) : gp.rate_paise;
            db.prepare(`
              UPDATE godown_products
              SET sales_unit = ?, conversion_factor_millis = ?, rate_paise = ?, shipping_weight_grams = ?, is_archived = 0, updated_at = datetime('now')
              WHERE id = ?
            `).run(r.salesUnit || gp.sales_unit, nextConv, nextRate, nextConv, gp.id);
            if (r.reorderLevel !== null) {
              db.prepare(`UPDATE inventory SET low_stock_threshold = ? WHERE godown_product_id = ?`).run(
                r.reorderLevel,
                gp.id
              );
            }
            updatedCount++;
          }
        }
      } else {
        // bulk_stock_in or set_physical_count
        const row = db
          .prepare(`
            SELECT gp.id as gp_id, p.id as product_id, p.sku, i.id as inv_id, i.available_qty, i.reserved_qty
            FROM godown_products gp
            JOIN products p ON gp.product_id = p.id
            JOIN inventory i ON i.godown_product_id = gp.id
            WHERE gp.location_id = ? AND UPPER(p.sku) = ? AND COALESCE(gp.is_archived, 0) = 0
          `)
          .get(session.godownId, r.sku) as any;

        if (!row || r.quantity === null) continue;

        let nextAvailable = row.available_qty;
        let delta = 0;

        if (session.mode === 'bulk_stock_in') {
          delta = r.quantity;
          nextAvailable = row.available_qty + r.quantity;
        } else {
          if (r.quantity < row.reserved_qty) {
            throw new AppError(409, `Row ${r.rowNumber}: count ${r.quantity} is below reserved ${row.reserved_qty}`);
          }
          nextAvailable = r.quantity - row.reserved_qty;
          delta = nextAvailable - row.available_qty;
        }

        db.prepare(`UPDATE inventory SET available_qty = ?, updated_at = datetime('now') WHERE id = ?`).run(
          nextAvailable,
          row.inv_id
        );

        db.prepare(`
          INSERT INTO stock_ledger (
            id, location_id, godown_product_id, product_id, change_type,
            delta_available_qty, delta_reserved_qty, after_available_qty, after_reserved_qty,
            reference_id, reason, actor_id
          ) VALUES (?, ?, ?, ?, 'ADJUSTMENT', ?, 0, ?, ?, ?, ?, ?)
        `).run(
          uuidv4(),
          session.godownId,
          row.gp_id,
          row.product_id,
          delta,
          nextAvailable,
          row.reserved_qty,
          batchId,
          session.mode === 'bulk_stock_in' ? 'Bulk Stock In (Import)' : 'Bulk Physical Count (Import)',
          input.actorId
        );

        db.prepare(`
          INSERT INTO stock_movements (
            id, godown_id, sku, product_id, godown_product_id, ref_type, ref_id,
            change_qty, before_qty, after_qty, reason, note, batch_no, expiry_date, created_by
          ) VALUES (?, ?, ?, ?, ?, 'IMPORT_BATCH', ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          uuidv4(),
          session.godownId,
          row.sku,
          row.product_id,
          row.gp_id,
          batchId,
          delta,
          row.available_qty,
          nextAvailable,
          session.mode === 'bulk_stock_in' ? 'BULK_STOCK_IN' : 'BULK_COUNT_ADJUST',
          r.note,
          r.batchNo,
          r.expiryDate,
          input.actorId
        );

        if (session.mode === 'bulk_stock_in' && r.batchNo && r.quantity > 0) {
          db.prepare(`
            INSERT INTO inventory_batches (id, godown_id, product_id, sku, batch_no, expiry_date, qty, note, created_by)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
          `).run(
            uuidv4(),
            session.godownId,
            row.product_id,
            row.sku,
            r.batchNo,
            r.expiryDate,
            r.quantity,
            r.note || batchId,
            input.actorId
          );
        }

        updatedCount++;
      }
    }

    db.prepare(`
      INSERT INTO import_batches (
        id, batch_id, godown_id, mode, filename, file_hash, idempotency_key,
        total_rows, inserted_count, updated_count, failed_count, uploaded_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      uuidv4(),
      batchId,
      session.godownId,
      session.mode,
      session.filename,
      session.fileHash,
      input.idempotencyKey,
      session.rows.length,
      insertedCount,
      updatedCount,
      errorRows.length,
      input.actorId
    );
  })();

  previewStore.delete(input.previewToken);
  sseHub.broadcast({ type: 'STOCK_UPDATED', locationId: session.godownId, timestamp: new Date().toISOString() });
  sseHub.broadcast({ type: 'PRODUCT_UPDATED', locationId: session.godownId, timestamp: new Date().toISOString() });

  return {
    batchId,
    insertedCount,
    updatedCount,
    failedCount: errorRows.length,
    idempotentReplay: false,
  };
}

export function listImportBatches(godownId: string, limit = 30) {
  const db = getDb();
  return db
    .prepare(`
      SELECT ib.*, u.name as uploaded_by_name
      FROM import_batches ib
      JOIN users u ON ib.uploaded_by = u.id
      WHERE ib.godown_id = ?
      ORDER BY ib.created_at DESC
      LIMIT ?
    `)
    .all(godownId, limit);
}
