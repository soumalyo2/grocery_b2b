import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../database/db';
import { AppError } from './authService';
import { recordAudit } from './auditService';
import { sseHub } from './sseHub';
import { computeRatePerBaseUnitPaise } from '../../../shared/validation';
import { fromQtyMilli } from '../../../shared/utils/looseQty';
import { LOOSE_CATEGORY_ID } from '../../../shared/constants/catalogue';
import type { CategoryDto, GodownProductDto } from '../../../shared/types';

function mapGodownProduct(r: any): GodownProductDto {
  const isLoose = r.is_loose === 1;
  const availableMilli = isLoose
    ? Number(r.available_qty_milli ?? r.available_qty * 1000)
    : Number(r.available_qty ?? 0) * 1000;
  const reservedMilli = isLoose
    ? Number(r.reserved_qty_milli ?? r.reserved_qty * 1000)
    : Number(r.reserved_qty ?? 0) * 1000;
  const availableSalesQty = isLoose ? fromQtyMilli(availableMilli) : r.available_qty;
  const reservedSalesQty = isLoose ? fromQtyMilli(reservedMilli) : r.reserved_qty;

  return {
    godownProductId: r.godown_product_id,
    productId: r.product_id,
    sku: r.sku,
    name: r.name,
    variety: r.variety ?? null,
    categoryId: r.category_id,
    categoryName: r.category_name,
    locationId: r.location_id,
    locationName: r.location_name ?? undefined,
    baseUnit: r.base_unit,
    salesUnit: r.sales_unit,
    conversionFactorMillis: r.conversion_factor_millis,
    allowFractionalSalesUnit: isLoose || r.allow_fractional_sales_unit === 1,
    minOrderQty: r.min_order_qty,
    maxOrderQty: r.max_order_qty,
    shippingWeightGrams: r.shipping_weight_grams,
    ratePaise: r.rate_paise,
    ratePerBaseUnitPaise: isLoose
      ? r.rate_paise
      : computeRatePerBaseUnitPaise(r.rate_paise, r.conversion_factor_millis),
    isEnabled: r.is_enabled === 1,
    isGlobalActive: r.is_global_active === 1,
    availableSalesQty,
    reservedSalesQty,
    lowStockThreshold: r.low_stock_threshold,
    isLowStock: isLoose
      ? availableMilli <= Number(r.low_stock_threshold || 0) * 1000
      : r.available_qty <= r.low_stock_threshold,
    description: r.description,
    imageKey: r.image_key,
    isLoose,
    packLabel: r.pack_label ?? null,
    packSizeMilli: r.pack_size_milli ?? null,
    minQtyMilli: r.min_qty_milli ?? null,
    qtyStepMilli: r.qty_step_milli ?? null,
    allowCustomQty: r.allow_custom_qty !== 0,
    sourceProductId: r.source_product_id ?? null,
    availableQtyMilli: availableMilli,
    reservedQtyMilli: reservedMilli,
  };
}

export function listCategories(): CategoryDto[] {
  const db = getDb();
  const rows = db.prepare('SELECT * FROM categories ORDER BY sort_order ASC').all() as any[];
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    slug: r.slug,
    sortOrder: r.sort_order,
  }));
}

export function listAllGlobalProducts() {
  const db = getDb();
  return db
    .prepare(`
      SELECT p.*, c.name as category_name
      FROM products p
      JOIN categories c ON p.category_id = c.id
      ORDER BY c.sort_order ASC, p.id ASC
    `)
    .all();
}

export function listGodownProducts(filters: {
  locationId?: string | null;
  categoryId?: string;
  search?: string;
  enabledOnly?: boolean;
  lowStockOnly?: boolean;
}): GodownProductDto[] {
  const db = getDb();
  const conditions: string[] = ['COALESCE(gp.is_archived, 0) = 0'];
  const params: any[] = [];

  if (filters.locationId) {
    conditions.push('gp.location_id = ?');
    params.push(filters.locationId);
  }
  if (filters.enabledOnly) {
    conditions.push('gp.is_enabled = 1 AND p.is_active = 1');
  }
  if (filters.categoryId) {
    conditions.push('p.category_id = ?');
    params.push(filters.categoryId);
  }
  if (filters.search) {
    conditions.push('(p.name LIKE ? OR p.sku LIKE ? OR c.name LIKE ?)');
    const q = `%${filters.search.trim()}%`;
    params.push(q, q, q);
  }
  if (filters.lowStockOnly) {
    conditions.push('i.available_qty <= i.low_stock_threshold');
  }

  const rows = db
    .prepare(`
      SELECT
        gp.id as godown_product_id, gp.location_id, gp.product_id,
        gp.sales_unit, gp.base_unit, gp.conversion_factor_millis,
        gp.allow_fractional_sales_unit, gp.min_order_qty, gp.max_order_qty,
        gp.shipping_weight_grams, gp.rate_paise, gp.is_enabled,
        p.sku, p.name, p.variety, p.category_id, p.description, p.image_key, p.is_active as is_global_active,
        p.is_loose, p.pack_label, p.pack_size_milli, p.min_qty_milli, p.qty_step_milli, p.allow_custom_qty, p.source_product_id,
        c.name as category_name,
        l.name as location_name,
        i.available_qty, i.reserved_qty, i.available_qty_milli, i.reserved_qty_milli, i.low_stock_threshold
      FROM godown_products gp
      JOIN products p ON gp.product_id = p.id
      JOIN categories c ON p.category_id = c.id
      JOIN locations l ON gp.location_id = l.id
      JOIN inventory i ON i.godown_product_id = gp.id
      WHERE ${conditions.join(' AND ')}
      ORDER BY l.name ASC, c.sort_order ASC, p.id ASC
    `)
    .all(...params);

  const mapped = rows.map(mapGodownProduct);

  if (filters.locationId) {
    const outProductIds = mapped
      .filter((item) => item.availableSalesQty <= 0)
      .map((item) => item.productId);

    if (outProductIds.length > 0) {
      const placeholders = outProductIds.map(() => '?').join(', ');
      const otherRows = db
        .prepare(`
          SELECT
            gp.product_id,
            l.id AS godown_id,
            l.code,
            l.name,
            i.available_qty,
            COALESCE(
              (SELECT u.phone FROM users u WHERE u.location_id = l.id AND u.role IN ('LOCATION_ADMIN', 'STAFF') AND u.is_active = 1 ORDER BY u.created_at ASC LIMIT 1),
              '9000000001'
            ) AS phone
          FROM godown_products gp
          JOIN locations l ON gp.location_id = l.id
          JOIN inventory i ON i.godown_product_id = gp.id
          WHERE gp.product_id IN (${placeholders})
            AND gp.location_id != ?
            AND gp.is_enabled = 1
            AND l.is_active = 1
            AND i.available_qty > 0
          ORDER BY i.available_qty DESC, l.name ASC
        `)
        .all(...outProductIds, filters.locationId) as any[];

      const byProduct = new Map<string, any[]>();
      for (const r of otherRows) {
        const list = byProduct.get(r.product_id) ?? [];
        list.push({
          godownId: r.godown_id,
          code: r.code,
          name: r.name,
          availableQty: r.available_qty,
          phone: r.phone,
        });
        byProduct.set(r.product_id, list);
      }

      for (const item of mapped) {
        if (item.availableSalesQty <= 0) {
          item.otherGodownsStock = byProduct.get(item.productId) ?? [];
        }
      }
    }
  }

  return mapped;
}

export function updateGodownProductConfig(
  godownProductId: string,
  updates: {
    salesUnit?: string;
    conversionFactorMillis?: number;
    minOrderQty?: number;
    maxOrderQty?: number;
    shippingWeightGrams?: number;
    ratePaise?: number;
    isEnabled?: boolean;
    applyToAllHubs?: boolean;
    reason?: string;
  },
  actorId: string
): GodownProductDto {
  const db = getDb();
  let rateOrUnitChanged = false;
  let primaryLocationId = '';
  let productId = '';
  const affectedLocations: string[] = [];

  db.transaction(() => {
    const existing = db.prepare('SELECT * FROM godown_products WHERE id = ?').get(godownProductId) as any;
    if (!existing) {
      throw new AppError(404, 'Godown product configuration not found');
    }
    primaryLocationId = existing.location_id;
    productId = existing.product_id;

    const targets = updates.applyToAllHubs
      ? (db.prepare('SELECT * FROM godown_products WHERE product_id = ?').all(productId) as any[])
      : [existing];

    for (const target of targets) {
      const nextRate = updates.ratePaise ?? target.rate_paise;
      const nextFactor = updates.conversionFactorMillis ?? target.conversion_factor_millis;
      const nextUnit = updates.salesUnit ?? target.sales_unit;
      const nextEnabled = updates.isEnabled !== undefined ? (updates.isEnabled ? 1 : 0) : target.is_enabled;

      const changedRateOrFactor =
        nextRate !== target.rate_paise || nextFactor !== target.conversion_factor_millis;
      const changedUnit = nextUnit !== target.sales_unit;
      const changedEnabled = nextEnabled !== target.is_enabled;

      if (changedRateOrFactor || changedUnit) {
        rateOrUnitChanged = true;
      }

      db.prepare(`
        UPDATE godown_products
        SET sales_unit = ?,
            conversion_factor_millis = ?,
            min_order_qty = ?,
            max_order_qty = ?,
            shipping_weight_grams = ?,
            rate_paise = ?,
            is_enabled = ?,
            updated_at = datetime('now')
        WHERE id = ?
      `).run(
        nextUnit,
        nextFactor,
        updates.minOrderQty ?? target.min_order_qty,
        updates.maxOrderQty ?? target.max_order_qty,
        updates.shippingWeightGrams ?? target.shipping_weight_grams,
        nextRate,
        nextEnabled,
        target.id
      );

      if (changedRateOrFactor || changedUnit || changedEnabled) {
        const autoReason = changedEnabled && !changedRateOrFactor && !changedUnit
          ? nextEnabled === 1
            ? 'Enabled product at hub'
            : 'Disabled product at hub'
          : 'Super Admin godown product update';

        db.prepare(`
          INSERT INTO rate_history (
            id, godown_product_id, location_id, product_id,
            previous_rate_paise, new_rate_paise,
            previous_conversion_millis, new_conversion_millis,
            actor_id, reason
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
        `).run(
          uuidv4(),
          target.id,
          target.location_id,
          target.product_id,
          target.rate_paise,
          nextRate,
          target.conversion_factor_millis,
          nextFactor,
          actorId,
          updates.reason?.trim() || autoReason
        );
      }

      recordAudit({
        actorId,
        actorRole: 'SUPER_ADMIN',
        locationId: target.location_id,
        action: 'GODOWN_PRODUCT_CONFIG_UPDATED',
        entityType: 'GODOWN_PRODUCT',
        entityId: target.id,
        details: updates,
      });

      affectedLocations.push(target.location_id);
    }
  })();

  for (const locId of affectedLocations) {
    sseHub.broadcast({
      type: rateOrUnitChanged ? 'RATE_UPDATED' : 'PRODUCT_UPDATED',
      locationId: locId,
      productId,
      timestamp: new Date().toISOString(),
    });
  }

  return listGodownProducts({ locationId: primaryLocationId }).find((gp) => gp.godownProductId === godownProductId)!;
}

export function listRateHistory(locationId?: string) {
  const db = getDb();
  const where = locationId ? 'WHERE rh.location_id = ?' : '';
  const params = locationId ? [locationId] : [];
  const rows = db
    .prepare(`
      SELECT rh.*, p.name as product_name, p.sku, l.name as location_name, u.name as actor_name
      FROM rate_history rh
      JOIN products p ON rh.product_id = p.id
      JOIN locations l ON rh.location_id = l.id
      JOIN users u ON rh.actor_id = u.id
      ${where}
      ORDER BY rh.created_at DESC, rh.rowid DESC
      LIMIT 120
    `)
    .all(...params) as any[];

  return rows.map((r) => ({
    ...r,
    created_at: /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(String(r.created_at))
      ? `${String(r.created_at).replace(' ', 'T')}Z`
      : r.created_at,
  }));
}

export function listGlobalProductsWithHubs() {
  const db = getDb();
  const products = db
    .prepare(`
      SELECT p.*, c.name as category_name
      FROM products p
      JOIN categories c ON p.category_id = c.id
      ORDER BY c.sort_order ASC, p.id ASC
    `)
    .all() as any[];

  const gpRows = db
    .prepare(`
      SELECT gp.product_id, gp.location_id, l.code as location_code, l.name as location_name
      FROM godown_products gp
      JOIN locations l ON gp.location_id = l.id
      WHERE gp.is_enabled = 1
    `)
    .all() as any[];

  const hubMap = new Map<string, { locationId: string; code: string; name: string }[]>();
  for (const r of gpRows) {
    const arr = hubMap.get(r.product_id) || [];
    arr.push({ locationId: r.location_id, code: r.location_code, name: r.location_name });
    hubMap.set(r.product_id, arr);
  }

  return products.map((p) => ({
    ...p,
    assignedHubs: hubMap.get(p.id) || [],
  }));
}

export function createGodownScopedProduct(
  input: {
    sku: string;
    name: string;
    variety?: string | null;
    categoryId?: string;
    newCategoryName?: string;
    salesUnit: string;
    baseUnit: 'kg' | 'L';
    conversionFactorMillis: number;
    ratePaise: number;
    minOrderQty: number;
    maxOrderQty: number;
    shippingWeightGrams?: number;
    description: string;
    imageKey: string;
    isLoose?: boolean;
    packLabel?: string | null;
    packSizeMilli?: number | null;
    minQtyMilli?: number | null;
    qtyStepMilli?: number | null;
    allowCustomQty?: boolean;
    sourceProductId?: string | null;
    idempotencyKey?: string;
    allocations: { locationId: string; initialStockQty: number; initialBaseQtyMilli?: number; initialPackCount?: number; lowStockThreshold: number }[];
  },
  actor: { id: string; role: 'SUPER_ADMIN' | 'LOCATION_ADMIN'; locationId: string | null }
): { productId: string; sku: string; items: GodownProductDto[] } {
  const db = getDb();

  // Enforce strict role & godown isolation
  if (actor.role === 'LOCATION_ADMIN') {
    if (!actor.locationId) {
      throw new AppError(403, 'Admin is not assigned to any godown');
    }
    if (
      input.allocations.length !== 1 ||
      input.allocations[0].locationId !== actor.locationId
    ) {
      throw new AppError(
        403,
        'Access denied: Location Admin can only create products in their own assigned godown'
      );
    }
  }

  // Deduplicate allocations by locationId
  const uniqueAllocs = new Map<
    string,
    { locationId: string; initialStockQty: number; initialBaseQtyMilli?: number; initialPackCount?: number; lowStockThreshold: number }
  >();
  for (const a of input.allocations) {
    uniqueAllocs.set(a.locationId, a);
  }
  const allocations = Array.from(uniqueAllocs.values());

  let productId = '';
  let alreadyExisted = false;

  db.transaction(() => {
    if (input.idempotencyKey) {
      const idem = db
        .prepare('SELECT entity_id FROM idempotency_records WHERE key = ?')
        .get(input.idempotencyKey) as { entity_id: string } | undefined;
      if (idem) {
        productId = idem.entity_id;
        alreadyExisted = true;
        return;
      }
    }

    const existingSku = db.prepare('SELECT id FROM products WHERE sku = ?').get(input.sku);
    if (existingSku) {
      throw new AppError(409, `SKU ${input.sku} already exists`);
    }

    // Resolve or create category
    let resolvedCategoryId = input.categoryId;
    if (input.newCategoryName) {
      const slug = input.newCategoryName
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '');
      const existingCat = db
        .prepare('SELECT id FROM categories WHERE slug = ? OR name = ?')
        .get(slug, input.newCategoryName) as { id: string } | undefined;
      if (existingCat) {
        resolvedCategoryId = existingCat.id;
      } else {
        resolvedCategoryId = `cat_${uuidv4().slice(0, 8)}`;
        const maxOrder = (db.prepare('SELECT COALESCE(MAX(sort_order), 0) as m FROM categories').get() as { m: number }).m;
        db.prepare('INSERT INTO categories (id, name, slug, sort_order) VALUES (?, ?, ?, ?)').run(
          resolvedCategoryId,
          input.newCategoryName,
          slug || resolvedCategoryId,
          maxOrder + 1
        );
      }
    }

    if (!resolvedCategoryId) {
      throw new AppError(400, 'Category is required');
    }
    const catExists = db.prepare('SELECT id FROM categories WHERE id = ?').get(resolvedCategoryId);
    if (!catExists) {
      throw new AppError(404, 'Selected category does not exist');
    }

    // Validate all target locations exist and are active
    const locRows = new Map<string, { id: string; code: string; name: string }>();
    for (const alloc of allocations) {
      const loc = db
        .prepare('SELECT id, code, name, is_active FROM locations WHERE id = ?')
        .get(alloc.locationId) as any;
      if (!loc || loc.is_active !== 1) {
        throw new AppError(400, `Godown ${alloc.locationId} is inactive or does not exist`);
      }
      locRows.set(alloc.locationId, loc);
    }

    productId = `prod_${uuidv4().slice(0, 8)}`;
    const isLoose = Boolean(input.isLoose || resolvedCategoryId === LOOSE_CATEGORY_ID);
    const packLabel = isLoose ? (input.packLabel?.trim() || 'Bag') : null;
    const packSizeMilli = isLoose ? (input.packSizeMilli || input.conversionFactorMillis || 25000) : null;
    const minQtyMilli = isLoose ? (input.minQtyMilli || 250) : 250;
    const qtyStepMilli = isLoose ? (input.qtyStepMilli || 1) : 1;
    const allowCustomQty = isLoose ? (input.allowCustomQty !== false ? 1 : 0) : 1;
    const sourceProductId = isLoose && input.sourceProductId ? input.sourceProductId : null;

    if (isLoose) {
      if (!packSizeMilli || packSizeMilli <= 0) {
        throw new AppError(400, 'Pack size must be greater than 0 for Loose products');
      }
      if (minQtyMilli <= 0 || minQtyMilli > packSizeMilli) {
        throw new AppError(400, 'Minimum buy quantity must be between 0 and pack size');
      }
      if (sourceProductId) {
        const srcProd = db.prepare('SELECT id, is_loose FROM products WHERE id = ?').get(sourceProductId) as any;
        if (!srcProd || srcProd.is_loose === 1) {
          throw new AppError(400, 'Linked source packaged SKU must be a valid non-loose product');
        }
      }
    }

    const salesUnit = isLoose ? input.baseUnit : input.salesUnit;
    const convMillis = isLoose ? 1000 : input.conversionFactorMillis;
    const shipWeight = input.shippingWeightGrams ?? convMillis;

    db.prepare(`
      INSERT INTO products (
        id, sku, name, variety, category_id, base_unit, description, image_key, is_active,
        is_loose, pack_label, pack_size_milli, min_qty_milli, qty_step_milli, allow_custom_qty, source_product_id
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      productId,
      input.sku,
      input.name,
      input.variety ?? null,
      resolvedCategoryId,
      input.baseUnit,
      input.description || `B2B wholesale listing for ${input.name}`,
      input.imageKey,
      isLoose ? 1 : 0,
      packLabel,
      packSizeMilli,
      minQtyMilli,
      qtyStepMilli,
      allowCustomQty,
      sourceProductId
    );

    const insGp = db.prepare(`
      INSERT INTO godown_products (
        id, location_id, product_id, sales_unit, base_unit, conversion_factor_millis,
        allow_fractional_sales_unit, min_order_qty, max_order_qty, shipping_weight_grams, rate_paise, is_enabled
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);
    const insInv = db.prepare(`
      INSERT INTO inventory (
        id, godown_product_id, location_id, product_id, available_qty, reserved_qty,
        available_qty_milli, reserved_qty_milli, low_stock_threshold
      ) VALUES (?, ?, ?, ?, ?, 0, ?, 0, ?)
    `);
    const insLedger = db.prepare(`
      INSERT INTO stock_ledger (
        id, location_id, godown_product_id, product_id, change_type,
        delta_available_qty, delta_reserved_qty, after_available_qty, after_reserved_qty,
        qty_delta_milli, after_available_qty_milli, after_reserved_qty_milli,
        reference_id, reason, actor_id
      ) VALUES (?, ?, ?, ?, 'SEED', ?, 0, ?, 0, ?, ?, 0, NULL, 'Initial godown product stock', ?)
    `);

    for (const alloc of allocations) {
      const loc = locRows.get(alloc.locationId)!;
      const gpId = `gp_${loc.code.toLowerCase()}_${productId}`;
      const initMilli = isLoose
        ? alloc.initialBaseQtyMilli !== undefined
          ? alloc.initialBaseQtyMilli
          : alloc.initialPackCount !== undefined
          ? alloc.initialPackCount * (packSizeMilli || 1000)
          : alloc.initialStockQty * (packSizeMilli || 1000)
        : alloc.initialStockQty * 1000;
      const initInt = isLoose ? Math.floor(initMilli / 1000) : alloc.initialStockQty;

      insGp.run(
        gpId,
        alloc.locationId,
        productId,
        salesUnit,
        input.baseUnit,
        convMillis,
        isLoose ? 1 : 0,
        input.minOrderQty,
        input.maxOrderQty,
        shipWeight,
        input.ratePaise
      );
      insInv.run(
        uuidv4(),
        gpId,
        alloc.locationId,
        productId,
        initInt,
        initMilli,
        alloc.lowStockThreshold
      );
      insLedger.run(
        uuidv4(),
        alloc.locationId,
        gpId,
        productId,
        initInt,
        initInt,
        initMilli,
        initMilli,
        actor.id
      );

      recordAudit({
        actorId: actor.id,
        actorRole: actor.role,
        locationId: alloc.locationId,
        action: 'PRODUCT_CREATED',
        entityType: 'GODOWN_PRODUCT',
        entityId: gpId,
        details: {
          sku: input.sku,
          name: input.name,
          locationName: loc.name,
          initialStockQty: alloc.initialStockQty,
          ratePaise: input.ratePaise,
        },
      });
    }

    if (input.idempotencyKey) {
      db.prepare('INSERT INTO idempotency_records (key, entity_type, entity_id) VALUES (?, ?, ?)').run(
        input.idempotencyKey,
        'PRODUCT',
        productId
      );
    }
  })();

  const createdItems = allocations
    .map((a) =>
      listGodownProducts({ locationId: a.locationId }).find((gp) => gp.productId === productId)
    )
    .filter(Boolean) as GodownProductDto[];

  if (!alreadyExisted) {
    for (const item of createdItems) {
      sseHub.broadcast({
        type: 'PRODUCT_CREATED',
        locationId: item.locationId,
        productId: item.productId,
        timestamp: new Date().toISOString(),
      });
    }
  }

  return { productId, sku: input.sku, items: createdItems };
}

export function assignProductToLocation(
  productId: string,
  input: { locationId: string; initialStockQty: number; lowStockThreshold: number; ratePaise?: number },
  actorId: string
): GodownProductDto {
  const db = getDb();
  const product = db.prepare('SELECT * FROM products WHERE id = ?').get(productId) as any;
  if (!product) throw new AppError(404, 'Product not found');

  const loc = db.prepare('SELECT * FROM locations WHERE id = ? AND is_active = 1').get(input.locationId) as any;
  if (!loc) throw new AppError(404, 'Target godown not found or inactive');

  const existing = db
    .prepare('SELECT id FROM godown_products WHERE location_id = ? AND product_id = ?')
    .get(input.locationId, productId);
  if (existing) throw new AppError(409, `Product is already assigned to ${loc.name}`);

  // Copy unit/rate defaults from an existing godown_product for this SKU
  const template = db
    .prepare('SELECT * FROM godown_products WHERE product_id = ? LIMIT 1')
    .get(productId) as any;

  const gpId = `gp_${loc.code.toLowerCase()}_${productId}`;
  db.transaction(() => {
    db.prepare(`
      INSERT INTO godown_products (
        id, location_id, product_id, sales_unit, base_unit, conversion_factor_millis,
        allow_fractional_sales_unit, min_order_qty, max_order_qty, shipping_weight_grams, rate_paise, is_enabled
      ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?, 1)
    `).run(
      gpId,
      input.locationId,
      productId,
      template?.sales_unit || 'Bag',
      product.base_unit,
      template?.conversion_factor_millis || 25000,
      template?.min_order_qty || 1,
      template?.max_order_qty || 500,
      template?.shipping_weight_grams || 25000,
      input.ratePaise ?? template?.rate_paise ?? 100000
    );

    db.prepare(`
      INSERT INTO inventory (id, godown_product_id, location_id, product_id, available_qty, reserved_qty, low_stock_threshold)
      VALUES (?, ?, ?, ?, ?, 0, ?)
    `).run(uuidv4(), gpId, input.locationId, productId, input.initialStockQty, input.lowStockThreshold);

    db.prepare(`
      INSERT INTO stock_ledger (
        id, location_id, godown_product_id, product_id, change_type,
        delta_available_qty, delta_reserved_qty, after_available_qty, after_reserved_qty,
        reference_id, reason, actor_id
      ) VALUES (?, ?, ?, ?, 'SEED', ?, 0, ?, 0, NULL, 'Assigned product to godown', ?)
    `).run(uuidv4(), input.locationId, gpId, productId, input.initialStockQty, input.initialStockQty, actorId);

    recordAudit({
      actorId,
      actorRole: 'SUPER_ADMIN',
      locationId: input.locationId,
      action: 'PRODUCT_ASSIGNED_TO_HUB',
      entityType: 'GODOWN_PRODUCT',
      entityId: gpId,
      details: { sku: product.sku, locationName: loc.name, initialStockQty: input.initialStockQty },
    });
  })();

  sseHub.broadcast({
    type: 'PRODUCT_CREATED',
    locationId: input.locationId,
    productId,
    timestamp: new Date().toISOString(),
  });

  return listGodownProducts({ locationId: input.locationId }).find((gp) => gp.godownProductId === gpId)!;
}
