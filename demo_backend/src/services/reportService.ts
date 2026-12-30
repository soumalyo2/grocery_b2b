import { getDb } from '../database/db';
import type { AuditLogDto } from '../../../shared/types';

export function getDashboardMetrics(locationId?: string | null) {
  const db = getDb();
  const locWhere = locationId ? 'WHERE location_id = ?' : '';
  const locParams = locationId ? [locationId] : [];

  const counts = db
    .prepare(`
      SELECT
        COUNT(*) as totalBookings,
        SUM(CASE WHEN status = 'PENDING' THEN 1 ELSE 0 END) as pendingBookings,
        SUM(CASE WHEN status IN ('ACCEPTED','PREPARING','PACKED','VEHICLE_ASSIGNED','OUT_FOR_DELIVERY') THEN 1 ELSE 0 END) as acceptedBookings,
        SUM(CASE WHEN status IN ('PREPARING','PACKED','VEHICLE_ASSIGNED','OUT_FOR_DELIVERY') THEN 1 ELSE 0 END) as activeDeliveries,
        SUM(CASE WHEN status = 'DELIVERED' THEN 1 ELSE 0 END) as deliveredBookings,
        SUM(CASE WHEN status = 'REJECTED' THEN 1 ELSE 0 END) as rejectedBookings,
        SUM(CASE WHEN status = 'CANCELLED' THEN 1 ELSE 0 END) as cancelledBookings,
        SUM(CASE WHEN status = 'CANCELLATION_REQUESTED' THEN 1 ELSE 0 END) as cancellationRequests,
        COALESCE(SUM(CASE WHEN status NOT IN ('REJECTED','CANCELLED') THEN grand_total_paise ELSE 0 END), 0) as activeBookingValuePaise,
        COALESCE(SUM(grand_total_paise), 0) as totalBookingValuePaise
      FROM bookings
      ${locWhere}
    `)
    .get(...locParams) as any;

  const totalCustomers = locationId
    ? (db.prepare('SELECT COUNT(DISTINCT customer_id) as cnt FROM bookings WHERE location_id = ?').get(locationId) as { cnt: number }).cnt
    : (
        db
          .prepare(
            "SELECT COUNT(*) as cnt FROM users u LEFT JOIN customers c ON c.user_id = u.id WHERE u.role = 'CUSTOMER' AND u.is_active = 1 AND COALESCE(c.is_archived, 0) = 0"
          )
          .get() as { cnt: number }
      ).cnt;

  const invStats = db
    .prepare(`
      SELECT
        COUNT(*) as totalSkus,
        SUM(CASE WHEN (CASE WHEN p.is_loose = 1 THEN i.available_qty_milli ELSE i.available_qty * 1000 END) <= i.low_stock_threshold * 1000 THEN 1 ELSE 0 END) as lowStockCount,
        COALESCE(SUM(CASE WHEN p.is_loose = 1 THEN ROUND((i.available_qty_milli * gp.rate_paise) / 1000.0) ELSE i.available_qty * gp.rate_paise END), 0) as inventoryValuePaise,
        COALESCE(SUM(CASE WHEN p.is_loose = 1 THEN ROUND((i.reserved_qty_milli * gp.rate_paise) / 1000.0) ELSE i.reserved_qty * gp.rate_paise END), 0) as reservedValuePaise
      FROM inventory i
      JOIN godown_products gp ON i.godown_product_id = gp.id
      JOIN products p ON i.product_id = p.id
      WHERE gp.is_enabled = 1 ${locationId ? 'AND i.location_id = ?' : ''}
    `)
    .get(...locParams) as any;

  const trends = db
    .prepare(`
      SELECT date(created_at) as day, COUNT(*) as count, COALESCE(SUM(grand_total_paise), 0) as valuePaise
      FROM bookings
      WHERE status NOT IN ('REJECTED', 'CANCELLED') ${locationId ? 'AND location_id = ?' : ''}
      GROUP BY date(created_at)
      ORDER BY day DESC
      LIMIT 14
    `)
    .all(...locParams) as any[];

  const locationPerformance = locationId
    ? []
    : (db
        .prepare(`
          SELECT
            l.id as locationId,
            l.name as locationName,
            l.is_active as isActive,
            COUNT(b.id) as totalBookings,
            SUM(CASE WHEN b.status = 'PENDING' THEN 1 ELSE 0 END) as pendingBookings,
            SUM(CASE WHEN b.status IN ('ACCEPTED','PREPARING','PACKED','VEHICLE_ASSIGNED','OUT_FOR_DELIVERY') THEN 1 ELSE 0 END) as acceptedBookings,
            SUM(CASE WHEN b.status = 'DELIVERED' THEN 1 ELSE 0 END) as deliveredBookings,
            SUM(CASE WHEN b.status = 'REJECTED' THEN 1 ELSE 0 END) as rejectedBookings,
            SUM(CASE WHEN b.status IN ('CANCELLED','CANCELLATION_REQUESTED') THEN 1 ELSE 0 END) as cancelledBookings,
            COALESCE(SUM(CASE WHEN b.status NOT IN ('REJECTED','CANCELLED') THEN b.grand_total_paise ELSE 0 END), 0) as bookingValuePaise
          FROM locations l
          LEFT JOIN bookings b ON b.location_id = l.id
          GROUP BY l.id
          ORDER BY l.name ASC
        `)
        .all() as any[]);

  const productDemand = db
    .prepare(`
      SELECT
        bi.product_id as productId,
        bi.product_name_snapshot as productName,
        bi.sku,
        bi.sales_unit_snapshot as salesUnit,
        bi.base_unit_snapshot as baseUnit,
        SUM(bi.qty) as totalQty,
        SUM(bi.base_unit_qty_millis) as totalBaseQtyMillis,
        SUM(bi.line_total_paise) as totalValuePaise,
        COUNT(DISTINCT bi.booking_id) as orderCount
      FROM booking_items bi
      JOIN bookings b ON bi.booking_id = b.id
      WHERE b.status NOT IN ('REJECTED', 'CANCELLED') ${locationId ? 'AND b.location_id = ?' : ''}
      GROUP BY bi.product_id
      ORDER BY totalValuePaise DESC
      LIMIT 10
    `)
    .all(...locParams) as any[];

  const inTransitTrucks = (
    db.prepare("SELECT COUNT(*) as cnt FROM truck_loads WHERE status IN ('IN_TRANSIT','PARTIALLY_RECEIVED')").get() as { cnt: number }
  ).cnt;
  const openDiscrepancies = (
    db.prepare("SELECT COUNT(*) as cnt FROM truck_allocations WHERE status IN ('DISCREPANCY','RECOUNT_REQUESTED')").get() as { cnt: number }
  ).cnt;
  const totalPendingDuesPaise = (
    db.prepare("SELECT COALESCE(SUM(current_due_paise), 0) as total FROM users WHERE role = 'CUSTOMER' AND is_active = 1").get() as { total: number }
  ).total;

  return {
    totalCustomers,
    totalBookings: counts.totalBookings || 0,
    pendingBookings: counts.pendingBookings || 0,
    acceptedBookings: counts.acceptedBookings || 0,
    activeDeliveries: counts.activeDeliveries || 0,
    deliveredBookings: counts.deliveredBookings || 0,
    rejectedBookings: counts.rejectedBookings || 0,
    cancelledBookings: counts.cancelledBookings || 0,
    cancellationRequests: counts.cancellationRequests || 0,
    activeBookingValuePaise: Math.round(counts.activeBookingValuePaise || 0),
    totalBookingValuePaise: Math.round(counts.totalBookingValuePaise || 0),
    inTransitTrucks,
    openDiscrepancies,
    totalPendingDuesPaise: Math.round(totalPendingDuesPaise || 0),
    totalSkus: invStats.totalSkus || 0,
    lowStockCount: invStats.lowStockCount || 0,
    inventoryValuePaise: Math.round(invStats.inventoryValuePaise || 0),
    reservedValuePaise: Math.round(invStats.reservedValuePaise || 0),
    bookingTrends: trends.reverse(),
    locationPerformance: locationPerformance.map((lp) => ({
      ...lp,
      isActive: lp.isActive === 1,
      pendingBookings: lp.pendingBookings || 0,
      acceptedBookings: lp.acceptedBookings || 0,
      deliveredBookings: lp.deliveredBookings || 0,
      rejectedBookings: lp.rejectedBookings || 0,
      cancelledBookings: lp.cancelledBookings || 0,
    })),
    productDemand,
  };
}

export function listAuditLogs(filters: {
  locationId?: string | null;
  actorId?: string | null;
  action?: string | null;
  limit?: number;
}): AuditLogDto[] {
  const db = getDb();
  const conditions: string[] = ['1=1'];
  const params: any[] = [];

  if (filters.locationId) {
    conditions.push('al.location_id = ?');
    params.push(filters.locationId);
  }
  if (filters.actorId) {
    conditions.push('al.actor_id = ?');
    params.push(filters.actorId);
  }
  if (filters.action) {
    conditions.push('al.action LIKE ?');
    params.push(`%${filters.action.trim()}%`);
  }

  params.push(Math.min(Math.max(filters.limit || 150, 1), 500));

  const rows = db
    .prepare(`
      SELECT al.*, u.name as actor_name, l.name as location_name
      FROM audit_logs al
      JOIN users u ON al.actor_id = u.id
      LEFT JOIN locations l ON al.location_id = l.id
      WHERE ${conditions.join(' AND ')}
      ORDER BY al.created_at DESC, al.rowid DESC
      LIMIT ?
    `)
    .all(...params) as any[];

  return rows.map((r) => ({
    id: r.id,
    actorId: r.actor_id,
    actorName: r.actor_name,
    actorRole: r.actor_role,
    locationId: r.location_id,
    locationName: r.location_name,
    action: r.action,
    entityType: r.entity_type,
    entityId: r.entity_id,
    details: r.details,
    createdAt: /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(String(r.created_at))
      ? `${String(r.created_at).replace(' ', 'T')}Z`
      : r.created_at,
  }));
}
