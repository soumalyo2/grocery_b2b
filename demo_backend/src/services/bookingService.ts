import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../database/db';
import { AppError } from './authService';
import { recordAudit } from './auditService';
import { createNotification } from './notificationService';
import { calculateDeliveryQuote } from './addressAndDeliveryService';
import { sseHub } from './sseHub';
import {
  computeLineTotalPaise,
  fromQtyMilli,
  toQtyMilli,
  validateLooseQty,
} from '../../../shared/utils/looseQty';
import type {
  BookingDto,
  BookingItemDto,
  BookingStatus,
  BookingStatusHistoryDto,
  OperationalInvoiceDto,
  UserRole,
} from '../../../shared/types';

function hydrateBookings(bookingRows: any[]): BookingDto[] {
  if (bookingRows.length === 0) return [];
  const db = getDb();
  const ids = bookingRows.map((b) => b.id);
  const placeholders = ids.map(() => '?').join(',');

  const itemRows = db
    .prepare(`SELECT * FROM booking_items WHERE booking_id IN (${placeholders})`)
    .all(...ids) as any[];

  const historyRows = db
    .prepare(`
      SELECT h.*, u.name as actor_name
      FROM booking_status_history h
      JOIN users u ON h.actor_id = u.id
      WHERE h.booking_id IN (${placeholders})
      ORDER BY h.created_at ASC, h.rowid ASC
    `)
    .all(...ids) as any[];

  const itemsByBooking = new Map<string, BookingItemDto[]>();
  for (const r of itemRows) {
    const list = itemsByBooking.get(r.booking_id) || [];
    list.push({
      id: r.id,
      bookingId: r.booking_id,
      godownProductId: r.godown_product_id,
      productId: r.product_id,
      productNameSnapshot: r.product_name_snapshot,
      sku: r.sku,
      salesUnitSnapshot: r.sales_unit_snapshot,
      baseUnitSnapshot: r.base_unit_snapshot,
      conversionFactorMillisSnapshot: r.conversion_factor_millis_snapshot,
      ratePaiseSnapshot: r.rate_paise_snapshot,
      qty: r.qty,
      baseUnitQtyMillis: r.base_unit_qty_millis,
      shippingWeightGrams: r.shipping_weight_grams,
      lineTotalPaise: r.line_total_paise,
    });
    itemsByBooking.set(r.booking_id, list);
  }

  const historyByBooking = new Map<string, BookingStatusHistoryDto[]>();
  for (const h of historyRows) {
    const list = historyByBooking.get(h.booking_id) || [];
    list.push({
      id: h.id,
      bookingId: h.booking_id,
      fromStatus: h.from_status,
      toStatus: h.to_status,
      actorId: h.actor_id,
      actorName: h.actor_name,
      actorRole: h.actor_role,
      reason: h.reason,
      createdAt: h.created_at,
    });
    historyByBooking.set(h.booking_id, list);
  }

  return bookingRows.map((b) => ({
    id: b.id,
    bookingNumber: b.booking_number,
    customerId: b.customer_id,
    customerName: b.customer_name,
    customerPhone: b.customer_phone,
    shopName: b.shop_name ?? null,
    locationId: b.location_id,
    locationName: b.location_name,
    status: b.status,
    subtotalPaise: b.subtotal_paise,
    deliveryChargePaise: b.delivery_charge_paise,
    totalShippingWeightGrams: b.total_shipping_weight_grams,
    grandTotalPaise: b.grand_total_paise,
    deliveryAddressSnapshot: b.delivery_address_snapshot,
    deliveryPincode: b.delivery_pincode,
    customerNotes: b.customer_notes,
    rejectionReason: b.rejection_reason,
    cancellationReason: b.cancellation_reason,
    vehicleNumber: b.vehicle_number ?? null,
    driverName: b.driver_name ?? null,
    driverPhone: b.driver_phone ?? null,
    deliverySlotLabel: b.delivery_slot_label ?? null,
    decidedBy: b.decided_by,
    decidedByName: b.decided_by_name ?? null,
    decidedAt: b.decided_at,
    createdAt: b.created_at,
    updatedAt: b.updated_at,
    items: itemsByBooking.get(b.id) || [],
    history: historyByBooking.get(b.id) || [],
  }));
}

export function getBookingById(bookingId: string): BookingDto {
  const db = getDb();
  const row = db
    .prepare(`
      SELECT b.*, u.name as customer_name, u.phone as customer_phone, cust.shop_name,
             l.name as location_name, d.name as decided_by_name,
             v.vehicle_number, drv.name as driver_name, drv.phone as driver_phone,
             ds.label as delivery_slot_label
      FROM bookings b
      JOIN users u ON b.customer_id = u.id
      LEFT JOIN customers cust ON cust.user_id = u.id
      JOIN locations l ON b.location_id = l.id
      LEFT JOIN users d ON b.decided_by = d.id
      LEFT JOIN vehicles v ON b.vehicle_id = v.id
      LEFT JOIN drivers drv ON b.driver_id = drv.id
      LEFT JOIN delivery_slots ds ON b.delivery_slot_id = ds.id
      WHERE b.id = ?
    `)
    .get(bookingId);

  if (!row) throw new AppError(404, 'Booking not found');
  return hydrateBookings([row])[0];
}

export function listBookings(filters: {
  locationId?: string | null;
  customerId?: string | null;
  status?: string | null;
  search?: string | null;
  dateFrom?: string | null;
  dateTo?: string | null;
}): BookingDto[] {
  const db = getDb();
  const conditions: string[] = ['1=1'];
  const params: any[] = [];

  if (filters.locationId) {
    conditions.push('b.location_id = ?');
    params.push(filters.locationId);
  }
  if (filters.customerId) {
    conditions.push('b.customer_id = ?');
    params.push(filters.customerId);
  }
  if (filters.status) {
    conditions.push('b.status = ?');
    params.push(filters.status);
  }
  if (filters.search) {
    conditions.push('(b.booking_number LIKE ? OR u.name LIKE ? OR u.phone LIKE ?)');
    const q = `%${filters.search.trim()}%`;
    params.push(q, q, q);
  }
  if (filters.dateFrom) {
    conditions.push('date(b.created_at) >= date(?)');
    params.push(filters.dateFrom);
  }
  if (filters.dateTo) {
    conditions.push('date(b.created_at) <= date(?)');
    params.push(filters.dateTo);
  }

  const rows = db
    .prepare(`
      SELECT b.*, u.name as customer_name, u.phone as customer_phone, cust.shop_name,
             l.name as location_name, d.name as decided_by_name,
             v.vehicle_number, drv.name as driver_name, drv.phone as driver_phone,
             ds.label as delivery_slot_label
      FROM bookings b
      JOIN users u ON b.customer_id = u.id
      LEFT JOIN customers cust ON cust.user_id = u.id
      JOIN locations l ON b.location_id = l.id
      LEFT JOIN users d ON b.decided_by = d.id
      LEFT JOIN vehicles v ON b.vehicle_id = v.id
      LEFT JOIN drivers drv ON b.driver_id = drv.id
      LEFT JOIN delivery_slots ds ON b.delivery_slot_id = ds.id
      WHERE ${conditions.join(' AND ')}
      ORDER BY b.created_at DESC, b.rowid DESC
    `)
    .all(...params);

  return hydrateBookings(rows);
}

export function createBooking(input: {
  customerId: string;
  locationId: string;
  addressId?: string | null;
  deliveryAddressSnapshot?: string | null;
  deliveryPincode?: string | null;
  customerNotes?: string | null;
  idempotencyKey?: string;
  items: {
    godownProductId: string;
    qty: number;
    qtyMilli?: number;
    displayUnit?: string | null;
    expectedRatePaise?: number;
    expectedConversionMillis?: number;
  }[];
}): BookingDto {
  const db = getDb();

  // Merge duplicate godownProductIds
  const merged = new Map<
    string,
    {
      qty: number;
      qtyMilli?: number;
      displayUnit?: string | null;
      expectedRatePaise?: number;
      expectedConversionMillis?: number;
    }
  >();
  for (const item of input.items) {
    const prev = merged.get(item.godownProductId);
    const nextQtyMilli =
      item.qtyMilli !== undefined || prev?.qtyMilli !== undefined
        ? (prev?.qtyMilli ?? (prev ? toQtyMilli(prev.qty) : 0)) +
          (item.qtyMilli ?? toQtyMilli(item.qty))
        : undefined;
    merged.set(item.godownProductId, {
      qty: (prev?.qty || 0) + item.qty,
      qtyMilli: nextQtyMilli,
      displayUnit: item.displayUnit ?? prev?.displayUnit ?? null,
      expectedRatePaise: item.expectedRatePaise ?? prev?.expectedRatePaise,
      expectedConversionMillis: item.expectedConversionMillis ?? prev?.expectedConversionMillis,
    });
  }

  let createdBookingId = '';
  let alreadyExisted = false;

  db.transaction(() => {
    if (input.idempotencyKey) {
      const existing = db
        .prepare('SELECT id FROM bookings WHERE idempotency_key = ?')
        .get(input.idempotencyKey) as { id: string } | undefined;
      if (existing) {
        createdBookingId = existing.id;
        alreadyExisted = true;
        return;
      }
    }

    const location = db
      .prepare('SELECT id, code, name, is_active FROM locations WHERE id = ?')
      .get(input.locationId) as any;
    if (!location || location.is_active !== 1) {
      throw new AppError(400, 'Selected godown is inactive or does not exist');
    }

    let addressSnapshot = input.deliveryAddressSnapshot ?? null;
    let pincode = input.deliveryPincode ?? null;
    if (input.addressId) {
      const addr = db
        .prepare('SELECT * FROM customer_addresses WHERE id = ? AND customer_id = ?')
        .get(input.addressId, input.customerId) as any;
      if (!addr) throw new AppError(404, 'Delivery address not found');
      addressSnapshot = `${addr.label}: ${addr.address_line}, ${addr.area} - ${addr.pincode}`;
      pincode = addr.pincode;
    }

    const preparedItems: any[] = [];
    const quoteItems: { godownProductId: string; qty: number; qtyMilli?: number }[] = [];

    for (const [gpId, info] of merged.entries()) {
      const gp = db
        .prepare(`
          SELECT gp.*, p.name as product_name, p.sku, p.is_active as global_active,
                 p.is_loose, p.min_qty_milli, p.qty_step_milli, p.allow_custom_qty,
                 i.available_qty, i.reserved_qty, i.available_qty_milli, i.reserved_qty_milli
          FROM godown_products gp
          JOIN products p ON gp.product_id = p.id
          JOIN inventory i ON i.godown_product_id = gp.id
          WHERE gp.id = ?
        `)
        .get(gpId) as any;

      if (!gp || gp.location_id !== input.locationId || gp.is_enabled !== 1 || gp.global_active !== 1) {
        throw new AppError(400, `Product ${gpId} is unavailable at ${location.name}`);
      }

      if (info.expectedRatePaise !== undefined && info.expectedRatePaise !== gp.rate_paise) {
        throw new AppError(
          409,
          `Rate updated for ${gp.product_name}. Please review the updated cart rates before submitting.`
        );
      }

      if (
        info.expectedConversionMillis !== undefined &&
        info.expectedConversionMillis !== gp.conversion_factor_millis
      ) {
        throw new AppError(
          409,
          `Unit conversion updated for ${gp.product_name}. Please review the updated cart before submitting.`
        );
      }

      const isLoose = gp.is_loose === 1;
      if (isLoose) {
        const qtyMilli = info.qtyMilli ?? toQtyMilli(info.qty);
        const availMilli = Number(gp.available_qty_milli ?? gp.available_qty * 1000);
        const resMilli = Number(gp.reserved_qty_milli ?? gp.reserved_qty * 1000);
        const check = validateLooseQty(qtyMilli, {
          minQtyMilli: gp.min_qty_milli,
          stepMilli: gp.qty_step_milli,
          availableMilli: availMilli,
          allowCustomQty: gp.allow_custom_qty !== 0,
          baseUnit: gp.base_unit,
          hubName: location.name,
        });
        if (!check.valid) {
          throw new AppError(qtyMilli > availMilli ? 409 : 400, check.error || 'Invalid loose quantity');
        }

        const nextAvailMilli = availMilli - qtyMilli;
        const nextResMilli = resMilli + qtyMilli;
        const nextAvailInt = Math.floor(nextAvailMilli / 1000);
        const nextResInt = Math.floor(nextResMilli / 1000);

        const upd = db
          .prepare(`
            UPDATE inventory
            SET available_qty_milli = available_qty_milli - ?,
                reserved_qty_milli = reserved_qty_milli + ?,
                available_qty = ?,
                reserved_qty = ?,
                updated_at = datetime('now')
            WHERE godown_product_id = ? AND available_qty_milli >= ?
          `)
          .run(qtyMilli, qtyMilli, nextAvailInt, nextResInt, gpId, qtyMilli);

        if (upd.changes === 0) {
          throw new AppError(409, `Concurrent stock conflict for ${gp.product_name}. Please retry.`);
        }

        const lineTotalPaise = computeLineTotalPaise(qtyMilli, gp.rate_paise);
        const shippingWeightGrams = Math.round((gp.shipping_weight_grams * qtyMilli) / 1000);
        const qtyDec = fromQtyMilli(qtyMilli);

        quoteItems.push({ godownProductId: gpId, qty: qtyDec, qtyMilli });
        preparedItems.push({
          gpId,
          productId: gp.product_id,
          productName: gp.product_name,
          sku: gp.sku,
          salesUnit: gp.base_unit,
          baseUnit: gp.base_unit,
          conversionFactorMillis: 1000,
          ratePaise: gp.rate_paise,
          qty: qtyDec,
          qtyMilli,
          displayUnit: info.displayUnit || gp.base_unit,
          isLooseLine: 1,
          ratePerBaseUnitPaise: gp.rate_paise,
          baseUnitQtyMillis: qtyMilli,
          shippingWeightGrams,
          lineTotalPaise,
          afterAvailable: nextAvailInt,
          afterReserved: nextResInt,
          deltaMilli: -qtyMilli,
          afterAvailMilli: nextAvailMilli,
          afterResMilli: nextResMilli,
        });
      } else {
        if (!Number.isInteger(info.qty) || info.qty <= 0) {
          throw new AppError(400, `Quantity for packaged item ${gp.product_name} must be a positive whole number`);
        }
        if (info.qty < gp.min_order_qty) {
          throw new AppError(400, `Minimum order for ${gp.product_name} is ${gp.min_order_qty} ${gp.sales_unit}`);
        }
        if (info.qty > gp.max_order_qty) {
          throw new AppError(400, `Maximum order for ${gp.product_name} is ${gp.max_order_qty} ${gp.sales_unit}`);
        }
        if (gp.available_qty < info.qty) {
          throw new AppError(
            409,
            `Insufficient stock for ${gp.product_name}. Available: ${gp.available_qty} ${gp.sales_unit}`
          );
        }

        const upd = db
          .prepare(`
            UPDATE inventory
            SET available_qty = available_qty - ?,
                reserved_qty = reserved_qty + ?,
                available_qty_milli = available_qty_milli - ?,
                reserved_qty_milli = reserved_qty_milli + ?,
                updated_at = datetime('now')
            WHERE godown_product_id = ? AND available_qty >= ?
          `)
          .run(info.qty, info.qty, info.qty * 1000, info.qty * 1000, gpId, info.qty);

        if (upd.changes === 0) {
          throw new AppError(409, `Concurrent stock conflict for ${gp.product_name}. Please retry.`);
        }

        const lineTotalPaise = gp.rate_paise * info.qty;
        const baseUnitQtyMillis = gp.conversion_factor_millis * info.qty;
        const shippingWeightGrams = gp.shipping_weight_grams * info.qty;

        quoteItems.push({ godownProductId: gpId, qty: info.qty });
        preparedItems.push({
          gpId,
          productId: gp.product_id,
          productName: gp.product_name,
          sku: gp.sku,
          salesUnit: gp.sales_unit,
          baseUnit: gp.base_unit,
          conversionFactorMillis: gp.conversion_factor_millis,
          ratePaise: gp.rate_paise,
          qty: info.qty,
          qtyMilli: info.qty * 1000,
          displayUnit: gp.sales_unit,
          isLooseLine: 0,
          ratePerBaseUnitPaise: gp.rate_paise,
          baseUnitQtyMillis,
          shippingWeightGrams,
          lineTotalPaise,
          afterAvailable: gp.available_qty - info.qty,
          afterReserved: gp.reserved_qty + info.qty,
          deltaMilli: -(info.qty * 1000),
          afterAvailMilli: (gp.available_qty - info.qty) * 1000,
          afterResMilli: (gp.reserved_qty + info.qty) * 1000,
        });
      }
    }

    const quote = calculateDeliveryQuote({
      locationId: input.locationId,
      pincode,
      items: quoteItems,
    });

    createdBookingId = uuidv4();
    const bookingNumber = `BG-${location.code}-${Date.now().toString().slice(-6)}-${Math.floor(
      100 + Math.random() * 900
    )}`;

    db.prepare(`
      INSERT INTO bookings (
        id, booking_number, customer_id, location_id, status,
        subtotal_paise, delivery_charge_paise, total_shipping_weight_grams, grand_total_paise,
        delivery_address_snapshot, delivery_pincode, customer_notes, idempotency_key
      ) VALUES (?, ?, ?, ?, 'PENDING', ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      createdBookingId,
      bookingNumber,
      input.customerId,
      input.locationId,
      quote.subtotalPaise,
      quote.deliveryChargePaise,
      quote.totalShippingWeightGrams,
      quote.grandTotalPaise,
      addressSnapshot,
      pincode,
      input.customerNotes ?? null,
      input.idempotencyKey ?? null
    );

    const insItem = db.prepare(`
      INSERT INTO booking_items (
        id, booking_id, godown_product_id, product_id, product_name_snapshot, sku,
        sales_unit_snapshot, base_unit_snapshot, conversion_factor_millis_snapshot,
        rate_paise_snapshot, qty, base_unit_qty_millis, qty_milli, display_unit, is_loose_line, rate_per_base_unit_paise,
        shipping_weight_grams, line_total_paise
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);
    const insRes = db.prepare(`
      INSERT INTO stock_reservations (id, booking_id, location_id, godown_product_id, product_id, qty, status)
      VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE')
    `);
    const insLed = db.prepare(`
      INSERT INTO stock_ledger (
        id, location_id, godown_product_id, product_id, change_type,
        delta_available_qty, delta_reserved_qty, after_available_qty, after_reserved_qty,
        qty_delta_milli, after_available_qty_milli, after_reserved_qty_milli,
        reference_id, reason, actor_id
      ) VALUES (?, ?, ?, ?, 'RESERVE', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const item of preparedItems) {
      insItem.run(
        uuidv4(),
        createdBookingId,
        item.gpId,
        item.productId,
        item.productName,
        item.sku,
        item.salesUnit,
        item.baseUnit,
        item.conversionFactorMillis,
        item.ratePaise,
        item.qty,
        item.baseUnitQtyMillis,
        item.qtyMilli,
        item.displayUnit,
        item.isLooseLine,
        item.ratePerBaseUnitPaise,
        item.shippingWeightGrams,
        item.lineTotalPaise
      );
      insRes.run(uuidv4(), createdBookingId, input.locationId, item.gpId, item.productId, item.qty);
      insLed.run(
        uuidv4(),
        input.locationId,
        item.gpId,
        item.productId,
        -Math.round(item.qty),
        Math.round(item.qty),
        item.afterAvailable,
        item.afterReserved,
        item.deltaMilli,
        item.afterAvailMilli,
        item.afterResMilli,
        createdBookingId,
        `Reserved for ${bookingNumber}`,
        input.customerId
      );
    }

    db.prepare(`
      INSERT INTO booking_status_history (id, booking_id, from_status, to_status, actor_id, actor_role, reason)
      VALUES (?, ?, NULL, 'PENDING', ?, 'CUSTOMER', 'Booking submitted')
    `).run(uuidv4(), createdBookingId, input.customerId);

    createNotification({
      locationId: input.locationId,
      targetRole: 'LOCATION_ADMIN',
      title: 'New Booking Received',
      message: `${bookingNumber} submitted for ${location.name}`,
    });

    recordAudit({
      actorId: input.customerId,
      actorRole: 'CUSTOMER',
      locationId: input.locationId,
      action: 'BOOKING_CREATED',
      entityType: 'BOOKING',
      entityId: createdBookingId,
      details: { bookingNumber, grandTotalPaise: quote.grandTotalPaise },
    });
  })();

  const booking = getBookingById(createdBookingId);
  if (!alreadyExisted) {
    sseHub.broadcast({ type: 'BOOKING_CREATED', locationId: booking.locationId, bookingId: booking.id, timestamp: new Date().toISOString() }, booking.customerId);
    sseHub.broadcast({ type: 'STOCK_UPDATED', locationId: booking.locationId, timestamp: new Date().toISOString() });
  }
  return booking;
}

function releaseReservationsExactlyOnce(bookingId: string, reason: string, actorId: string): void {
  const db = getDb();
  const reservations = db
    .prepare(`SELECT * FROM stock_reservations WHERE booking_id = ? AND status IN ('ACTIVE', 'RETAINED')`)
    .all(bookingId) as any[];

  for (const resv of reservations) {
    const upd = db
      .prepare(`UPDATE stock_reservations SET status = 'RELEASED', updated_at = datetime('now') WHERE id = ? AND status IN ('ACTIVE', 'RETAINED')`)
      .run(resv.id);
    if (upd.changes === 0) continue;

    const bi = db
      .prepare('SELECT qty_milli, is_loose_line FROM booking_items WHERE booking_id = ? AND godown_product_id = ? LIMIT 1')
      .get(bookingId, resv.godown_product_id) as { qty_milli: number | null; is_loose_line: number } | undefined;

    const releaseMilli = bi?.is_loose_line === 1 && bi.qty_milli ? bi.qty_milli : Math.round(resv.qty * 1000);

    db.prepare(`
      UPDATE inventory
      SET available_qty_milli = available_qty_milli + ?,
          reserved_qty_milli = MAX(0, reserved_qty_milli - ?),
          available_qty = CASE WHEN (SELECT is_loose FROM products WHERE id = inventory.product_id) = 1
            THEN CAST((available_qty_milli + ?) / 1000 AS INTEGER)
            ELSE available_qty + ? END,
          reserved_qty = CASE WHEN (SELECT is_loose FROM products WHERE id = inventory.product_id) = 1
            THEN CAST(MAX(0, reserved_qty_milli - ?) / 1000 AS INTEGER)
            ELSE MAX(0, reserved_qty - ?) END,
          updated_at = datetime('now')
      WHERE godown_product_id = ?
    `).run(releaseMilli, releaseMilli, releaseMilli, resv.qty, releaseMilli, resv.qty, resv.godown_product_id);

    const afterInv = db
      .prepare('SELECT available_qty, reserved_qty, available_qty_milli, reserved_qty_milli FROM inventory WHERE godown_product_id = ?')
      .get(resv.godown_product_id) as {
        available_qty: number;
        reserved_qty: number;
        available_qty_milli: number;
        reserved_qty_milli: number;
      };

    db.prepare(`
      INSERT INTO stock_ledger (
        id, location_id, godown_product_id, product_id, change_type,
        delta_available_qty, delta_reserved_qty, after_available_qty, after_reserved_qty,
        qty_delta_milli, after_available_qty_milli, after_reserved_qty_milli,
        reference_id, reason, actor_id
      ) VALUES (?, ?, ?, ?, 'RELEASE', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      uuidv4(),
      resv.location_id,
      resv.godown_product_id,
      resv.product_id,
      Math.round(resv.qty),
      -Math.round(resv.qty),
      afterInv.available_qty,
      afterInv.reserved_qty,
      releaseMilli,
      afterInv.available_qty_milli,
      afterInv.reserved_qty_milli,
      bookingId,
      reason,
      actorId
    );
  }
}

export function acceptBooking(input: {
  bookingId: string;
  actorId: string;
  actorRole: UserRole;
  actorLocationId: string | null;
}): BookingDto {
  const db = getDb();
  db.transaction(() => {
    const b = db.prepare('SELECT * FROM bookings WHERE id = ?').get(input.bookingId) as any;
    if (!b) throw new AppError(404, 'Booking not found');
    if (input.actorRole === 'LOCATION_ADMIN' && b.location_id !== input.actorLocationId) {
      throw new AppError(403, 'Access denied: booking belongs to another godown');
    }
    if (b.status !== 'PENDING') throw new AppError(409, `Booking is already ${b.status}`);

    db.prepare(`UPDATE bookings SET status = 'ACCEPTED', decided_by = ?, decided_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`).run(
      input.actorId,
      input.bookingId
    );
    db.prepare(`UPDATE stock_reservations SET status = 'RETAINED', updated_at = datetime('now') WHERE booking_id = ? AND status = 'ACTIVE'`).run(
      input.bookingId
    );
    db.prepare(`
      INSERT INTO booking_status_history (id, booking_id, from_status, to_status, actor_id, actor_role, reason)
      VALUES (?, ?, 'PENDING', 'ACCEPTED', ?, ?, 'Accepted by Location Admin')
    `).run(uuidv4(), input.bookingId, input.actorId, input.actorRole);

    createNotification({
      userId: b.customer_id,
      locationId: b.location_id,
      title: 'Booking Accepted',
      message: `${b.booking_number} has been accepted and is queued for dispatch.`,
    });

    recordAudit({
      actorId: input.actorId,
      actorRole: input.actorRole,
      locationId: b.location_id,
      action: 'BOOKING_ACCEPTED',
      entityType: 'BOOKING',
      entityId: b.id,
      details: { bookingNumber: b.booking_number },
    });
  })();

  const updated = getBookingById(input.bookingId);
  sseHub.broadcast({ type: 'BOOKING_UPDATED', locationId: updated.locationId, bookingId: updated.id, timestamp: new Date().toISOString() }, updated.customerId);
  return updated;
}

export function rejectBooking(input: {
  bookingId: string;
  reason: string;
  actorId: string;
  actorRole: UserRole;
  actorLocationId: string | null;
}): BookingDto {
  const db = getDb();
  db.transaction(() => {
    const b = db.prepare('SELECT * FROM bookings WHERE id = ?').get(input.bookingId) as any;
    if (!b) throw new AppError(404, 'Booking not found');
    if (input.actorRole === 'LOCATION_ADMIN' && b.location_id !== input.actorLocationId) {
      throw new AppError(403, 'Access denied: booking belongs to another godown');
    }
    if (b.status !== 'PENDING') throw new AppError(409, `Booking is already ${b.status}`);

    db.prepare(`
      UPDATE bookings SET status = 'REJECTED', rejection_reason = ?, decided_by = ?, decided_at = datetime('now'), updated_at = datetime('now')
      WHERE id = ?
    `).run(input.reason, input.actorId, input.bookingId);

    releaseReservationsExactlyOnce(input.bookingId, `Rejected: ${input.reason}`, input.actorId);

    db.prepare(`
      INSERT INTO booking_status_history (id, booking_id, from_status, to_status, actor_id, actor_role, reason)
      VALUES (?, ?, 'PENDING', 'REJECTED', ?, ?, ?)
    `).run(uuidv4(), input.bookingId, input.actorId, input.actorRole, input.reason);

    createNotification({
      userId: b.customer_id,
      locationId: b.location_id,
      title: 'Booking Rejected',
      message: `${b.booking_number} was rejected: ${input.reason}`,
    });

    recordAudit({
      actorId: input.actorId,
      actorRole: input.actorRole,
      locationId: b.location_id,
      action: 'BOOKING_REJECTED',
      entityType: 'BOOKING',
      entityId: b.id,
      details: { bookingNumber: b.booking_number, reason: input.reason },
    });
  })();

  const updated = getBookingById(input.bookingId);
  sseHub.broadcast({ type: 'BOOKING_UPDATED', locationId: updated.locationId, bookingId: updated.id, timestamp: new Date().toISOString() }, updated.customerId);
  sseHub.broadcast({ type: 'STOCK_UPDATED', locationId: updated.locationId, timestamp: new Date().toISOString() });
  return updated;
}

export function requestBookingCancellation(input: {
  bookingId: string;
  customerId: string;
  reason: string;
}): BookingDto {
  const db = getDb();
  db.transaction(() => {
    const b = db.prepare('SELECT * FROM bookings WHERE id = ?').get(input.bookingId) as any;
    if (!b) throw new AppError(404, 'Booking not found');
    if (b.customer_id !== input.customerId) throw new AppError(403, 'Access denied');
    if (!['PENDING', 'ACCEPTED', 'PREPARING'].includes(b.status)) {
      throw new AppError(409, `Cannot request cancellation when booking is ${b.status}`);
    }

    db.prepare(`
      UPDATE bookings SET status = 'CANCELLATION_REQUESTED', cancellation_reason = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(input.reason, input.bookingId);

    db.prepare(`
      INSERT INTO booking_status_history (id, booking_id, from_status, to_status, actor_id, actor_role, reason)
      VALUES (?, ?, ?, 'CANCELLATION_REQUESTED', ?, 'CUSTOMER', ?)
    `).run(uuidv4(), input.bookingId, b.status, input.customerId, input.reason);

    createNotification({
      locationId: b.location_id,
      targetRole: 'LOCATION_ADMIN',
      title: 'Cancellation Requested',
      message: `${b.booking_number} cancellation requested: ${input.reason}`,
    });
  })();

  const updated = getBookingById(input.bookingId);
  sseHub.broadcast({ type: 'BOOKING_UPDATED', locationId: updated.locationId, bookingId: updated.id, timestamp: new Date().toISOString() }, updated.customerId);
  return updated;
}

export function decideCancellationRequest(input: {
  bookingId: string;
  approve: boolean;
  note?: string;
  actorId: string;
  actorRole: UserRole;
  actorLocationId: string | null;
}): BookingDto {
  const db = getDb();
  db.transaction(() => {
    const b = db.prepare('SELECT * FROM bookings WHERE id = ?').get(input.bookingId) as any;
    if (!b) throw new AppError(404, 'Booking not found');
    if (input.actorRole === 'LOCATION_ADMIN' && b.location_id !== input.actorLocationId) {
      throw new AppError(403, 'Access denied');
    }
    if (b.status !== 'CANCELLATION_REQUESTED') {
      throw new AppError(409, 'Booking does not have a pending cancellation request');
    }

    const nextStatus: BookingStatus = input.approve ? 'CANCELLED' : 'ACCEPTED';
    db.prepare(`UPDATE bookings SET status = ?, decided_by = ?, decided_at = datetime('now'), updated_at = datetime('now') WHERE id = ?`).run(
      nextStatus,
      input.actorId,
      input.bookingId
    );

    if (input.approve) {
      releaseReservationsExactlyOnce(input.bookingId, `Cancellation approved: ${b.cancellation_reason || ''}`, input.actorId);
    }

    db.prepare(`
      INSERT INTO booking_status_history (id, booking_id, from_status, to_status, actor_id, actor_role, reason)
      VALUES (?, ?, 'CANCELLATION_REQUESTED', ?, ?, ?, ?)
    `).run(uuidv4(), input.bookingId, nextStatus, input.actorId, input.actorRole, input.note || (input.approve ? 'Cancellation approved' : 'Cancellation declined'));

    recordAudit({
      actorId: input.actorId,
      actorRole: input.actorRole,
      locationId: b.location_id,
      action: input.approve ? 'CANCELLATION_APPROVED' : 'CANCELLATION_DECLINED',
      entityType: 'BOOKING',
      entityId: b.id,
      details: { bookingNumber: b.booking_number, note: input.note },
    });
  })();

  const updated = getBookingById(input.bookingId);
  sseHub.broadcast({ type: 'BOOKING_UPDATED', locationId: updated.locationId, bookingId: updated.id, timestamp: new Date().toISOString() }, updated.customerId);
  if (input.approve) {
    sseHub.broadcast({ type: 'STOCK_UPDATED', locationId: updated.locationId, timestamp: new Date().toISOString() });
  }
  return updated;
}

export function updateDeliveryProgress(input: {
  bookingId: string;
  status: 'PREPARING' | 'PACKED' | 'VEHICLE_ASSIGNED' | 'OUT_FOR_DELIVERY' | 'DELIVERED';
  vehicleId?: string | null;
  driverId?: string | null;
  deliverySlotId?: string | null;
  note?: string;
  actorId: string;
  actorRole: UserRole;
  actorLocationId: string | null;
}): BookingDto {
  const db = getDb();
  db.transaction(() => {
    const b = db.prepare('SELECT * FROM bookings WHERE id = ?').get(input.bookingId) as any;
    if (!b) throw new AppError(404, 'Booking not found');
    if (input.actorRole === 'LOCATION_ADMIN' && b.location_id !== input.actorLocationId) {
      throw new AppError(403, 'Access denied');
    }
    const allowedFrom = ['ACCEPTED', 'PREPARING', 'PACKED', 'VEHICLE_ASSIGNED', 'OUT_FOR_DELIVERY'];
    if (!allowedFrom.includes(b.status)) {
      throw new AppError(409, `Cannot update delivery progress when booking is ${b.status}`);
    }

    db.prepare(`
      UPDATE bookings
      SET status = ?,
          vehicle_id = COALESCE(?, vehicle_id),
          driver_id = COALESCE(?, driver_id),
          delivery_slot_id = COALESCE(?, delivery_slot_id),
          updated_at = datetime('now')
      WHERE id = ?
    `).run(
      input.status,
      input.vehicleId ?? null,
      input.driverId ?? null,
      input.deliverySlotId ?? null,
      input.bookingId
    );

    db.prepare(`
      INSERT INTO booking_status_history (id, booking_id, from_status, to_status, actor_id, actor_role, reason)
      VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(uuidv4(), input.bookingId, b.status, input.status, input.actorId, input.actorRole, input.note || `Delivery updated to ${input.status}`);

    createNotification({
      userId: b.customer_id,
      locationId: b.location_id,
      title: 'Delivery Update',
      message: `${b.booking_number} is now ${input.status.replace(/_/g, ' ')}`,
    });

    recordAudit({
      actorId: input.actorId,
      actorRole: input.actorRole,
      locationId: b.location_id,
      action: 'DELIVERY_STATUS_UPDATED',
      entityType: 'BOOKING',
      entityId: b.id,
      details: { status: input.status, vehicleId: input.vehicleId, driverId: input.driverId },
    });
  })();

  const updated = getBookingById(input.bookingId);
  sseHub.broadcast({ type: 'DELIVERY_UPDATED', locationId: updated.locationId, bookingId: updated.id, timestamp: new Date().toISOString() }, updated.customerId);
  return updated;
}

export function overrideBookingDecision(input: {
  bookingId: string;
  newStatus: 'ACCEPTED' | 'REJECTED' | 'CANCELLED';
  reason: string;
  actorId: string;
}): BookingDto {
  const db = getDb();
  db.transaction(() => {
    const b = db.prepare('SELECT * FROM bookings WHERE id = ?').get(input.bookingId) as any;
    if (!b) throw new AppError(404, 'Booking not found');
    const fromStatus = b.status as BookingStatus;

    if (input.newStatus === 'REJECTED' || input.newStatus === 'CANCELLED') {
      releaseReservationsExactlyOnce(input.bookingId, `Super Admin override: ${input.reason}`, input.actorId);
    } else if (input.newStatus === 'ACCEPTED') {
      db.prepare(`UPDATE stock_reservations SET status = 'RETAINED', updated_at = datetime('now') WHERE booking_id = ? AND status = 'ACTIVE'`).run(
        input.bookingId
      );
    }

    db.prepare(`
      UPDATE bookings SET status = ?, rejection_reason = ?, decided_by = ?, decided_at = datetime('now'), updated_at = datetime('now')
      WHERE id = ?
    `).run(input.newStatus, input.newStatus === 'REJECTED' ? input.reason : b.rejection_reason, input.actorId, input.bookingId);

    db.prepare(`
      INSERT INTO booking_status_history (id, booking_id, from_status, to_status, actor_id, actor_role, reason)
      VALUES (?, ?, ?, ?, ?, 'SUPER_ADMIN', ?)
    `).run(uuidv4(), input.bookingId, fromStatus, input.newStatus, input.actorId, `OVERRIDE: ${input.reason}`);

    recordAudit({
      actorId: input.actorId,
      actorRole: 'SUPER_ADMIN',
      locationId: b.location_id,
      action: 'BOOKING_OVERRIDDEN',
      entityType: 'BOOKING',
      entityId: b.id,
      details: { fromStatus, toStatus: input.newStatus, reason: input.reason },
    });
  })();

  const updated = getBookingById(input.bookingId);
  sseHub.broadcast({ type: 'BOOKING_UPDATED', locationId: updated.locationId, bookingId: updated.id, timestamp: new Date().toISOString() }, updated.customerId);
  sseHub.broadcast({ type: 'STOCK_UPDATED', locationId: updated.locationId, timestamp: new Date().toISOString() });
  return updated;
}

export function getOperationalInvoice(
  bookingId: string,
  actor: { id: string; role: UserRole; locationId: string | null }
): OperationalInvoiceDto {
  const db = getDb();
  const row = db
    .prepare(`
      SELECT b.*, u.name as customer_name, u.phone as customer_phone, cust.shop_name, cust.gstin as customer_gstin,
             l.name as location_name, l.code as location_code, l.address as location_address,
             l.legal_name as location_legal_name, l.gstin as location_gstin,
             COALESCE(l.state, 'West Bengal') as location_state, l.city as location_city,
             l.phone as location_phone, l.mobile as location_mobile, l.pincode as location_pincode,
             v.vehicle_number, drv.name as driver_name, drv.phone as driver_phone,
             ds.label as delivery_slot_label
      FROM bookings b
      JOIN users u ON b.customer_id = u.id
      LEFT JOIN customers cust ON cust.user_id = u.id
      JOIN locations l ON b.location_id = l.id
      LEFT JOIN vehicles v ON b.vehicle_id = v.id
      LEFT JOIN drivers drv ON b.driver_id = drv.id
      LEFT JOIN delivery_slots ds ON b.delivery_slot_id = ds.id
      WHERE b.id = ?
    `)
    .get(bookingId) as any;

  if (!row) throw new AppError(404, 'Booking not found');

  if (actor.role === 'LOCATION_ADMIN') {
    if (!actor.locationId || row.location_id !== actor.locationId) {
      throw new AppError(403, 'Access denied: invoice belongs to another godown');
    }
  } else if (actor.role === 'CUSTOMER') {
    if (row.customer_id !== actor.id) {
      throw new AppError(403, 'Access denied: you can only view your own bills');
    }
  }

  const booking = hydrateBookings([row])[0];
  const reservationStatus: 'ACTIVE' | 'RELEASED' | 'CONFIRMED' =
    booking.status === 'REJECTED' || booking.status === 'CANCELLED'
      ? 'RELEASED'
      : booking.status === 'PENDING' || booking.status === 'CANCELLATION_REQUESTED'
      ? 'ACTIVE'
      : 'CONFIRMED';

  return {
    invoiceReference: `BILL-${booking.bookingNumber}`,
    challanReference: `CHLN-${booking.bookingNumber}`,
    bookingId: booking.id,
    bookingNumber: booking.bookingNumber,
    invoiceDate: booking.createdAt,
    buyerId: booking.customerId,
    buyerName: booking.customerName,
    buyerShopName: booking.shopName || booking.customerName,
    buyerGstin: row.customer_gstin || null,
    buyerPhone: booking.customerPhone,
    deliveryAddress: booking.deliveryAddressSnapshot || 'Default Hub Pickup',
    deliveryPincode: booking.deliveryPincode,
    godownId: booking.locationId,
    godownName: row.location_name,
    godownCode: row.location_code,
    godownAddress: row.location_address,
    godownLegalName: row.location_legal_name || null,
    godownGstin: row.location_gstin || null,
    godownState: row.location_state || 'West Bengal',
    godownCity: row.location_city || null,
    godownPhone: row.location_phone || null,
    godownMobile: row.location_mobile || null,
    godownPincode: row.location_pincode || null,
    ewayBillNo: row.eway_bill_no || null,
    transportMode: row.transport_mode || '1 - Road',
    supplyType: row.supply_type || 'Outward-Supply',
    transactionType: row.transaction_type || 'Regular',
    approxDistanceKm: row.approx_distance_km ?? null,
    ewayGeneratedAt: row.eway_generated_at || null,
    ewayValidUpto: row.eway_valid_upto || null,
    transporterId: row.transporter_id || null,
    transporterName: row.transporter_name || null,
    transportDocNo: row.transport_doc_no || null,
    transportDocDate: row.transport_doc_date || null,
    vehicleNo: row.vehicle_no || booking.vehicleNumber || null,
    cewbNo: row.cewb_no || null,
    roundOffPaise: row.round_off_paise ?? 0,
    bookingStatus: booking.status,
    reservationStatus,
    vehicleNumber: booking.vehicleNumber,
    driverName: booking.driverName,
    driverPhone: booking.driverPhone,
    deliverySlotLabel: booking.deliverySlotLabel,
    notes: booking.customerNotes,
    totalWeightKg: (booking.totalShippingWeightGrams / 1000).toFixed(2),
    subtotalInr: (booking.subtotalPaise / 100).toFixed(2),
    deliveryChargeInr: (booking.deliveryChargePaise / 100).toFixed(2),
    totalAmountInr: (booking.grandTotalPaise / 100).toFixed(2),
    isOperationalBill: true,
    items: booking.items.map((item) => ({
      productId: item.productId,
      productName: item.productNameSnapshot,
      sku: item.sku,
      salesUnit: item.salesUnitSnapshot,
      baseUnit: item.baseUnitSnapshot,
      salesQty: item.qty,
      baseQtyFormatted: (item.baseUnitQtyMillis / 1000).toFixed(3),
      unitPriceInr: (item.ratePaiseSnapshot / 100).toFixed(2),
      lineTotalInr: (item.lineTotalPaise / 100).toFixed(2),
    })),
  };
}
