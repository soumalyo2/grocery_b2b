import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../database/db';
import { AppError } from './authService';
import { recordAudit } from './auditService';
import { sseHub } from './sseHub';
import type { AuthenticatedUser } from '../middleware/auth';
import { computeStockValuePaise, formatWarehouseQty } from '../../../shared/utils/warehouseQty';
import type {
  CanvasNodeLayout,
  CanvasNote,
  CanvasNoteTone,
  HubCanvasSummary,
  WarehouseEventType,
  WarehouseLedgerEntry,
  WarehouseMapPayload,
  WarehouseNode,
  WarehousePickerSku,
  WarehouseStockItem,
} from '../../../shared/types/warehouseMap';

function ensureHubAccess(actor: AuthenticatedUser, targetHubId: string): void {
  if (actor.role === 'SUPER_ADMIN') return;
  if (!actor.locationId || actor.locationId !== targetHubId) {
    throw new AppError(403, 'Access denied: hub scope violation');
  }
}

function getWarehouseOrThrow(db: any, warehouseId: string): any {
  const wh = db.prepare('SELECT * FROM warehouses WHERE id = ?').get(warehouseId) as any;
  if (!wh) throw new AppError(404, 'Warehouse not found');
  return wh;
}

function computeInventoryRowValuePaise(row: {
  is_loose: number;
  available_qty: number;
  available_qty_milli: number | null;
  rate_paise: number;
}): number {
  const isLoose = row.is_loose === 1;
  const qtyMilli = isLoose
    ? Number(row.available_qty_milli ?? row.available_qty * 1000)
    : Number(row.available_qty ?? 0) * 1000;
  return computeStockValuePaise(qtyMilli, Number(row.rate_paise || 0), isLoose);
}

function broadcastMapEvent(payload: {
  hubId: string;
  warehouseId?: string;
  eventType: string;
  sku?: string;
  deltaMilli?: number;
}) {
  sseHub.broadcast({
    type: 'WAREHOUSE_MAP_UPDATED',
    locationId: payload.hubId,
    warehouseId: payload.warehouseId,
    eventType: payload.eventType,
    sku: payload.sku,
    deltaMilli: payload.deltaMilli,
    timestamp: new Date().toISOString(),
  });
}

export function getWarehouseMap(actor: AuthenticatedUser): WarehouseMapPayload {
  const db = getDb();
  const scopedHubId = actor.role === 'SUPER_ADMIN' ? null : actor.locationId;
  if (actor.role !== 'SUPER_ADMIN' && !scopedHubId) {
    throw new AppError(403, 'User is not assigned to any hub');
  }

  const hubsRaw = db
    .prepare(
      `SELECT l.id, l.code, l.name,
              (SELECT u.name FROM admin_assignments aa JOIN users u ON u.id = aa.admin_user_id WHERE aa.location_id = l.id AND aa.is_active = 1 LIMIT 1) as admin_name,
              (SELECT u.phone FROM admin_assignments aa JOIN users u ON u.id = aa.admin_user_id WHERE aa.location_id = l.id AND aa.is_active = 1 LIMIT 1) as admin_phone,
              (SELECT COUNT(*) FROM users su WHERE su.location_id = l.id AND su.role IN ('STAFF', 'GODOWN_STAFF') AND su.is_active = 1) as active_staff_count
       FROM locations l
       WHERE l.is_active = 1 ${scopedHubId ? 'AND l.id = ?' : ''}
       ORDER BY l.name ASC`
    )
    .all(...(scopedHubId ? [scopedHubId] : [])) as any[];

  const warehousesRaw = db
    .prepare(
      `SELECT w.*
       FROM warehouses w
       JOIN locations l ON l.id = w.hub_id
       WHERE l.is_active = 1 AND w.is_active = 1 ${scopedHubId ? 'AND w.hub_id = ?' : ''}
       ORDER BY w.hub_id ASC, w.is_primary DESC, w.code ASC`
    )
    .all(...(scopedHubId ? [scopedHubId] : [])) as any[];

  const stockRows = db
    .prepare(
      `SELECT ws.warehouse_id, ws.hub_id, ws.product_id, ws.qty_milli, ws.updated_at, ws.updated_by,
              p.is_loose, gp.rate_paise
       FROM warehouse_stock ws
       JOIN warehouses w ON w.id = ws.warehouse_id AND w.is_active = 1
       JOIN products p ON p.id = ws.product_id
       LEFT JOIN godown_products gp ON gp.location_id = ws.hub_id AND gp.product_id = ws.product_id
       WHERE ws.qty_milli > 0 ${scopedHubId ? 'AND ws.hub_id = ?' : ''}`
    )
    .all(...(scopedHubId ? [scopedHubId] : [])) as any[];

  const hubInvRows = db
    .prepare(
      `SELECT i.location_id as hub_id, i.product_id, i.available_qty, i.available_qty_milli,
              p.is_loose, gp.rate_paise
       FROM inventory i
       JOIN godown_products gp ON gp.id = i.godown_product_id
       JOIN products p ON p.id = i.product_id
       WHERE gp.is_enabled = 1 AND COALESCE(gp.is_archived, 0) = 0 ${scopedHubId ? 'AND i.location_id = ?' : ''}`
    )
    .all(...(scopedHubId ? [scopedHubId] : [])) as any[];

  const whAgg = new Map<string, { skuCount: number; valuePaise: number; lastAt: string | null; lastBy: string | null }>();
  const hubAllocVal = new Map<string, number>();
  const hubAllocatedBySku = new Map<string, number>();

  for (const r of stockRows) {
    const val = computeStockValuePaise(r.qty_milli, Number(r.rate_paise || 0), r.is_loose === 1);
    const prev = whAgg.get(r.warehouse_id) ?? { skuCount: 0, valuePaise: 0, lastAt: null, lastBy: null };
    prev.skuCount += 1;
    prev.valuePaise += val;
    if (!prev.lastAt || String(r.updated_at) > prev.lastAt) {
      prev.lastAt = r.updated_at;
      prev.lastBy = r.updated_by || null;
    }
    whAgg.set(r.warehouse_id, prev);

    hubAllocVal.set(r.hub_id, (hubAllocVal.get(r.hub_id) || 0) + val);
    const skuKey = `${r.hub_id}:${r.product_id}`;
    hubAllocatedBySku.set(skuKey, (hubAllocatedBySku.get(skuKey) || 0) + Number(r.qty_milli || 0));
  }

  const hubInvVal = new Map<string, number>();
  const hubSkuCount = new Map<string, number>();
  const hubUnallocCount = new Map<string, number>();

  for (const r of hubInvRows) {
    const val = computeInventoryRowValuePaise(r);
    hubInvVal.set(r.hub_id, (hubInvVal.get(r.hub_id) || 0) + val);
    hubSkuCount.set(r.hub_id, (hubSkuCount.get(r.hub_id) || 0) + 1);

    const invMilli =
      r.is_loose === 1 ? Number(r.available_qty_milli ?? r.available_qty * 1000) : Number(r.available_qty || 0) * 1000;
    const allocMilli = hubAllocatedBySku.get(`${r.hub_id}:${r.product_id}`) || 0;
    if (invMilli > 0 && invMilli !== allocMilli) {
      hubUnallocCount.set(r.hub_id, (hubUnallocCount.get(r.hub_id) || 0) + 1);
    }
  }

  const warehouses: WarehouseNode[] = warehousesRaw.map((w) => {
    const agg = whAgg.get(w.id);
    return {
      id: w.id,
      code: w.code,
      hubId: w.hub_id,
      name: w.name,
      spaceTag: w.space_tag ?? null,
      spaceNotes: w.space_notes ?? null,
      isPrimary: w.is_primary === 1,
      isActive: w.is_active === 1,
      skuCount: agg?.skuCount ?? 0,
      totalValuePaise: agg?.valuePaise ?? 0,
      lastUpdatedAt: agg?.lastAt ?? w.updated_at ?? null,
      lastUpdatedBy: agg?.lastBy ?? null,
    };
  });

  const hubs: HubCanvasSummary[] = hubsRaw.map((h) => ({
    hubId: h.id,
    code: h.code,
    name: h.name,
    adminName: h.admin_name ?? null,
    adminPhone: h.admin_phone ?? null,
    activeStaffCount: Number(h.active_staff_count || 0),
    warehouseCount: warehouses.filter((w) => w.hubId === h.id).length,
    totalSkus: hubSkuCount.get(h.id) || 0,
    hubInventoryValuePaise: hubInvVal.get(h.id) || 0,
    allocatedStockValuePaise: hubAllocVal.get(h.id) || 0,
    unallocatedSkuCount: hubUnallocCount.get(h.id) || 0,
  }));

  const notesRaw = db
    .prepare(
      `SELECT * FROM canvas_notes
       ${scopedHubId ? 'WHERE hub_id = ? OR hub_id IS NULL' : ''}
       ORDER BY created_at DESC`
    )
    .all(...(scopedHubId ? [scopedHubId] : [])) as any[];

  const notes: CanvasNote[] = notesRaw.map((n) => ({
    id: n.id,
    hubId: n.hub_id ?? null,
    text: n.text,
    colorTone: n.color_tone as CanvasNoteTone,
    createdBy: n.created_by ?? null,
    createdByName: n.created_by_name ?? null,
    createdAt: n.created_at,
    updatedAt: n.updated_at,
  }));

  const layoutsRaw = db.prepare('SELECT * FROM canvas_node_layouts').all() as any[];
  const layouts: CanvasNodeLayout[] = layoutsRaw.map((l) => ({
    nodeKey: l.node_key,
    x: Number(l.x),
    y: Number(l.y),
    updatedBy: l.updated_by ?? null,
    updatedAt: l.updated_at,
  }));

  const flowsRaw = db
    .prepare(
      `SELECT l.*, p.sku, p.name as product_name, p.is_loose, p.base_unit, gp.sales_unit
       FROM warehouse_stock_ledger l
       JOIN products p ON p.id = l.product_id
       LEFT JOIN godown_products gp ON gp.location_id = l.hub_id AND gp.product_id = l.product_id
       ${scopedHubId ? 'WHERE l.hub_id = ?' : ''}
       ORDER BY l.created_at DESC, l.rowid DESC
       LIMIT 15`
    )
    .all(...(scopedHubId ? [scopedHubId] : [])) as any[];

  const recentFlows: WarehouseLedgerEntry[] = flowsRaw.map((f) => ({
    id: f.id,
    warehouseId: f.warehouse_id,
    hubId: f.hub_id,
    productId: f.product_id,
    sku: f.sku,
    productName: f.product_name,
    unit: f.is_loose === 1 ? f.base_unit : f.sales_unit || f.base_unit,
    isLoose: f.is_loose === 1,
    eventType: f.event_type as WarehouseEventType,
    qtyDeltaMilli: Number(f.qty_delta_milli),
    balanceAfterMilli: Number(f.balance_after_milli),
    refType: f.ref_type ?? null,
    refId: f.ref_id ?? null,
    note: f.note ?? null,
    actorId: f.actor_id ?? null,
    actorName: f.actor_name ?? null,
    actorCode: f.actor_code ?? null,
    createdAt: f.created_at,
  }));

  const globalInventoryValuePaise = hubs.reduce((s, h) => s + h.hubInventoryValuePaise, 0);
  const allocatedValuePaise = hubs.reduce((s, h) => s + h.allocatedStockValuePaise, 0);

  return {
    hubs,
    warehouses,
    notes,
    layouts,
    summary: {
      totalHubs: hubs.length,
      totalWarehouses: warehouses.length,
      globalInventoryValuePaise,
      allocatedValuePaise,
    },
    recentFlows,
  };
}

export function createWarehouse(
  input: { hubId: string; name: string; spaceTag?: string | null; spaceNotes?: string | null },
  actor: AuthenticatedUser
): WarehouseNode {
  if (actor.role !== 'SUPER_ADMIN' && actor.role !== 'LOCATION_ADMIN') {
    throw new AppError(403, 'Only Super Admin or Hub Admin can create warehouses');
  }
  const targetHubId = actor.role === 'LOCATION_ADMIN' ? actor.locationId! : input.hubId;
  ensureHubAccess(actor, targetHubId);

  const db = getDb();
  let created: WarehouseNode | null = null;

  db.transaction(() => {
    const hub = db.prepare('SELECT id, code, name, is_active FROM locations WHERE id = ?').get(targetHubId) as any;
    if (!hub || hub.is_active !== 1) throw new AppError(404, 'Target hub not found or inactive');

    const prefix = `WH-${String(hub.code).toUpperCase()}-`;
    const existingCodes = db
      .prepare('SELECT code FROM warehouses WHERE code LIKE ?')
      .all(`${prefix}%`) as { code: string }[];
    let maxSeq = 0;
    for (const row of existingCodes) {
      const m = row.code.match(/-(\d+)$/);
      if (m) maxSeq = Math.max(maxSeq, Number(m[1]));
    }
    const nextNum = String(maxSeq + 1).padStart(2, '0');
    const code = `${prefix}${nextNum}`;
    const id = `wh_${uuidv4().slice(0, 8)}`;

    db.prepare(
      `INSERT INTO warehouses (id, code, hub_id, name, space_tag, space_notes, is_primary, is_active, created_by)
       VALUES (?, ?, ?, ?, ?, ?, 0, 1, ?)`
    ).run(
      id,
      code,
      targetHubId,
      input.name.trim(),
      input.spaceTag?.trim() || null,
      input.spaceNotes?.trim() || null,
      actor.staffCode || actor.name
    );

    recordAudit({
      actorId: actor.id,
      actorRole: actor.role,
      locationId: targetHubId,
      action: 'WAREHOUSE_CREATED',
      entityType: 'WAREHOUSE',
      entityId: id,
      details: { code, name: input.name.trim(), hubId: targetHubId },
    });

    const row = db.prepare('SELECT * FROM warehouses WHERE id = ?').get(id) as any;
    created = {
      id: row.id,
      code: row.code,
      hubId: row.hub_id,
      name: row.name,
      spaceTag: row.space_tag ?? null,
      spaceNotes: row.space_notes ?? null,
      isPrimary: false,
      isActive: true,
      skuCount: 0,
      totalValuePaise: 0,
      lastUpdatedAt: row.created_at,
      lastUpdatedBy: actor.staffCode || actor.name,
    };
  })();

  broadcastMapEvent({ hubId: targetHubId, warehouseId: created!.id, eventType: 'WAREHOUSE_CREATED' });
  return created!;
}

export function updateWarehouse(
  warehouseId: string,
  input: { name?: string; spaceTag?: string | null; spaceNotes?: string | null; isActive?: boolean },
  actor: AuthenticatedUser
): WarehouseNode {
  if (actor.role !== 'SUPER_ADMIN' && actor.role !== 'LOCATION_ADMIN') {
    throw new AppError(403, 'Only Super Admin or Hub Admin can update warehouses');
  }
  const db = getDb();
  let updated: WarehouseNode | null = null;
  let hubId = '';

  db.transaction(() => {
    const wh = getWarehouseOrThrow(db, warehouseId);
    ensureHubAccess(actor, wh.hub_id);
    hubId = wh.hub_id;

    if (input.isActive === false) {
      if (wh.is_primary === 1) {
        throw new AppError(409, 'Primary hub warehouse cannot be deactivated', 'PRIMARY_WAREHOUSE');
      }
      const nonZero = db
        .prepare('SELECT COUNT(*) as cnt FROM warehouse_stock WHERE warehouse_id = ? AND qty_milli > 0')
        .get(warehouseId) as { cnt: number };
      if (nonZero.cnt > 0) {
        throw new AppError(
          409,
          `Cannot deactivate ${wh.code} while it holds ${nonZero.cnt} SKU(s). Move stock out first.`,
          'WAREHOUSE_NOT_EMPTY'
        );
      }
    }

    const nextName = input.name !== undefined ? input.name.trim() : wh.name;
    const nextTag = input.spaceTag !== undefined ? (input.spaceTag?.trim() || null) : wh.space_tag;
    const nextNotes = input.spaceNotes !== undefined ? (input.spaceNotes?.trim() || null) : wh.space_notes;
    const nextActive = input.isActive !== undefined ? (input.isActive ? 1 : 0) : wh.is_active;

    db.prepare(
      `UPDATE warehouses
       SET name = ?, space_tag = ?, space_notes = ?, is_active = ?, updated_at = datetime('now')
       WHERE id = ?`
    ).run(nextName, nextTag, nextNotes, nextActive, warehouseId);

    recordAudit({
      actorId: actor.id,
      actorRole: actor.role,
      locationId: wh.hub_id,
      action: input.isActive === false ? 'WAREHOUSE_DEACTIVATED' : 'WAREHOUSE_UPDATED',
      entityType: 'WAREHOUSE',
      entityId: warehouseId,
      details: { code: wh.code, name: nextName, spaceTag: nextTag, isActive: nextActive === 1 },
    });

    const row = db.prepare('SELECT * FROM warehouses WHERE id = ?').get(warehouseId) as any;
    const agg = db
      .prepare('SELECT COUNT(*) as cnt FROM warehouse_stock WHERE warehouse_id = ? AND qty_milli > 0')
      .get(warehouseId) as { cnt: number };

    updated = {
      id: row.id,
      code: row.code,
      hubId: row.hub_id,
      name: row.name,
      spaceTag: row.space_tag ?? null,
      spaceNotes: row.space_notes ?? null,
      isPrimary: row.is_primary === 1,
      isActive: row.is_active === 1,
      skuCount: agg.cnt,
      totalValuePaise: 0,
      lastUpdatedAt: row.updated_at,
      lastUpdatedBy: actor.staffCode || actor.name,
    };
  })();

  broadcastMapEvent({ hubId, warehouseId, eventType: 'WAREHOUSE_UPDATED' });
  return updated!;
}

export function reassignWarehouseHub(
  warehouseId: string,
  input: { targetHubId: string; idempotencyKey?: string },
  actor: AuthenticatedUser
) {
  if (actor.role !== 'SUPER_ADMIN') {
    throw new AppError(403, 'Only Super Admin can reassign warehouses across hubs');
  }
  const db = getDb();
  let result: any = null;

  db.transaction(() => {
    if (input.idempotencyKey) {
      const idem = db
        .prepare('SELECT entity_id FROM idempotency_records WHERE key = ?')
        .get(input.idempotencyKey) as { entity_id: string } | undefined;
      if (idem) {
        result = JSON.parse(idem.entity_id);
        return;
      }
    }

    const wh = getWarehouseOrThrow(db, warehouseId);
    if (wh.is_active !== 1) throw new AppError(400, 'Inactive warehouse cannot be reassigned');
    if (input.targetHubId === wh.hub_id) throw new AppError(400, 'Warehouse is already assigned to this hub');

    const targetHub = db.prepare('SELECT id, code, name, is_active FROM locations WHERE id = ?').get(input.targetHubId) as any;
    if (!targetHub || targetHub.is_active !== 1) {
      throw new AppError(404, 'Target hub not found or inactive');
    }

    if (wh.is_primary === 1) {
      throw new AppError(
        409,
        "A hub's primary warehouse cannot be reassigned to another hub.",
        'PRIMARY_WAREHOUSE'
      );
    }

    const countRow = db
      .prepare('SELECT COUNT(*) as skuCount FROM warehouse_stock WHERE warehouse_id = ? AND qty_milli > 0')
      .get(warehouseId) as { skuCount: number };

    if (countRow.skuCount > 0) {
      throw new AppError(
        409,
        `Cannot reassign ${wh.code} while it holds ${countRow.skuCount} SKU(s). Empty it first via Split/Move or Inventory & Transfers.`,
        'WAREHOUSE_NOT_EMPTY',
        { skuCount: countRow.skuCount }
      );
    }

    // Delete any residual zero-qty rows so old-hub SKUs don't follow across hubs
    db.prepare('DELETE FROM warehouse_stock WHERE warehouse_id = ? AND qty_milli = 0').run(warehouseId);

    const fromHubId = wh.hub_id;
    db.prepare(`UPDATE warehouses SET hub_id = ?, updated_at = datetime('now') WHERE id = ?`).run(
      input.targetHubId,
      warehouseId
    );

    recordAudit({
      actorId: actor.id,
      actorRole: actor.role,
      locationId: input.targetHubId,
      action: 'REASSIGN_EMPTY_WAREHOUSE',
      entityType: 'WAREHOUSE',
      entityId: warehouseId,
      details: {
        warehouseCode: wh.code,
        fromHubId,
        toHubId: input.targetHubId,
        toHubCode: targetHub.code,
      },
    });

    result = {
      ok: true,
      warehouseId,
      warehouseCode: wh.code,
      fromHubId,
      toHubId: input.targetHubId,
    };

    if (input.idempotencyKey) {
      db.prepare('INSERT OR IGNORE INTO idempotency_records (key, entity_type, entity_id) VALUES (?, ?, ?)').run(
        input.idempotencyKey,
        'REASSIGN_WAREHOUSE_HUB',
        JSON.stringify(result)
      );
    }
  })();

  broadcastMapEvent({ hubId: input.targetHubId, warehouseId, eventType: 'REASSIGN_EMPTY_WAREHOUSE' });
  return result;
}

export function getWarehouseDetail(warehouseId: string, actor: AuthenticatedUser) {
  const db = getDb();
  const wh = getWarehouseOrThrow(db, warehouseId);
  ensureHubAccess(actor, wh.hub_id);

  const hub = db
    .prepare(
      `SELECT l.id, l.code, l.name,
              (SELECT u.name FROM admin_assignments aa JOIN users u ON u.id = aa.admin_user_id WHERE aa.location_id = l.id AND aa.is_active = 1 LIMIT 1) as admin_name,
              (SELECT COUNT(*) FROM users su WHERE su.location_id = l.id AND su.role IN ('STAFF', 'GODOWN_STAFF') AND su.is_active = 1) as active_staff_count
       FROM locations l WHERE l.id = ?`
    )
    .get(wh.hub_id) as any;

  const itemsRaw = db
    .prepare(
      `SELECT ws.*, p.sku, p.name, p.category_id, p.is_loose, p.base_unit, p.pack_label, p.pack_size_milli,
              c.name as category_name,
              gp.sales_unit, gp.rate_paise,
              i.available_qty, i.available_qty_milli
       FROM warehouse_stock ws
       JOIN products p ON p.id = ws.product_id
       JOIN categories c ON c.id = p.category_id
       LEFT JOIN godown_products gp ON gp.location_id = ws.hub_id AND gp.product_id = ws.product_id
       LEFT JOIN inventory i ON i.location_id = ws.hub_id AND i.product_id = ws.product_id
       WHERE ws.warehouse_id = ? AND ws.qty_milli > 0
       ORDER BY p.sku ASC`
    )
    .all(warehouseId) as any[];

  const items: WarehouseStockItem[] = itemsRaw.map((r) => {
    const isLoose = r.is_loose === 1;
    const unit = isLoose ? r.base_unit : (r.sales_unit || r.base_unit || 'Bag');
    const qtyMilli = Number(r.qty_milli || 0);
    const ratePaise = Number(r.rate_paise || 0);
    const hubAvailableMilli = isLoose
      ? Number(r.available_qty_milli ?? (r.available_qty || 0) * 1000)
      : Number(r.available_qty || 0) * 1000;
    return {
      id: r.id,
      warehouseId: r.warehouse_id,
      hubId: r.hub_id,
      productId: r.product_id,
      sku: r.sku,
      name: r.name,
      categoryId: r.category_id,
      categoryName: r.category_name,
      unit,
      isLoose,
      packLabel: r.pack_label ?? null,
      packSizeMilli: r.pack_size_milli ?? null,
      qtyMilli,
      displayQty: formatWarehouseQty(qtyMilli, unit, isLoose),
      ratePaise,
      valuePaise: computeStockValuePaise(qtyMilli, ratePaise, isLoose),
      hubAvailableMilli,
      updatedBy: r.updated_by ?? null,
      updatedAt: r.updated_at,
    };
  });

  const ledgerRaw = db
    .prepare(
      `SELECT l.*, p.sku, p.name as product_name, p.is_loose, p.base_unit, gp.sales_unit
       FROM warehouse_stock_ledger l
       JOIN products p ON p.id = l.product_id
       LEFT JOIN godown_products gp ON gp.location_id = l.hub_id AND gp.product_id = l.product_id
       WHERE l.warehouse_id = ?
       ORDER BY l.created_at DESC, l.rowid DESC
       LIMIT 100`
    )
    .all(warehouseId) as any[];

  const ledger: WarehouseLedgerEntry[] = ledgerRaw.map((f) => ({
    id: f.id,
    warehouseId: f.warehouse_id,
    hubId: f.hub_id,
    productId: f.product_id,
    sku: f.sku,
    productName: f.product_name,
    unit: f.is_loose === 1 ? f.base_unit : f.sales_unit || f.base_unit,
    isLoose: f.is_loose === 1,
    eventType: f.event_type as WarehouseEventType,
    qtyDeltaMilli: Number(f.qty_delta_milli),
    balanceAfterMilli: Number(f.balance_after_milli),
    refType: f.ref_type ?? null,
    refId: f.ref_id ?? null,
    note: f.note ?? null,
    actorId: f.actor_id ?? null,
    actorName: f.actor_name ?? null,
    actorCode: f.actor_code ?? null,
    createdAt: f.created_at,
  }));

  return {
    warehouse: {
      id: wh.id,
      code: wh.code,
      hubId: wh.hub_id,
      hubCode: hub?.code || '',
      hubName: hub?.name || '',
      adminName: hub?.admin_name || null,
      activeStaffCount: Number(hub?.active_staff_count || 0),
      name: wh.name,
      spaceTag: wh.space_tag ?? null,
      spaceNotes: wh.space_notes ?? null,
      isPrimary: wh.is_primary === 1,
      isActive: wh.is_active === 1,
      skuCount: items.length,
      totalValuePaise: items.reduce((s, it) => s + it.valuePaise, 0),
    },
    items,
    ledger,
  };
}

export function searchWarehouseSkuPicker(
  warehouseId: string,
  filters: { search?: string; category?: string },
  actor: AuthenticatedUser
): WarehousePickerSku[] {
  const db = getDb();
  const wh = getWarehouseOrThrow(db, warehouseId);
  ensureHubAccess(actor, wh.hub_id);

  const conditions: string[] = ['p.is_active = 1'];
  const params: any[] = [];
  if (filters.category && filters.category !== 'ALL') {
    conditions.push('p.category_id = ?');
    params.push(filters.category);
  }
  if (filters.search?.trim()) {
    const q = `%${filters.search.trim().toLowerCase()}%`;
    conditions.push('(LOWER(p.sku) LIKE ? OR LOWER(p.name) LIKE ?)');
    params.push(q, q);
  }

  const prods = db
    .prepare(
      `SELECT p.*, c.name as category_name,
              gp.sales_unit, gp.rate_paise as hub_rate_paise,
              i.available_qty, i.available_qty_milli,
              (SELECT gp2.rate_paise FROM godown_products gp2 WHERE gp2.product_id = p.id LIMIT 1) as fallback_rate_paise,
              (SELECT gp2.sales_unit FROM godown_products gp2 WHERE gp2.product_id = p.id LIMIT 1) as fallback_sales_unit
       FROM products p
       JOIN categories c ON c.id = p.category_id
       LEFT JOIN godown_products gp ON gp.location_id = ? AND gp.product_id = p.id
       LEFT JOIN inventory i ON i.location_id = ? AND i.product_id = p.id
       WHERE ${conditions.join(' AND ')}
       ORDER BY p.sku ASC`
    )
    .all(wh.hub_id, wh.hub_id, ...params) as any[];

  const hubStocks = db
    .prepare(
      `SELECT ws.warehouse_id, ws.product_id, ws.qty_milli, w.code, w.name
       FROM warehouse_stock ws
       JOIN warehouses w ON w.id = ws.warehouse_id AND w.is_active = 1
       WHERE ws.hub_id = ? AND ws.qty_milli > 0`
    )
    .all(wh.hub_id) as any[];

  const stockByProd = new Map<string, Array<{ warehouseId: string; code: string; name: string; qtyMilli: number }>>();
  for (const s of hubStocks) {
    const list = stockByProd.get(s.product_id) ?? [];
    list.push({ warehouseId: s.warehouse_id, code: s.code, name: s.name, qtyMilli: Number(s.qty_milli) });
    stockByProd.set(s.product_id, list);
  }

  return prods.map((p) => {
    const isLoose = p.is_loose === 1;
    const unit = isLoose ? p.base_unit : (p.sales_unit || p.fallback_sales_unit || p.base_unit || 'Bag');
    const ratePaise = Number(p.hub_rate_paise ?? p.fallback_rate_paise ?? 0);
    const hubAvailableMilli = isLoose
      ? Number(p.available_qty_milli ?? (p.available_qty || 0) * 1000)
      : Number(p.available_qty || 0) * 1000;

    const placements = stockByProd.get(p.id) ?? [];
    const inThis = placements.find((x) => x.warehouseId === warehouseId);
    const others = placements.filter((x) => x.warehouseId !== warehouseId);

    const status = inThis ? 'IN_THIS_WH' : others.length > 0 ? 'IN_OTHER_WH' : 'UNASSIGNED';

    return {
      productId: p.id,
      sku: p.sku,
      name: p.name,
      categoryId: p.category_id,
      categoryName: p.category_name,
      unit,
      isLoose,
      packLabel: p.pack_label ?? null,
      packSizeMilli: p.pack_size_milli ?? null,
      ratePaise,
      hubAvailableMilli,
      status,
      currentQtyMilli: inThis?.qtyMilli ?? 0,
      sources: others,
    };
  });
}

export function assignProductToWarehouse(
  warehouseId: string,
  input: { productId: string; qtyMilli: number; note?: string | null; idempotencyKey?: string },
  actor: AuthenticatedUser
) {
  if (actor.role !== 'SUPER_ADMIN' && actor.role !== 'LOCATION_ADMIN') {
    throw new AppError(403, 'Only Super Admin or Hub Admin can assign products to warehouses');
  }
  if (!Number.isInteger(input.qtyMilli) || input.qtyMilli <= 0) {
    throw new AppError(400, 'qtyMilli must be a positive integer');
  }

  const db = getDb();
  let result: any = null;
  let hubId = '';
  let sku = '';

  db.transaction(() => {
    if (input.idempotencyKey) {
      const idem = db
        .prepare('SELECT entity_id FROM idempotency_records WHERE key = ?')
        .get(input.idempotencyKey) as { entity_id: string } | undefined;
      if (idem) {
        result = JSON.parse(idem.entity_id);
        return;
      }
    }

    const wh = getWarehouseOrThrow(db, warehouseId);
    ensureHubAccess(actor, wh.hub_id);
    hubId = wh.hub_id;

    const prod = db.prepare('SELECT * FROM products WHERE id = ? AND is_active = 1').get(input.productId) as any;
    if (!prod) throw new AppError(404, 'Master product not found');
    sku = prod.sku;

    const existingWs = db
      .prepare('SELECT id, qty_milli FROM warehouse_stock WHERE warehouse_id = ? AND product_id = ?')
      .get(warehouseId, input.productId) as { id: string; qty_milli: number } | undefined;
    if (existingWs && existingWs.qty_milli > 0) {
      throw new AppError(409, `${prod.sku} is already assigned to ${wh.code}`);
    }

    const hub = db.prepare('SELECT id, code FROM locations WHERE id = ?').get(wh.hub_id) as any;

    // Ensure godown_products & inventory rows exist for this hub
    let gp = db
      .prepare('SELECT * FROM godown_products WHERE location_id = ? AND product_id = ?')
      .get(wh.hub_id, input.productId) as any;

    if (!gp) {
      const tpl = db.prepare('SELECT * FROM godown_products WHERE product_id = ? LIMIT 1').get(input.productId) as any;
      const gpId = `gp_${String(hub.code).toLowerCase()}_${input.productId}`;
      db.prepare(
        `INSERT INTO godown_products (
           id, location_id, product_id, sales_unit, base_unit, conversion_factor_millis,
           allow_fractional_sales_unit, min_order_qty, max_order_qty, shipping_weight_grams, rate_paise, is_enabled
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
      ).run(
        gpId,
        wh.hub_id,
        input.productId,
        prod.is_loose === 1 ? prod.base_unit : (tpl?.sales_unit || 'Bag'),
        prod.base_unit,
        prod.is_loose === 1 ? 1000 : (tpl?.conversion_factor_millis || 25000),
        prod.is_loose === 1 ? 1 : 0,
        tpl?.min_order_qty || 1,
        tpl?.max_order_qty || 500,
        tpl?.shipping_weight_grams || 25000,
        tpl?.rate_paise || 100000
      );
      gp = db.prepare('SELECT * FROM godown_products WHERE id = ?').get(gpId);
    } else if (gp.is_enabled !== 1 || gp.is_archived === 1) {
      db.prepare('UPDATE godown_products SET is_enabled = 1, is_archived = 0, updated_at = datetime(\'now\') WHERE id = ?').run(gp.id);
    }

    let inv = db
      .prepare('SELECT * FROM inventory WHERE location_id = ? AND product_id = ?')
      .get(wh.hub_id, input.productId) as any;
    if (!inv) {
      db.prepare(
        `INSERT INTO inventory (id, godown_product_id, location_id, product_id, available_qty, reserved_qty, available_qty_milli, reserved_qty_milli, low_stock_threshold)
         VALUES (?, ?, ?, ?, 0, 0, 0, 0, 15)`
      ).run(uuidv4(), gp.id, wh.hub_id, input.productId);
      inv = db.prepare('SELECT * FROM inventory WHERE location_id = ? AND product_id = ?').get(wh.hub_id, input.productId);
    }

    const isLoose = prod.is_loose === 1;
    const currInvMilli = isLoose
      ? Number(inv.available_qty_milli ?? inv.available_qty * 1000)
      : Number(inv.available_qty || 0) * 1000;
    const nextInvMilli = currInvMilli + input.qtyMilli;
    const nextInvInt = Math.floor(nextInvMilli / 1000);

    db.prepare(`UPDATE inventory SET available_qty = ?, available_qty_milli = ?, updated_at = datetime('now') WHERE id = ?`).run(
      nextInvInt,
      nextInvMilli,
      inv.id
    );

    db.prepare(
      `INSERT INTO stock_ledger (
         id, location_id, godown_product_id, product_id, change_type,
         delta_available_qty, delta_reserved_qty, after_available_qty, after_reserved_qty,
         qty_delta_milli, after_available_qty_milli, after_reserved_qty_milli,
         reference_id, reason, actor_id
       ) VALUES (?, ?, ?, ?, 'ADJUSTMENT', ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      uuidv4(),
      wh.hub_id,
      gp.id,
      input.productId,
      nextInvInt - inv.available_qty,
      nextInvInt,
      inv.reserved_qty,
      input.qtyMilli,
      nextInvMilli,
      Number(inv.reserved_qty_milli ?? inv.reserved_qty * 1000),
      warehouseId,
      `Warehouse Map assign to ${wh.code}${input.note ? `: ${input.note}` : ''}`,
      actor.id
    );

    const wsId = existingWs?.id || uuidv4();
    db.prepare(
      `INSERT INTO warehouse_stock (id, warehouse_id, hub_id, product_id, qty_milli, updated_by, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(warehouse_id, product_id) DO UPDATE SET qty_milli = excluded.qty_milli, updated_by = excluded.updated_by, updated_at = datetime('now')`
    ).run(wsId, warehouseId, wh.hub_id, input.productId, input.qtyMilli, actor.staffCode || actor.name);

    db.prepare(
      `INSERT INTO warehouse_stock_ledger (
         id, warehouse_id, hub_id, product_id, event_type, qty_delta_milli, balance_after_milli,
         ref_type, ref_id, note, actor_id, actor_name, actor_code
       ) VALUES (?, ?, ?, ?, 'ASSIGN_IN', ?, ?, 'WAREHOUSE_ASSIGN', ?, ?, ?, ?, ?)`
    ).run(
      uuidv4(),
      warehouseId,
      wh.hub_id,
      input.productId,
      input.qtyMilli,
      input.qtyMilli,
      warehouseId,
      input.note?.trim() || `Assigned to ${wh.code}`,
      actor.id,
      actor.name,
      actor.staffCode || null
    );

    recordAudit({
      actorId: actor.id,
      actorRole: actor.role,
      locationId: wh.hub_id,
      action: 'WAREHOUSE_PRODUCT_ASSIGNED',
      entityType: 'WAREHOUSE_STOCK',
      entityId: wsId,
      details: { warehouseCode: wh.code, sku: prod.sku, qtyMilli: input.qtyMilli },
    });

    result = { ok: true, warehouseId, productId: input.productId, qtyMilli: input.qtyMilli };
    if (input.idempotencyKey) {
      db.prepare('INSERT OR IGNORE INTO idempotency_records (key, entity_type, entity_id) VALUES (?, ?, ?)').run(
        input.idempotencyKey,
        'WAREHOUSE_ASSIGN',
        JSON.stringify(result)
      );
    }
  })();

  if (hubId) {
    broadcastMapEvent({ hubId, warehouseId, eventType: 'ASSIGN_IN', sku, deltaMilli: input.qtyMilli });
  }
  return result;
}

export function transferBetweenWarehouses(
  input: {
    sourceWarehouseId: string;
    targetWarehouseId: string;
    productId: string;
    qtyMilli: number;
    mode: 'SPLIT' | 'MOVE_ALL';
    note?: string | null;
    idempotencyKey?: string;
  },
  actor: AuthenticatedUser
) {
  if (actor.role !== 'SUPER_ADMIN' && actor.role !== 'LOCATION_ADMIN') {
    throw new AppError(403, 'Only Super Admin or Hub Admin can move or split stock between warehouses');
  }
  if (input.sourceWarehouseId === input.targetWarehouseId) {
    throw new AppError(400, 'Source and target warehouses must be different');
  }
  if (!Number.isInteger(input.qtyMilli) || input.qtyMilli <= 0) {
    throw new AppError(400, 'Transfer qtyMilli must be positive');
  }

  const db = getDb();
  let result: any = null;
  let hubId = '';
  let sku = '';

  db.transaction(() => {
    if (input.idempotencyKey) {
      const idem = db
        .prepare('SELECT entity_id FROM idempotency_records WHERE key = ?')
        .get(input.idempotencyKey) as { entity_id: string } | undefined;
      if (idem) {
        result = JSON.parse(idem.entity_id);
        return;
      }
    }

    const srcWh = getWarehouseOrThrow(db, input.sourceWarehouseId);
    const dstWh = getWarehouseOrThrow(db, input.targetWarehouseId);
    if (srcWh.hub_id !== dstWh.hub_id) {
      throw new AppError(403, 'Warehouse Map transfers are restricted within the same hub');
    }
    ensureHubAccess(actor, srcWh.hub_id);
    hubId = srcWh.hub_id;

    const prod = db.prepare('SELECT id, sku FROM products WHERE id = ?').get(input.productId) as any;
    if (!prod) throw new AppError(404, 'Product not found');
    sku = prod.sku;

    const srcStock = db
      .prepare('SELECT * FROM warehouse_stock WHERE warehouse_id = ? AND product_id = ?')
      .get(input.sourceWarehouseId, input.productId) as any;

    if (!srcStock || srcStock.qty_milli <= 0) {
      throw new AppError(409, `${prod.sku} has no stock in ${srcWh.code}`);
    }
    const moveMilli = input.mode === 'MOVE_ALL' ? Number(srcStock.qty_milli) : input.qtyMilli;
    if (moveMilli > Number(srcStock.qty_milli)) {
      throw new AppError(409, `Insufficient stock in ${srcWh.code} to split ${moveMilli / 1000}`);
    }

    const srcAfterMilli = Number(srcStock.qty_milli) - moveMilli;
    if (srcAfterMilli === 0) {
      db.prepare('DELETE FROM warehouse_stock WHERE id = ?').run(srcStock.id);
    } else {
      db.prepare(`UPDATE warehouse_stock SET qty_milli = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?`).run(
        srcAfterMilli,
        actor.staffCode || actor.name,
        srcStock.id
      );
    }

    const dstStock = db
      .prepare('SELECT * FROM warehouse_stock WHERE warehouse_id = ? AND product_id = ?')
      .get(input.targetWarehouseId, input.productId) as any;
    const dstAfterMilli = Number(dstStock?.qty_milli || 0) + moveMilli;

    db.prepare(
      `INSERT INTO warehouse_stock (id, warehouse_id, hub_id, product_id, qty_milli, updated_by, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(warehouse_id, product_id) DO UPDATE SET qty_milli = excluded.qty_milli, updated_by = excluded.updated_by, updated_at = datetime('now')`
    ).run(dstStock?.id || uuidv4(), input.targetWarehouseId, hubId, input.productId, dstAfterMilli, actor.staffCode || actor.name);

    const refId = uuidv4();
    const outEvent: WarehouseEventType = srcAfterMilli === 0 ? 'MOVE_OUT' : 'SPLIT_OUT';
    const inEvent: WarehouseEventType = srcAfterMilli === 0 ? 'MOVE_IN' : 'SPLIT_IN';

    db.prepare(
      `INSERT INTO warehouse_stock_ledger (
         id, warehouse_id, hub_id, product_id, event_type, qty_delta_milli, balance_after_milli,
         ref_type, ref_id, note, actor_id, actor_name, actor_code
       ) VALUES (?, ?, ?, ?, ?, ?, ?, 'WAREHOUSE_TRANSFER', ?, ?, ?, ?, ?)`
    ).run(
      uuidv4(),
      input.sourceWarehouseId,
      hubId,
      input.productId,
      outEvent,
      -moveMilli,
      srcAfterMilli,
      refId,
      input.note?.trim() || `${outEvent === 'MOVE_OUT' ? 'Moved' : 'Split'} to ${dstWh.code}`,
      actor.id,
      actor.name,
      actor.staffCode || null
    );

    db.prepare(
      `INSERT INTO warehouse_stock_ledger (
         id, warehouse_id, hub_id, product_id, event_type, qty_delta_milli, balance_after_milli,
         ref_type, ref_id, note, actor_id, actor_name, actor_code
       ) VALUES (?, ?, ?, ?, ?, ?, ?, 'WAREHOUSE_TRANSFER', ?, ?, ?, ?, ?)`
    ).run(
      uuidv4(),
      input.targetWarehouseId,
      hubId,
      input.productId,
      inEvent,
      moveMilli,
      dstAfterMilli,
      refId,
      input.note?.trim() || `${inEvent === 'MOVE_IN' ? 'Moved' : 'Split'} from ${srcWh.code}`,
      actor.id,
      actor.name,
      actor.staffCode || null
    );

    recordAudit({
      actorId: actor.id,
      actorRole: actor.role,
      locationId: hubId,
      action: srcAfterMilli === 0 ? 'WAREHOUSE_STOCK_MOVED' : 'WAREHOUSE_STOCK_SPLIT',
      entityType: 'WAREHOUSE_STOCK',
      entityId: refId,
      details: {
        fromWarehouse: srcWh.code,
        toWarehouse: dstWh.code,
        sku: prod.sku,
        qtyMilli: moveMilli,
      },
    });

    result = {
      ok: true,
      sourceWarehouseId: input.sourceWarehouseId,
      targetWarehouseId: input.targetWarehouseId,
      productId: input.productId,
      qtyMilli: moveMilli,
      sourceAfterMilli: srcAfterMilli,
      targetAfterMilli: dstAfterMilli,
    };

    if (input.idempotencyKey) {
      db.prepare('INSERT OR IGNORE INTO idempotency_records (key, entity_type, entity_id) VALUES (?, ?, ?)').run(
        input.idempotencyKey,
        'WAREHOUSE_TRANSFER',
        JSON.stringify(result)
      );
    }
  })();

  if (hubId) {
    broadcastMapEvent({
      hubId,
      warehouseId: input.targetWarehouseId,
      eventType: 'SPLIT_IN',
      sku,
      deltaMilli: input.qtyMilli,
    });
  }
  return result;
}

export function quickAdjustWarehouseStock(
  warehouseId: string,
  input: {
    productId: string;
    direction: 'IN' | 'OUT';
    qtyMilli: number;
    note?: string | null;
    idempotencyKey?: string;
  },
  actor: AuthenticatedUser
) {
  if (!Number.isInteger(input.qtyMilli) || input.qtyMilli <= 0) {
    throw new AppError(400, 'qtyMilli must be positive');
  }
  const db = getDb();
  let result: any = null;
  let hubId = '';
  let sku = '';

  db.transaction(() => {
    if (input.idempotencyKey) {
      const idem = db
        .prepare('SELECT entity_id FROM idempotency_records WHERE key = ?')
        .get(input.idempotencyKey) as { entity_id: string } | undefined;
      if (idem) {
        result = JSON.parse(idem.entity_id);
        return;
      }
    }

    const wh = getWarehouseOrThrow(db, warehouseId);
    ensureHubAccess(actor, wh.hub_id);
    hubId = wh.hub_id;

    const prod = db.prepare('SELECT * FROM products WHERE id = ?').get(input.productId) as any;
    if (!prod) throw new AppError(404, 'Product not found');
    sku = prod.sku;

    const ws = db
      .prepare('SELECT * FROM warehouse_stock WHERE warehouse_id = ? AND product_id = ?')
      .get(warehouseId, input.productId) as any;
    if (!ws) throw new AppError(404, `${prod.sku} is not placed in ${wh.code}`);

    const signedDelta = input.direction === 'IN' ? input.qtyMilli : -input.qtyMilli;
    const nextWsMilli = Number(ws.qty_milli) + signedDelta;
    if (nextWsMilli < 0) {
      throw new AppError(409, `Insufficient stock in ${wh.code} for ${prod.sku}`);
    }

    const inv = db
      .prepare('SELECT * FROM inventory WHERE location_id = ? AND product_id = ?')
      .get(hubId, input.productId) as any;
    if (!inv) throw new AppError(404, `Hub inventory record missing for ${prod.sku}`);

    const isLoose = prod.is_loose === 1;
    const currInvMilli = isLoose
      ? Number(inv.available_qty_milli ?? inv.available_qty * 1000)
      : Number(inv.available_qty || 0) * 1000;
    const nextInvMilli = currInvMilli + signedDelta;
    if (nextInvMilli < 0) {
      throw new AppError(409, `Insufficient hub inventory for ${prod.sku}`);
    }

    if (nextWsMilli === 0) {
      db.prepare('DELETE FROM warehouse_stock WHERE id = ?').run(ws.id);
    } else {
      db.prepare(`UPDATE warehouse_stock SET qty_milli = ?, updated_by = ?, updated_at = datetime('now') WHERE id = ?`).run(
        nextWsMilli,
        actor.staffCode || actor.name,
        ws.id
      );
    }

    const nextInvInt = Math.floor(nextInvMilli / 1000);
    db.prepare(`UPDATE inventory SET available_qty = ?, available_qty_milli = ?, updated_at = datetime('now') WHERE id = ?`).run(
      nextInvInt,
      nextInvMilli,
      inv.id
    );

    db.prepare(
      `INSERT INTO stock_ledger (
         id, location_id, godown_product_id, product_id, change_type,
         delta_available_qty, delta_reserved_qty, after_available_qty, after_reserved_qty,
         qty_delta_milli, after_available_qty_milli, after_reserved_qty_milli,
         reference_id, reason, actor_id
       ) VALUES (?, ?, ?, ?, 'ADJUSTMENT', ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      uuidv4(),
      hubId,
      inv.godown_product_id,
      input.productId,
      nextInvInt - inv.available_qty,
      nextInvInt,
      inv.reserved_qty,
      signedDelta,
      nextInvMilli,
      Number(inv.reserved_qty_milli ?? inv.reserved_qty * 1000),
      warehouseId,
      `Warehouse Map Quick ${input.direction} (${wh.code})${input.note ? `: ${input.note}` : ''}`,
      actor.id
    );

    const eventType: WarehouseEventType = input.direction === 'IN' ? 'QUICK_IN' : 'QUICK_OUT';
    db.prepare(
      `INSERT INTO warehouse_stock_ledger (
         id, warehouse_id, hub_id, product_id, event_type, qty_delta_milli, balance_after_milli,
         ref_type, ref_id, note, actor_id, actor_name, actor_code
       ) VALUES (?, ?, ?, ?, ?, ?, ?, 'QUICK_ADJUST', ?, ?, ?, ?, ?)`
    ).run(
      uuidv4(),
      warehouseId,
      hubId,
      input.productId,
      eventType,
      signedDelta,
      nextWsMilli,
      warehouseId,
      input.note?.trim() || `Quick ${input.direction}`,
      actor.id,
      actor.name,
      actor.staffCode || null
    );

    recordAudit({
      actorId: actor.id,
      actorRole: actor.role,
      locationId: hubId,
      action: input.direction === 'IN' ? 'WAREHOUSE_QUICK_IN' : 'WAREHOUSE_QUICK_OUT',
      entityType: 'WAREHOUSE_STOCK',
      entityId: warehouseId,
      details: { warehouseCode: wh.code, sku: prod.sku, deltaMilli: signedDelta, afterMilli: nextWsMilli },
    });

    result = { ok: true, warehouseId, productId: input.productId, balanceAfterMilli: nextWsMilli };
    if (input.idempotencyKey) {
      db.prepare('INSERT OR IGNORE INTO idempotency_records (key, entity_type, entity_id) VALUES (?, ?, ?)').run(
        input.idempotencyKey,
        'WAREHOUSE_QUICK_ADJUST',
        JSON.stringify(result)
      );
    }
  })();

  if (hubId) {
    broadcastMapEvent({
      hubId,
      warehouseId,
      eventType: input.direction === 'IN' ? 'QUICK_IN' : 'QUICK_OUT',
      sku,
      deltaMilli: input.direction === 'IN' ? input.qtyMilli : -input.qtyMilli,
    });
  }
  return result;
}

export function saveCanvasLayouts(
  layouts: Array<{ nodeKey: string; x: number; y: number }>,
  actor: AuthenticatedUser
) {
  const db = getDb();
  const stmt = db.prepare(
    `INSERT INTO canvas_node_layouts (node_key, x, y, updated_by, updated_at)
     VALUES (?, ?, ?, ?, datetime('now'))
     ON CONFLICT(node_key) DO UPDATE SET x = excluded.x, y = excluded.y, updated_by = excluded.updated_by, updated_at = datetime('now')`
  );
  db.transaction(() => {
    for (const l of layouts) {
      stmt.run(l.nodeKey, l.x, l.y, actor.id);
    }
  })();
  return { ok: true, count: layouts.length };
}

export function createCanvasNote(
  input: { hubId?: string | null; text: string; colorTone?: CanvasNoteTone },
  actor: AuthenticatedUser
): CanvasNote {
  if (actor.role !== 'SUPER_ADMIN' && actor.role !== 'LOCATION_ADMIN') {
    throw new AppError(403, 'Only Super Admin or Hub Admin can create canvas notes');
  }
  const resolvedHubId = actor.role === 'LOCATION_ADMIN' ? actor.locationId : (input.hubId || null);
  const db = getDb();
  const id = `note_${uuidv4().slice(0, 8)}`;
  const tone: CanvasNoteTone = input.colorTone || 'ochre';

  db.prepare(
    `INSERT INTO canvas_notes (id, hub_id, text, color_tone, created_by, created_by_name)
     VALUES (?, ?, ?, ?, ?, ?)`
  ).run(id, resolvedHubId, input.text.trim() || 'New note', tone, actor.id, actor.name);

  const row = db.prepare('SELECT * FROM canvas_notes WHERE id = ?').get(id) as any;
  return {
    id: row.id,
    hubId: row.hub_id ?? null,
    text: row.text,
    colorTone: row.color_tone,
    createdBy: row.created_by ?? null,
    createdByName: row.created_by_name ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function updateCanvasNote(
  noteId: string,
  input: { text?: string; colorTone?: CanvasNoteTone },
  actor: AuthenticatedUser
): CanvasNote {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM canvas_notes WHERE id = ?').get(noteId) as any;
  if (!existing) throw new AppError(404, 'Note not found');
  if (existing.hub_id) ensureHubAccess(actor, existing.hub_id);

  const nextText = input.text !== undefined ? input.text : existing.text;
  const nextTone = input.colorTone ?? existing.color_tone;
  db.prepare(`UPDATE canvas_notes SET text = ?, color_tone = ?, updated_at = datetime('now') WHERE id = ?`).run(
    nextText,
    nextTone,
    noteId
  );

  const row = db.prepare('SELECT * FROM canvas_notes WHERE id = ?').get(noteId) as any;
  return {
    id: row.id,
    hubId: row.hub_id ?? null,
    text: row.text,
    colorTone: row.color_tone,
    createdBy: row.created_by ?? null,
    createdByName: row.created_by_name ?? null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

export function deleteCanvasNote(noteId: string, actor: AuthenticatedUser) {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM canvas_notes WHERE id = ?').get(noteId) as any;
  if (!existing) throw new AppError(404, 'Note not found');
  if (existing.hub_id) ensureHubAccess(actor, existing.hub_id);

  db.transaction(() => {
    db.prepare('DELETE FROM canvas_notes WHERE id = ?').run(noteId);
    db.prepare('DELETE FROM canvas_node_layouts WHERE node_key = ?').run(`note:${noteId}`);
  })();
  return { ok: true };
}

/**
 * Best-effort sync hook for existing sales/returns/GRN flows so open Warehouse Map
 * tabs animate stock particles without requiring warehouse selection during checkout.
 */
export function syncWarehouseStockFromHubEvent(
  db: any,
  input: {
    hubId: string;
    productId: string;
    deltaMilli: number;
    eventType: WarehouseEventType;
    refType?: string;
    refId?: string;
    note?: string;
    actorId?: string;
    actorName?: string;
    actorCode?: string | null;
  }
): void {
  if (!input.deltaMilli) return;
  const whTableExists = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='warehouses'")
    .get();
  if (!whTableExists) return;

  let touchedWarehouseId: string | undefined;

  if (input.deltaMilli > 0) {
    // Credit existing warehouse holding this SKU, else primary warehouse of hub
    const existing = db
      .prepare(
        `SELECT ws.warehouse_id, ws.qty_milli
         FROM warehouse_stock ws
         JOIN warehouses w ON w.id = ws.warehouse_id AND w.is_active = 1
         WHERE ws.hub_id = ? AND ws.product_id = ?
         ORDER BY w.is_primary DESC, ws.qty_milli DESC LIMIT 1`
      )
      .get(input.hubId, input.productId) as any;
    const primary = existing
      ? null
      : (db
          .prepare('SELECT id FROM warehouses WHERE hub_id = ? AND is_primary = 1 AND is_active = 1 LIMIT 1')
          .get(input.hubId) as any);
    const targetWhId = existing?.warehouse_id || primary?.id;
    if (!targetWhId) return;

    const afterMilli = Number(existing?.qty_milli || 0) + input.deltaMilli;
    db.prepare(
      `INSERT INTO warehouse_stock (id, warehouse_id, hub_id, product_id, qty_milli, updated_by, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, datetime('now'))
       ON CONFLICT(warehouse_id, product_id) DO UPDATE SET qty_milli = excluded.qty_milli, updated_by = excluded.updated_by, updated_at = datetime('now')`
    ).run(uuidv4(), targetWhId, input.hubId, input.productId, afterMilli, input.actorCode || input.actorName || 'system');

    db.prepare(
      `INSERT INTO warehouse_stock_ledger (
         id, warehouse_id, hub_id, product_id, event_type, qty_delta_milli, balance_after_milli,
         ref_type, ref_id, note, actor_id, actor_name, actor_code
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).run(
      uuidv4(),
      targetWhId,
      input.hubId,
      input.productId,
      input.eventType,
      input.deltaMilli,
      afterMilli,
      input.refType || null,
      input.refId || null,
      input.note || null,
      input.actorId || null,
      input.actorName || null,
      input.actorCode || null
    );
    touchedWarehouseId = targetWhId;
  } else {
    // Outgoing: deduct from largest shed first, splitting across sheds if needed
    let remainingOut = Math.abs(input.deltaMilli);
    const rows = db
      .prepare(
        `SELECT ws.id, ws.warehouse_id, ws.qty_milli
         FROM warehouse_stock ws
         JOIN warehouses w ON w.id = ws.warehouse_id AND w.is_active = 1
         WHERE ws.hub_id = ? AND ws.product_id = ? AND ws.qty_milli > 0
         ORDER BY ws.qty_milli DESC`
      )
      .all(input.hubId, input.productId) as any[];

    for (const r of rows) {
      if (remainingOut <= 0) break;
      const take = Math.min(remainingOut, Number(r.qty_milli));
      const after = Number(r.qty_milli) - take;
      if (after === 0) {
        db.prepare('DELETE FROM warehouse_stock WHERE id = ?').run(r.id);
      } else {
        db.prepare(`UPDATE warehouse_stock SET qty_milli = ?, updated_at = datetime('now') WHERE id = ?`).run(
          after,
          r.id
        );
      }
      db.prepare(
        `INSERT INTO warehouse_stock_ledger (
           id, warehouse_id, hub_id, product_id, event_type, qty_delta_milli, balance_after_milli,
           ref_type, ref_id, note, actor_id, actor_name, actor_code
         ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).run(
        uuidv4(),
        r.warehouse_id,
        input.hubId,
        input.productId,
        input.eventType,
        -take,
        after,
        input.refType || null,
        input.refId || null,
        input.note || null,
        input.actorId || null,
        input.actorName || null,
        input.actorCode || null
      );
      touchedWarehouseId = touchedWarehouseId || r.warehouse_id;
      remainingOut -= take;
    }
  }

  if (touchedWarehouseId) {
    broadcastMapEvent({
      hubId: input.hubId,
      warehouseId: touchedWarehouseId,
      eventType: input.eventType,
      deltaMilli: input.deltaMilli,
    });
  }
}
