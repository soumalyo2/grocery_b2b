import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../database/db';
import { AppError } from './authService';
import { recordAudit } from './auditService';
import { sseHub } from './sseHub';
import type { UserRole } from '../../../shared/types';

export function adjustGodownStock(input: {
  locationId: string;
  godownProductId: string;
  deltaQty: number;
  reason: string;
  actorId: string;
  actorRole: UserRole;
}) {
  const db = getDb();
  let updated: any;

  db.transaction(() => {
    const inv = db
      .prepare('SELECT * FROM inventory WHERE godown_product_id = ? AND location_id = ?')
      .get(input.godownProductId, input.locationId) as any;

    if (!inv) {
      throw new AppError(404, 'Inventory record not found for this godown');
    }

    const nextAvailable = inv.available_qty + input.deltaQty;
    if (nextAvailable < 0) {
      throw new AppError(400, `Stock cannot become negative. Current available: ${inv.available_qty}`);
    }

    db.prepare(`
      UPDATE inventory SET available_qty = ?, updated_at = datetime('now') WHERE id = ?
    `).run(nextAvailable, inv.id);

    db.prepare(`
      INSERT INTO stock_ledger (
        id, location_id, godown_product_id, product_id, change_type,
        delta_available_qty, delta_reserved_qty, after_available_qty, after_reserved_qty,
        reference_id, reason, actor_id
      ) VALUES (?, ?, ?, ?, 'ADJUSTMENT', ?, 0, ?, ?, NULL, ?, ?)
    `).run(
      uuidv4(),
      input.locationId,
      input.godownProductId,
      inv.product_id,
      input.deltaQty,
      nextAvailable,
      inv.reserved_qty,
      input.reason,
      input.actorId
    );

    recordAudit({
      actorId: input.actorId,
      actorRole: input.actorRole,
      locationId: input.locationId,
      action: 'STOCK_ADJUSTED',
      entityType: 'INVENTORY',
      entityId: inv.id,
      details: {
        godownProductId: input.godownProductId,
        deltaQty: input.deltaQty,
        afterAvailableQty: nextAvailable,
        reason: input.reason,
      },
    });

    updated = db.prepare('SELECT * FROM inventory WHERE id = ?').get(inv.id);
  })();

  sseHub.broadcast({
    type: 'STOCK_UPDATED',
    locationId: input.locationId,
    timestamp: new Date().toISOString(),
  });

  return updated;
}

export function transferGodownStock(input: {
  fromLocationId: string;
  toLocationId: string;
  productId: string;
  qty: number;
  reason: string;
  actorId: string;
}) {
  if (input.fromLocationId === input.toLocationId) {
    throw new AppError(400, 'Source and destination godowns must be different');
  }
  const db = getDb();

  db.transaction(() => {
    const srcInv = db
      .prepare('SELECT * FROM inventory WHERE location_id = ? AND product_id = ?')
      .get(input.fromLocationId, input.productId) as any;
    const dstInv = db
      .prepare('SELECT * FROM inventory WHERE location_id = ? AND product_id = ?')
      .get(input.toLocationId, input.productId) as any;

    if (!srcInv || !dstInv) {
      throw new AppError(404, 'Product inventory not found at source or destination godown');
    }
    if (srcInv.available_qty < input.qty) {
      throw new AppError(409, `Insufficient stock at source godown (available: ${srcInv.available_qty})`);
    }

    const srcAfter = srcInv.available_qty - input.qty;
    const dstAfter = dstInv.available_qty + input.qty;
    const refId = uuidv4();

    db.prepare(`UPDATE inventory SET available_qty = ?, updated_at = datetime('now') WHERE id = ?`).run(
      srcAfter,
      srcInv.id
    );
    db.prepare(`UPDATE inventory SET available_qty = ?, updated_at = datetime('now') WHERE id = ?`).run(
      dstAfter,
      dstInv.id
    );

    db.prepare(`
      INSERT INTO stock_ledger (
        id, location_id, godown_product_id, product_id, change_type,
        delta_available_qty, delta_reserved_qty, after_available_qty, after_reserved_qty,
        reference_id, reason, actor_id
      ) VALUES (?, ?, ?, ?, 'TRANSFER_OUT', ?, 0, ?, ?, ?, ?, ?)
    `).run(
      uuidv4(),
      input.fromLocationId,
      srcInv.godown_product_id,
      input.productId,
      -input.qty,
      srcAfter,
      srcInv.reserved_qty,
      refId,
      input.reason,
      input.actorId
    );

    db.prepare(`
      INSERT INTO stock_ledger (
        id, location_id, godown_product_id, product_id, change_type,
        delta_available_qty, delta_reserved_qty, after_available_qty, after_reserved_qty,
        reference_id, reason, actor_id
      ) VALUES (?, ?, ?, ?, 'TRANSFER_IN', ?, 0, ?, ?, ?, ?, ?)
    `).run(
      uuidv4(),
      input.toLocationId,
      dstInv.godown_product_id,
      input.productId,
      input.qty,
      dstAfter,
      dstInv.reserved_qty,
      refId,
      input.reason,
      input.actorId
    );

    recordAudit({
      actorId: input.actorId,
      actorRole: 'SUPER_ADMIN',
      locationId: input.fromLocationId,
      action: 'STOCK_TRANSFERRED',
      entityType: 'INVENTORY',
      entityId: refId,
      details: input,
    });
  })();

  sseHub.broadcast({ type: 'STOCK_UPDATED', locationId: input.fromLocationId, timestamp: new Date().toISOString() });
  sseHub.broadcast({ type: 'STOCK_UPDATED', locationId: input.toLocationId, timestamp: new Date().toISOString() });
}

export function breakPackToLoose(input: {
  godownId: string;
  looseProductId: string;
  packCount: number;
  actorId: string;
  actorRole: UserRole;
  idempotencyKey?: string;
}) {
  if (!Number.isInteger(input.packCount) || input.packCount <= 0) {
    throw new AppError(400, 'packCount must be a positive integer');
  }
  const db = getDb();

  let result: {
    looseProductId: string;
    sourceProductId: string;
    packCount: number;
    addedMilli: number;
    looseAvailableMilli: number;
    sourceAvailableQty: number;
    alreadyExisted?: boolean;
  } | null = null;

  db.transaction(() => {
    if (input.idempotencyKey) {
      const idem = db
        .prepare('SELECT entity_id FROM idempotency_records WHERE key = ?')
        .get(input.idempotencyKey) as { entity_id: string } | undefined;
      if (idem) {
        const parsed = JSON.parse(idem.entity_id);
        result = { ...parsed, alreadyExisted: true };
        return;
      }
    }

    const looseProd = db
      .prepare('SELECT * FROM products WHERE id = ?')
      .get(input.looseProductId) as any;
    if (!looseProd || looseProd.is_loose !== 1) {
      throw new AppError(400, 'Target product is not a Loose SKU');
    }
    if (!looseProd.source_product_id) {
      throw new AppError(400, `Loose SKU ${looseProd.sku} has no linked packaged source_product_id`);
    }
    const packSizeMilli = Number(looseProd.pack_size_milli || 0);
    if (!(packSizeMilli > 0)) {
      throw new AppError(400, `Loose SKU ${looseProd.sku} has invalid pack_size_milli`);
    }

    const srcInv = db
      .prepare('SELECT * FROM inventory WHERE location_id = ? AND product_id = ?')
      .get(input.godownId, looseProd.source_product_id) as any;
    const looseInv = db
      .prepare('SELECT * FROM inventory WHERE location_id = ? AND product_id = ?')
      .get(input.godownId, input.looseProductId) as any;

    if (!srcInv || !looseInv) {
      throw new AppError(404, 'Packaged source or Loose pool inventory record not found in this godown');
    }

    if (srcInv.available_qty < input.packCount) {
      throw new AppError(
        409,
        `Insufficient packaged stock to break open. Available: ${srcInv.available_qty}, requested: ${input.packCount}`
      );
    }

    const addedMilli = input.packCount * packSizeMilli;
    const nextSrcAvail = srcInv.available_qty - input.packCount;
    const nextSrcAvailMilli = nextSrcAvail * 1000;
    const currLooseMilli = Number(looseInv.available_qty_milli ?? looseInv.available_qty * 1000);
    const nextLooseMilli = currLooseMilli + addedMilli;
    const nextLooseInt = Math.floor(nextLooseMilli / 1000);
    const refId = uuidv4();

    db.prepare(`
      UPDATE inventory
      SET available_qty = ?, available_qty_milli = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(nextSrcAvail, nextSrcAvailMilli, srcInv.id);

    db.prepare(`
      UPDATE inventory
      SET available_qty = ?, available_qty_milli = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(nextLooseInt, nextLooseMilli, looseInv.id);

    db.prepare(`
      INSERT INTO stock_ledger (
        id, location_id, godown_product_id, product_id, change_type,
        delta_available_qty, delta_reserved_qty, after_available_qty, after_reserved_qty,
        qty_delta_milli, after_available_qty_milli, after_reserved_qty_milli, ledger_subtype,
        reference_id, reason, actor_id
      ) VALUES (?, ?, ?, ?, 'ADJUSTMENT', ?, 0, ?, ?, ?, ?, ?, 'PACK_BREAK_OUT', ?, ?, ?)
    `).run(
      uuidv4(),
      input.godownId,
      srcInv.godown_product_id,
      looseProd.source_product_id,
      -input.packCount,
      nextSrcAvail,
      srcInv.reserved_qty,
      -(input.packCount * 1000),
      nextSrcAvailMilli,
      Number(srcInv.reserved_qty_milli ?? srcInv.reserved_qty * 1000),
      refId,
      `PACK_BREAK_OUT to ${looseProd.sku} (${input.packCount} pack(s))`,
      input.actorId
    );

    db.prepare(`
      INSERT INTO stock_ledger (
        id, location_id, godown_product_id, product_id, change_type,
        delta_available_qty, delta_reserved_qty, after_available_qty, after_reserved_qty,
        qty_delta_milli, after_available_qty_milli, after_reserved_qty_milli, ledger_subtype,
        reference_id, reason, actor_id
      ) VALUES (?, ?, ?, ?, 'ADJUSTMENT', ?, 0, ?, ?, ?, ?, ?, 'PACK_BREAK_IN', ?, ?, ?)
    `).run(
      uuidv4(),
      input.godownId,
      looseInv.godown_product_id,
      input.looseProductId,
      nextLooseInt - looseInv.available_qty,
      nextLooseInt,
      looseInv.reserved_qty,
      addedMilli,
      nextLooseMilli,
      Number(looseInv.reserved_qty_milli ?? looseInv.reserved_qty * 1000),
      refId,
      `PACK_BREAK_IN from ${input.packCount} pack(s) (+${(addedMilli / 1000).toFixed(3)} ${looseProd.base_unit})`,
      input.actorId
    );

    recordAudit({
      actorId: input.actorId,
      actorRole: input.actorRole,
      locationId: input.godownId,
      action: 'PACK_BROKEN_TO_LOOSE',
      entityType: 'INVENTORY',
      entityId: refId,
      details: {
        looseProductId: input.looseProductId,
        sourceProductId: looseProd.source_product_id,
        packCount: input.packCount,
        addedMilli,
        looseAvailableMilli: nextLooseMilli,
        sourceAvailableQty: nextSrcAvail,
      },
    });

    result = {
      looseProductId: input.looseProductId,
      sourceProductId: looseProd.source_product_id,
      packCount: input.packCount,
      addedMilli,
      looseAvailableMilli: nextLooseMilli,
      sourceAvailableQty: nextSrcAvail,
    };

    if (input.idempotencyKey) {
      db.prepare('INSERT OR IGNORE INTO idempotency_records (key, entity_type, entity_id) VALUES (?, ?, ?)').run(
        input.idempotencyKey,
        'BREAK_PACK',
        JSON.stringify(result)
      );
    }
  })();

  if (result && !(result as any).alreadyExisted) {
    sseHub.broadcast({
      type: 'STOCK_UPDATED',
      locationId: input.godownId,
      timestamp: new Date().toISOString(),
    });
  }

  return result!;
}

export function listStockLedger(filters: { locationId?: string | null; limit?: number }) {
  const db = getDb();
  const where = filters.locationId ? 'WHERE sl.location_id = ?' : '';
  const params: any[] = filters.locationId ? [filters.locationId] : [];
  params.push(Math.min(Math.max(filters.limit || 120, 1), 500));

  const rows = db
    .prepare(`
      SELECT sl.*, l.name as location_name, p.name as product_name, p.sku,
             gp.sales_unit, u.name as actor_name
      FROM stock_ledger sl
      JOIN locations l ON sl.location_id = l.id
      JOIN products p ON sl.product_id = p.id
      JOIN godown_products gp ON sl.godown_product_id = gp.id
      JOIN users u ON sl.actor_id = u.id
      ${where}
      ORDER BY sl.created_at DESC, sl.rowid DESC
      LIMIT ?
    `)
    .all(...params) as any[];

  return rows.map((r) => ({
    id: r.id,
    locationId: r.location_id,
    locationName: r.location_name,
    productId: r.product_id,
    productName: r.product_name,
    sku: r.sku,
    salesUnit: r.sales_unit,
    changeType: r.change_type,
    deltaAvailableQty: r.delta_available_qty,
    deltaReservedQty: r.delta_reserved_qty,
    afterAvailableQty: r.after_available_qty,
    afterReservedQty: r.after_reserved_qty,
    referenceId: r.reference_id,
    reason: r.reason,
    actorName: r.actor_name,
    createdAt: r.created_at,
  }));
}
