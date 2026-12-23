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
