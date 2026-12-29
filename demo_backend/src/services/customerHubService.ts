import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import ExcelJS from 'exceljs';
import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../database/db';
import { AppError } from './authService';
import type { UserRole } from '../../../shared/types';

const INDIAN_MOBILE_RE = /^[6-9]\d{9}$/;
const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/;
const PINCODE_RE = /^\d{6}$/;

export function normalizeIndianMobile(raw: string): string {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(2);
  if (digits.length === 11 && digits.startsWith('0')) return digits.slice(1);
  return digits;
}

export function isValidIndianMobile(phone: string): boolean {
  return INDIAN_MOBILE_RE.test(phone);
}

function generateTempPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.randomBytes(10);
  let out = '';
  for (let i = 0; i < 10; i++) {
    out += chars[bytes[i] % chars.length];
  }
  return out;
}

function nextCustomerCode(hubCode: string): string {
  const db = getDb();
  const seqKey = `CUST-${hubCode.toUpperCase()}`;
  db.prepare(`
    INSERT INTO document_sequences (seq_key, current_val)
    VALUES (?, 0)
    ON CONFLICT(seq_key) DO NOTHING
  `).run(seqKey);
  db.prepare(`UPDATE document_sequences SET current_val = current_val + 1, updated_at = datetime('now') WHERE seq_key = ?`).run(seqKey);
  const row = db.prepare('SELECT current_val FROM document_sequences WHERE seq_key = ?').get(seqKey) as { current_val: number };
  // Ensure we don't collide with backfilled rowid codes
  let candidate = row.current_val;
  while (
    db
      .prepare('SELECT 1 FROM customers WHERE customer_code = ?')
      .get(`CUST-${hubCode.toUpperCase()}-${String(candidate).padStart(4, '0')}`)
  ) {
    candidate++;
  }
  if (candidate !== row.current_val) {
    db.prepare('UPDATE document_sequences SET current_val = ? WHERE seq_key = ?').run(candidate, seqKey);
  }
  return `CUST-${hubCode.toUpperCase()}-${String(candidate).padStart(4, '0')}`;
}

export function listHubZones(godownId: string) {
  const db = getDb();
  return db
    .prepare(`
      SELECT id, pincode, area_name, location_id as godown_id, extra_charge_paise, is_active
      FROM serviceable_pincodes
      WHERE location_id = ? AND is_active = 1
      ORDER BY area_name ASC, pincode ASC
    `)
    .all(godownId) as any[];
}

function computeOrderAggregates(customerId: string, godownId: string) {
  const db = getDb();
  // Bookings at this hub
  const bookingRows = db
    .prepare(`
      SELECT id, booking_number as order_no, status, grand_total_paise as total_paise, created_at
      FROM bookings
      WHERE customer_id = ? AND location_id = ?
    `)
    .all(customerId, godownId) as any[];

  // Standalone POS/Admin-Assisted invoices (booking_id IS NULL) at this hub
  const standaloneInvRows = db
    .prepare(`
      SELECT id, invoice_number as order_no, total_amount_paise as total_paise,
             paid_amount_paise, due_amount_paise, created_at
      FROM invoices
      WHERE customer_id = ? AND godown_id = ? AND booking_id IS NULL
    `)
    .all(customerId, godownId) as any[];

  const validBookings = bookingRows.filter((b) => b.status !== 'CANCELLED' && b.status !== 'REJECTED');
  const deliveredBookings = validBookings.filter((b) => b.status === 'DELIVERED').length;
  const pendingBookings = validBookings.filter((b) => !['DELIVERED', 'CANCELLED', 'REJECTED'].includes(b.status)).length;
  const cancelledBookings = bookingRows.filter((b) => b.status === 'CANCELLED' || b.status === 'REJECTED').length;

  const totalOrders = validBookings.length + standaloneInvRows.length;
  const deliveredCount = deliveredBookings + standaloneInvRows.length;
  const pendingCount = pendingBookings;
  const cancelledCount = cancelledBookings;

  const lifetimeVolumePaise =
    validBookings.reduce((s, b) => s + (b.total_paise || 0), 0) +
    standaloneInvRows.reduce((s, i) => s + (i.total_paise || 0), 0);

  const allDates = [
    ...validBookings.map((b) => b.created_at),
    ...standaloneInvRows.map((i) => i.created_at),
  ].sort();
  const lastOrderAt = allDates.length > 0 ? allDates[allDates.length - 1] : null;

  return {
    totalOrders,
    deliveredCount,
    pendingCount,
    cancelledCount,
    lifetimeVolumePaise,
    lastOrderAt,
  };
}

function computeDueBreakdown(customerId: string, godownId: string) {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT entry_type, amount_signed_paise, created_at
      FROM customer_due_ledger
      WHERE customer_id = ? AND godown_id = ?
      ORDER BY created_at ASC
    `)
    .all(customerId, godownId) as any[];

  let openingBalancePaise = 0;
  let orderDuesPaise = 0;
  let paymentsReceivedPaise = 0;
  let adjustmentsPaise = 0;
  let lastPaymentAt: string | null = null;
  let lastPaymentAmountPaise = 0;

  for (const r of rows) {
    if (r.entry_type === 'OPENING_BALANCE') openingBalancePaise += r.amount_signed_paise;
    else if (r.entry_type === 'ORDER_INVOICE') orderDuesPaise += r.amount_signed_paise;
    else if (r.entry_type === 'PAYMENT_RECEIVED') {
      paymentsReceivedPaise += Math.abs(r.amount_signed_paise);
      lastPaymentAt = r.created_at;
      lastPaymentAmountPaise = Math.abs(r.amount_signed_paise);
    } else {
      adjustmentsPaise += r.amount_signed_paise;
    }
  }

  const pendingDuePaise = Math.max(0, openingBalancePaise + orderDuesPaise - paymentsReceivedPaise + adjustmentsPaise);
  return {
    openingBalancePaise,
    orderDuesPaise,
    paymentsReceivedPaise,
    adjustmentsPaise,
    pendingDuePaise,
    lastPaymentAt,
    lastPaymentAmountPaise,
  };
}

export function listHubCustomers(filters: {
  godownId: string;
  page?: number;
  limit?: number;
  search?: string;
  status?: 'all' | 'active' | 'due' | 'inactive' | 'archived';
  zoneRouteId?: string;
  sort?: 'recent_order' | 'highest_due' | 'highest_volume' | 'name' | 'created_at';
  order?: 'asc' | 'desc';
}) {
  const db = getDb();
  const status = filters.status || 'all';

  const rows = db
    .prepare(`
      SELECT
        u.id, u.name, u.phone, u.is_active, u.created_at,
        u.customer_type, u.credit_limit_paise, u.current_due_paise,
        c.customer_code, c.shop_name, c.owner_name, c.account_type, c.gstin, c.email,
        c.default_location_id, c.zone_route_id, c.address, c.landmark, c.pincode,
        c.portal_login_enabled, c.must_change_password, COALESCE(c.is_archived, 0) as is_archived,
        sp.area_name as zone_route_name
      FROM users u
      JOIN customers c ON c.user_id = u.id
      LEFT JOIN serviceable_pincodes sp ON c.zone_route_id = sp.id
      WHERE u.role = 'CUSTOMER'
        AND COALESCE(c.default_location_id, u.location_id) = ?
    `)
    .all(filters.godownId) as any[];

  const enriched = rows.map((r) => {
    const agg = computeOrderAggregates(r.id, filters.godownId);
    const due = computeDueBreakdown(r.id, filters.godownId);
    return {
      customer_id: r.id,
      customer_code: r.customer_code || `CUST-HUB-${r.id.slice(0, 4).toUpperCase()}`,
      shop_name: r.shop_name || r.name,
      owner_name: r.owner_name || r.name,
      phone: r.phone,
      phone_invalid: !isValidIndianMobile(normalizeIndianMobile(r.phone)),
      account_type: r.account_type || 'REGULAR_B2B',
      gstin: r.gstin || null,
      email: r.email || null,
      zone_route_id: r.zone_route_id || null,
      zone_route_name: r.zone_route_name || null,
      is_active: r.is_active === 1,
      is_archived: r.is_archived === 1,
      credit_limit: Number(((r.credit_limit_paise || 0) / 100).toFixed(2)),
      total_orders: agg.totalOrders,
      lifetime_volume: Number((agg.lifetimeVolumePaise / 100).toFixed(2)),
      pending_due: Number((due.pendingDuePaise / 100).toFixed(2)),
      last_order_at: agg.lastOrderAt,
      created_at: r.created_at,
    };
  });

  // Hub KPIs (across non-archived customers)
  const nonArchived = enriched.filter((c) => !c.is_archived);
  const kpis = {
    total_customers: nonArchived.length,
    active_count: nonArchived.filter((c) => c.is_active).length,
    inactive_count: nonArchived.filter((c) => !c.is_active).length,
    due_customer_count: nonArchived.filter((c) => c.pending_due > 0).length,
    total_pending_due: Number(nonArchived.reduce((s, c) => s + c.pending_due, 0).toFixed(2)),
  };

  let filtered = enriched.filter((c) => {
    if (status === 'archived') return c.is_archived;
    if (c.is_archived) return false;
    if (status === 'active') return c.is_active;
    if (status === 'inactive') return !c.is_active;
    if (status === 'due') return c.pending_due > 0;
    return true;
  });

  if (filters.zoneRouteId) {
    filtered = filtered.filter((c) => c.zone_route_id === filters.zoneRouteId);
  }

  if (filters.search?.trim()) {
    const q = filters.search.trim().toLowerCase();
    filtered = filtered.filter(
      (c) =>
        c.shop_name.toLowerCase().includes(q) ||
        c.owner_name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.customer_code.toLowerCase().includes(q) ||
        (c.gstin || '').toLowerCase().includes(q)
    );
  }

  const dir = filters.order === 'asc' ? 1 : -1;
  const sort = filters.sort || 'recent_order';
  filtered.sort((a, b) => {
    if (sort === 'highest_due') return (a.pending_due - b.pending_due) * dir;
    if (sort === 'highest_volume') return (a.lifetime_volume - b.lifetime_volume) * dir;
    if (sort === 'name') return a.shop_name.localeCompare(b.shop_name) * (filters.order === 'desc' ? -1 : 1);
    if (sort === 'created_at') return a.created_at.localeCompare(b.created_at) * dir;
    // recent_order
    const da = a.last_order_at || a.created_at;
    const dbDate = b.last_order_at || b.created_at;
    return da.localeCompare(dbDate) * dir;
  });

  const total = filtered.length;
  const limit = filters.limit && [10, 15, 25, 50].includes(filters.limit) ? filters.limit : 15;
  const total_pages = Math.max(1, Math.ceil(total / limit));
  const page = Math.min(Math.max(1, filters.page || 1), total_pages);
  const items = filtered.slice((page - 1) * limit, page * limit);

  return {
    items,
    pagination: { page, limit, total, total_pages },
    kpis,
  };
}

export function checkCustomerPhone(rawPhone: string, godownId: string) {
  const normalized = normalizeIndianMobile(rawPhone);
  if (!isValidIndianMobile(normalized)) {
    throw new AppError(400, 'Enter a valid 10-digit Indian mobile number starting with 6–9');
  }
  const db = getDb();
  const row = db
    .prepare(`
      SELECT u.id, u.name, u.phone, COALESCE(c.default_location_id, u.location_id) as cust_godown_id,
             c.customer_code, c.shop_name
      FROM users u
      LEFT JOIN customers c ON c.user_id = u.id
      WHERE u.phone = ?
      LIMIT 1
    `)
    .get(normalized) as any;

  if (!row) return { exists: false };

  if (row.cust_godown_id === godownId) {
    return {
      exists: true,
      same_hub: true,
      customer_id: row.id,
      customer_code: row.customer_code,
      shop_name: row.shop_name || row.name,
    };
  }

  // Never leak other hub's name, orders, or dues
  return {
    exists: true,
    same_hub: false,
    message: 'This mobile number is already registered with another hub.',
  };
}

export function createHubCustomer(input: {
  godownId: string;
  shopName: string;
  ownerName: string;
  accountType: 'WALKIN_CASH' | 'REGULAR_B2B' | 'CREDIT_B2B' | 'HORECA';
  phone: string;
  email?: string;
  gstin?: string;
  zoneRouteId?: string;
  address?: string;
  landmark?: string;
  pincode?: string;
  creditLimit: number;
  openingDueAmount: number;
  openingDueNote?: string;
  portalLoginEnabled: boolean;
  actorId: string;
  actorRole: UserRole;
}) {
  const phone = normalizeIndianMobile(input.phone);
  if (!isValidIndianMobile(phone)) {
    throw new AppError(400, 'Phone must be a valid 10-digit Indian mobile number starting with 6–9');
  }

  const gstin = input.gstin?.trim() ? input.gstin.trim().toUpperCase() : null;
  if (gstin && !GSTIN_RE.test(gstin)) {
    throw new AppError(400, 'Invalid 15-character Indian GSTIN format');
  }

  const pincode = input.pincode?.trim() || null;
  if (pincode && !PINCODE_RE.test(pincode)) {
    throw new AppError(400, 'Pincode must be exactly 6 digits');
  }

  if (input.creditLimit < 0) {
    throw new AppError(400, 'Credit limit cannot be negative');
  }
  if ((input.actorRole === 'STAFF' || input.actorRole === 'GODOWN_STAFF') && (input.creditLimit > 0 || input.openingDueAmount > 0)) {
    throw new AppError(403, 'Staff cannot set credit limit or opening due balance');
  }
  if (input.actorRole === 'LOCATION_ADMIN' && input.creditLimit > 500000) {
    throw new AppError(403, 'Hub Admin credit limit cap is ₹5,00,000. Higher limits require Super Admin.');
  }
  if (input.openingDueAmount < 0) {
    throw new AppError(400, 'Opening pending due cannot be negative');
  }
  if (input.openingDueAmount > 0 && !input.openingDueNote?.trim()) {
    throw new AppError(400, 'Opening balance note / bill reference is required when opening due > 0');
  }

  const db = getDb();
  const id = uuidv4();
  let tempPassword: string | undefined;
  let customerCode = '';
  let geofenceWarning = false;

  db.transaction(() => {
    const loc = db.prepare('SELECT id, code, name FROM locations WHERE id = ?').get(input.godownId) as
      | { id: string; code: string; name: string }
      | undefined;
    if (!loc) throw new AppError(404, 'Godown not found');

    const dup = db
      .prepare('SELECT id, COALESCE(location_id, (SELECT default_location_id FROM customers WHERE user_id = users.id)) as cust_godown_id FROM users WHERE phone = ?')
      .get(phone) as { id: string; cust_godown_id: string | null } | undefined;
    if (dup) {
      const sameHub = dup.cust_godown_id === loc.id;
      throw new AppError(
        409,
        sameHub
          ? 'A customer with this mobile number already exists in your hub'
          : 'A customer with this mobile number already exists in another hub',
        'PHONE_EXISTS',
        {
          existingCustomerId: sameHub ? dup.id : undefined,
          sameHub,
        }
      );
    }

    if (pincode) {
      const serv = db
        .prepare('SELECT 1 FROM serviceable_pincodes WHERE location_id = ? AND pincode = ? AND is_active = 1')
        .get(loc.id, pincode);
      if (!serv) geofenceWarning = true;
    }

    customerCode = nextCustomerCode(loc.code);
    if (input.portalLoginEnabled) {
      tempPassword = generateTempPassword();
    }
    const passwordHash = tempPassword
      ? bcrypt.hashSync(tempPassword, 10)
      : bcrypt.hashSync(generateTempPassword(), 10);

    const creditLimitPaise = Math.round(input.creditLimit * 100);
    const openingDuePaise = Math.round(input.openingDueAmount * 100);
    const custType = input.accountType === 'CREDIT_B2B' || input.accountType === 'HORECA' ? 'MONTHLY' : 'DAILY';

    db.prepare(`
      INSERT INTO users (
        id, name, phone, password_hash, role, location_id, customer_type,
        credit_limit_paise, current_due_paise, is_active
      ) VALUES (?, ?, ?, ?, 'CUSTOMER', ?, ?, ?, ?, 1)
    `).run(id, input.shopName.trim(), phone, passwordHash, loc.id, custType, creditLimitPaise, openingDuePaise);

    db.prepare(`
      INSERT INTO customers (
        user_id, customer_code, shop_name, owner_name, account_type, gstin, email,
        default_location_id, zone_route_id, address, landmark, pincode,
        portal_login_enabled, must_change_password, is_archived, created_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)
    `).run(
      id,
      customerCode,
      input.shopName.trim(),
      input.ownerName.trim(),
      input.accountType,
      gstin,
      input.email?.trim() || null,
      loc.id,
      input.zoneRouteId || null,
      input.address?.trim() || null,
      input.landmark?.trim() || null,
      pincode,
      input.portalLoginEnabled ? 1 : 0,
      input.portalLoginEnabled ? 1 : 0,
      input.actorId
    );

    if (openingDuePaise > 0) {
      db.prepare(`
        INSERT INTO customer_due_ledger (
          id, customer_id, godown_id, entry_type, ref_type, ref_id, amount_signed_paise, note, created_by
        ) VALUES (?, ?, ?, 'OPENING_BALANCE', 'OFFLINE_BILL', ?, ?, ?, ?)
      `).run(uuidv4(), id, loc.id, `OPEN-${customerCode}`, openingDuePaise, input.openingDueNote!.trim(), input.actorId);

      db.prepare(`
        INSERT INTO customer_audit_logs (id, customer_id, godown_id, action, after_json, reason, performed_by)
        VALUES (?, ?, ?, 'OPENING_BALANCE_ADDED', ?, ?, ?)
      `).run(uuidv4(), id, loc.id, JSON.stringify({ opening_due_paise: openingDuePaise }), input.openingDueNote!.trim(), input.actorId);
    }

    db.prepare(`
      INSERT INTO customer_audit_logs (id, customer_id, godown_id, action, after_json, performed_by)
      VALUES (?, ?, ?, 'CREATED', ?, ?)
    `).run(
      uuidv4(),
      id,
      loc.id,
      JSON.stringify({ customer_code: customerCode, shop_name: input.shopName.trim(), phone, account_type: input.accountType }),
      input.actorId
    );
  })();

  return {
    customer: getHubCustomerDetail(id, input.godownId).customer,
    geofence_warning: geofenceWarning,
    temporary_password: tempPassword,
  };
}

function getScopedCustomerOrThrow(customerId: string, godownId: string) {
  const db = getDb();
  const row = db
    .prepare(`
      SELECT
        u.id, u.name, u.phone, u.is_active, u.created_at,
        u.customer_type, u.credit_limit_paise, u.current_due_paise, u.location_id,
        c.customer_code, c.shop_name, c.owner_name, c.account_type, c.gstin, c.email,
        c.default_location_id, c.zone_route_id, c.address, c.landmark, c.pincode,
        c.portal_login_enabled, c.must_change_password, COALESCE(c.is_archived, 0) as is_archived,
        sp.area_name as zone_route_name,
        loc.name as godown_name, loc.code as godown_code
      FROM users u
      JOIN customers c ON c.user_id = u.id
      LEFT JOIN serviceable_pincodes sp ON c.zone_route_id = sp.id
      LEFT JOIN locations loc ON loc.id = COALESCE(c.default_location_id, u.location_id)
      WHERE u.id = ? AND u.role = 'CUSTOMER'
    `)
    .get(customerId) as any;

  if (!row) throw new AppError(404, 'Customer not found');

  const ownerHub = row.default_location_id || row.location_id;
  if (ownerHub !== godownId) {
    throw new AppError(403, 'Access denied: customer belongs to another godown');
  }
  return row;
}

export function getHubCustomerDetail(customerId: string, godownId: string) {
  const r = getScopedCustomerOrThrow(customerId, godownId);
  const agg = computeOrderAggregates(customerId, godownId);
  const due = computeDueBreakdown(customerId, godownId);

  return {
    customer: {
      customer_id: r.id,
      customer_code: r.customer_code,
      shop_name: r.shop_name || r.name,
      owner_name: r.owner_name || r.name,
      phone: r.phone,
      phone_invalid: !isValidIndianMobile(normalizeIndianMobile(r.phone)),
      email: r.email,
      gstin: r.gstin,
      account_type: r.account_type || 'REGULAR_B2B',
      godown_id: r.default_location_id || r.location_id,
      godown_name: r.godown_name,
      godown_code: r.godown_code,
      zone_route_id: r.zone_route_id,
      zone_route_name: r.zone_route_name,
      address: r.address,
      landmark: r.landmark,
      pincode: r.pincode,
      credit_limit: Number(((r.credit_limit_paise || 0) / 100).toFixed(2)),
      portal_login_enabled: r.portal_login_enabled === 1,
      must_change_password: r.must_change_password === 1,
      is_active: r.is_active === 1,
      is_archived: r.is_archived === 1,
      created_at: r.created_at,
    },
    order_summary: {
      total_orders: agg.totalOrders,
      delivered_count: agg.deliveredCount,
      pending_count: agg.pendingCount,
      cancelled_count: agg.cancelledCount,
      lifetime_volume: Number((agg.lifetimeVolumePaise / 100).toFixed(2)),
      last_order_at: agg.lastOrderAt,
    },
    due_breakdown: {
      opening_balance: Number((due.openingBalancePaise / 100).toFixed(2)),
      order_dues: Number((due.orderDuesPaise / 100).toFixed(2)),
      payments_received: Number((due.paymentsReceivedPaise / 100).toFixed(2)),
      adjustments: Number((due.adjustmentsPaise / 100).toFixed(2)),
      pending_due: Number((due.pendingDuePaise / 100).toFixed(2)),
      last_payment_at: due.lastPaymentAt,
      last_payment_amount: Number((due.lastPaymentAmountPaise / 100).toFixed(2)),
    },
  };
}

export function updateHubCustomer(input: {
  customerId: string;
  godownId: string;
  shopName?: string;
  ownerName?: string;
  accountType?: 'WALKIN_CASH' | 'REGULAR_B2B' | 'CREDIT_B2B' | 'HORECA';
  phone?: string;
  email?: string | null;
  gstin?: string | null;
  zoneRouteId?: string | null;
  address?: string | null;
  landmark?: string | null;
  pincode?: string | null;
  creditLimit?: number;
  customerCodeAttempt?: string;
  godownIdAttempt?: string;
  actorId: string;
  actorRole: UserRole;
}) {
  const db = getDb();
  const existing = getScopedCustomerOrThrow(input.customerId, input.godownId);

  if (input.customerCodeAttempt && input.customerCodeAttempt !== existing.customer_code) {
    throw new AppError(400, 'customer_code is immutable and cannot be changed');
  }
  if (input.godownIdAttempt && input.godownIdAttempt !== input.godownId && input.actorRole !== 'SUPER_ADMIN') {
    throw new AppError(403, 'godown_id cannot be reassigned by Hub Admin');
  }

  let nextPhone = existing.phone;
  if (input.phone !== undefined) {
    const normalized = normalizeIndianMobile(input.phone);
    if (!isValidIndianMobile(normalized)) {
      throw new AppError(400, 'Phone must be a valid 10-digit Indian mobile number starting with 6–9');
    }
    const dup = db.prepare('SELECT id FROM users WHERE phone = ? AND id != ?').get(normalized, existing.id);
    if (dup) throw new AppError(409, 'Mobile number is already used by another account');
    nextPhone = normalized;
  }

  const nextGstin = input.gstin !== undefined ? (input.gstin?.trim() ? input.gstin.trim().toUpperCase() : null) : existing.gstin;
  if (nextGstin && !GSTIN_RE.test(nextGstin)) {
    throw new AppError(400, 'Invalid 15-character Indian GSTIN format');
  }

  const nextPincode = input.pincode !== undefined ? (input.pincode?.trim() || null) : existing.pincode;
  if (nextPincode && !PINCODE_RE.test(nextPincode)) {
    throw new AppError(400, 'Pincode must be exactly 6 digits');
  }

  if (input.creditLimit !== undefined) {
    if (input.creditLimit < 0) throw new AppError(400, 'Credit limit cannot be negative');
    if (input.actorRole === 'LOCATION_ADMIN' && input.creditLimit > 500000) {
      throw new AppError(403, 'Hub Admin credit limit cap is ₹5,00,000');
    }
  }

  db.transaction(() => {
    const nextShop = input.shopName?.trim() || existing.shop_name || existing.name;
    const nextOwner = input.ownerName?.trim() || existing.owner_name || existing.name;
    const nextCreditPaise =
      input.creditLimit !== undefined ? Math.round(input.creditLimit * 100) : existing.credit_limit_paise;

    db.prepare(`UPDATE users SET name = ?, phone = ?, credit_limit_paise = ?, updated_at = datetime('now') WHERE id = ?`).run(
      nextShop,
      nextPhone,
      nextCreditPaise,
      existing.id
    );

    db.prepare(`
      UPDATE customers
      SET shop_name = ?, owner_name = ?, account_type = ?, email = ?, gstin = ?,
          zone_route_id = ?, address = ?, landmark = ?, pincode = ?, updated_at = datetime('now')
      WHERE user_id = ?
    `).run(
      nextShop,
      nextOwner,
      input.accountType || existing.account_type,
      input.email !== undefined ? input.email : existing.email,
      nextGstin,
      input.zoneRouteId !== undefined ? input.zoneRouteId : existing.zone_route_id,
      input.address !== undefined ? input.address : existing.address,
      input.landmark !== undefined ? input.landmark : existing.landmark,
      nextPincode,
      existing.id
    );

    db.prepare(`
      INSERT INTO customer_audit_logs (id, customer_id, godown_id, action, before_json, after_json, performed_by)
      VALUES (?, ?, ?, 'UPDATED', ?, ?, ?)
    `).run(
      uuidv4(),
      existing.id,
      input.godownId,
      JSON.stringify({ shop_name: existing.shop_name, phone: existing.phone, credit_limit_paise: existing.credit_limit_paise }),
      JSON.stringify({ shop_name: nextShop, phone: nextPhone, credit_limit_paise: nextCreditPaise }),
      input.actorId
    );
  })();

  return getHubCustomerDetail(existing.id, input.godownId);
}

export function resetHubCustomerPassword(customerId: string, godownId: string, actorId: string) {
  const db = getDb();
  const existing = getScopedCustomerOrThrow(customerId, godownId);
  const temporaryPassword = generateTempPassword();
  const hash = bcrypt.hashSync(temporaryPassword, 10);

  db.transaction(() => {
    db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(hash, existing.id);
    db.prepare(`
      UPDATE customers
      SET portal_login_enabled = 1, must_change_password = 1, updated_at = datetime('now')
      WHERE user_id = ?
    `).run(existing.id);

    // Revoke all active sessions for this customer
    db.prepare(`UPDATE sessions SET is_revoked = 1 WHERE user_id = ?`).run(existing.id);

    db.prepare(`
      INSERT INTO customer_audit_logs (id, customer_id, godown_id, action, reason, performed_by)
      VALUES (?, ?, ?, 'PASSWORD_RESET', 'One-time temporary password generated', ?)
    `).run(uuidv4(), existing.id, godownId, actorId);
  })();

  return { temporary_password: temporaryPassword };
}

export function listCustomerOrders(input: {
  customerId: string;
  godownId: string;
  page?: number;
  limit?: number;
  status?: 'all' | 'pending' | 'dispatched' | 'delivered' | 'cancelled';
  dateFrom?: string;
  dateTo?: string;
  search?: string;
}) {
  getScopedCustomerOrThrow(input.customerId, input.godownId);
  const db = getDb();

  const bookings = db
    .prepare(`
      SELECT b.id, b.booking_number as order_no, b.status, b.grand_total_paise as total_paise, b.created_at,
             (SELECT COUNT(*) FROM booking_items bi WHERE bi.booking_id = b.id) as item_count,
             (SELECT COALESCE(SUM(bi.qty), 0) FROM booking_items bi WHERE bi.booking_id = b.id) as total_units,
             (SELECT gp.sales_unit FROM booking_items bi JOIN godown_products gp ON bi.godown_product_id = gp.id WHERE bi.booking_id = b.id LIMIT 1) as first_unit,
             inv.paid_amount_paise, inv.due_amount_paise
      FROM bookings b
      LEFT JOIN invoices inv ON inv.booking_id = b.id
      WHERE b.customer_id = ? AND b.location_id = ?
    `)
    .all(input.customerId, input.godownId) as any[];

  const standaloneInvoices = db
    .prepare(`
      SELECT i.id, i.invoice_number as order_no, i.total_amount_paise as grand_total_paise,
             i.paid_amount_paise, i.due_amount_paise, i.created_at,
             (SELECT COUNT(*) FROM invoice_items ii WHERE ii.invoice_id = i.id) as item_count,
             (SELECT COALESCE(SUM(ii.qty), 0) FROM invoice_items ii WHERE ii.invoice_id = i.id) as total_units,
             (SELECT ii.unit_type FROM invoice_items ii WHERE ii.invoice_id = i.id LIMIT 1) as first_unit
      FROM invoices i
      WHERE i.customer_id = ? AND i.godown_id = ? AND i.booking_id IS NULL
    `)
    .all(input.customerId, input.godownId) as any[];

  const normalized = [
    ...bookings.map((b) => {
      const units = Number(b.total_units || 0);
      const unitLabel = b.first_unit || 'Unit';
      const paid = Number(b.paid_amount_paise ?? 0);
      const due = Number(b.due_amount_paise ?? b.total_paise ?? 0);
      const payStatus = paid >= (b.total_paise || 0) && (b.total_paise || 0) > 0 ? 'Paid' : paid > 0 ? 'Partial' : 'Unpaid';
      return {
        order_id: b.id,
        source_type: 'BOOKING',
        order_no: b.order_no,
        created_at: b.created_at,
        item_count: b.item_count || 0,
        total_units_label: `${units} ${unitLabel}${units === 1 ? '' : 's'}`,
        total_amount: Number(((b.total_paise || 0) / 100).toFixed(2)),
        paid_amount: Number((paid / 100).toFixed(2)),
        due_amount: Number((due / 100).toFixed(2)),
        payment_status: payStatus,
        status: b.status,
      };
    }),
    ...standaloneInvoices.map((i) => {
      const units = Number(i.total_units || 0);
      const unitLabel = i.first_unit || 'Unit';
      const paid = Number(i.paid_amount_paise || 0);
      const due = Number(i.due_amount_paise || 0);
      const payStatus = due <= 0 ? 'Paid' : paid > 0 ? 'Partial' : 'Unpaid';
      return {
        order_id: i.id,
        source_type: 'INVOICE',
        order_no: i.order_no,
        created_at: i.created_at,
        item_count: i.item_count || 0,
        total_units_label: `${units} ${unitLabel}${units === 1 ? '' : 's'}`,
        total_amount: Number(((i.grand_total_paise || 0) / 100).toFixed(2)),
        paid_amount: Number(((i.paid_amount_paise || 0) / 100).toFixed(2)),
        due_amount: Number(((i.due_amount_paise || 0) / 100).toFixed(2)),
        payment_status: payStatus,
        status: 'DELIVERED',
      };
    }),
  ].sort((a, b) => b.created_at.localeCompare(a.created_at));

  const due = computeDueBreakdown(input.customerId, input.godownId);
  const summary = {
    total_orders: normalized.filter((o) => o.status !== 'CANCELLED' && o.status !== 'REJECTED').length,
    delivered_count: normalized.filter((o) => o.status === 'DELIVERED').length,
    in_progress_count: normalized.filter((o) => !['DELIVERED', 'CANCELLED', 'REJECTED'].includes(o.status)).length,
    cancelled_count: normalized.filter((o) => o.status === 'CANCELLED' || o.status === 'REJECTED').length,
    lifetime_value: Number(
      normalized
        .filter((o) => o.status !== 'CANCELLED' && o.status !== 'REJECTED')
        .reduce((s, o) => s + o.total_amount, 0)
        .toFixed(2)
    ),
    opening_due_non_order: Number((due.openingBalancePaise / 100).toFixed(2)),
  };

  let filtered = normalized;
  if (input.status && input.status !== 'all') {
    filtered = filtered.filter((o) => {
      if (input.status === 'pending') return ['PENDING', 'ACCEPTED', 'PREPARING', 'PACKED'].includes(o.status);
      if (input.status === 'dispatched') return ['VEHICLE_ASSIGNED', 'OUT_FOR_DELIVERY'].includes(o.status);
      if (input.status === 'delivered') return o.status === 'DELIVERED';
      if (input.status === 'cancelled') return ['CANCELLED', 'REJECTED'].includes(o.status);
      return true;
    });
  }
  if (input.dateFrom) filtered = filtered.filter((o) => o.created_at.slice(0, 10) >= input.dateFrom!);
  if (input.dateTo) filtered = filtered.filter((o) => o.created_at.slice(0, 10) <= input.dateTo!);
  if (input.search?.trim()) {
    const q = input.search.trim().toLowerCase();
    filtered = filtered.filter((o) => o.order_no.toLowerCase().includes(q));
  }

  const total = filtered.length;
  const limit = input.limit && input.limit > 0 ? Math.min(input.limit, 50) : 10;
  const total_pages = Math.max(1, Math.ceil(total / limit));
  const page = Math.min(Math.max(1, input.page || 1), total_pages);
  const items = filtered.slice((page - 1) * limit, page * limit);

  return { summary, items, pagination: { page, limit, total, total_pages } };
}

export function listCustomerDues(customerId: string, godownId: string, page = 1, limit = 20) {
  getScopedCustomerOrThrow(customerId, godownId);
  const db = getDb();

  const rows = db
    .prepare(`
      SELECT l.*, u.name as created_by_name
      FROM customer_due_ledger l
      LEFT JOIN users u ON l.created_by = u.id
      WHERE l.customer_id = ? AND l.godown_id = ?
      ORDER BY l.created_at ASC, l.rowid ASC
    `)
    .all(customerId, godownId) as any[];

  let running = 0;
  const withBalance = rows
    .map((r) => {
      running += r.amount_signed_paise;
      return {
        id: r.id,
        entry_type: r.entry_type,
        ref_type: r.ref_type,
        ref_id: r.ref_id,
        amount_signed: Number((r.amount_signed_paise / 100).toFixed(2)),
        running_balance: Number((running / 100).toFixed(2)),
        note: r.note,
        created_by_name: r.created_by_name || 'System',
        created_at: r.created_at,
      };
    })
    .reverse(); // most recent first

  const total = withBalance.length;
  const total_pages = Math.max(1, Math.ceil(total / limit));
  const safePage = Math.min(Math.max(1, page), total_pages);
  const items = withBalance.slice((safePage - 1) * limit, safePage * limit);

  const due = computeDueBreakdown(customerId, godownId);
  return {
    items,
    pagination: { page: safePage, limit, total, total_pages },
    due_breakdown: {
      opening_balance: Number((due.openingBalancePaise / 100).toFixed(2)),
      order_dues: Number((due.orderDuesPaise / 100).toFixed(2)),
      payments_received: Number((due.paymentsReceivedPaise / 100).toFixed(2)),
      adjustments: Number((due.adjustmentsPaise / 100).toFixed(2)),
      pending_due: Number((due.pendingDuePaise / 100).toFixed(2)),
    },
  };
}

export function setCustomerStatus(customerId: string, godownId: string, isActive: boolean, actorId: string) {
  const db = getDb();
  const existing = getScopedCustomerOrThrow(customerId, godownId);

  db.transaction(() => {
    db.prepare(`UPDATE users SET is_active = ?, updated_at = datetime('now') WHERE id = ?`).run(
      isActive ? 1 : 0,
      existing.id
    );
    if (!isActive) {
      db.prepare(`UPDATE sessions SET is_revoked = 1 WHERE user_id = ?`).run(existing.id);
    }
    db.prepare(`
      INSERT INTO customer_audit_logs (id, customer_id, godown_id, action, before_json, after_json, performed_by)
      VALUES (?, ?, ?, 'STATUS_CHANGED', ?, ?, ?)
    `).run(
      uuidv4(),
      existing.id,
      godownId,
      JSON.stringify({ is_active: existing.is_active === 1 }),
      JSON.stringify({ is_active: isActive }),
      actorId
    );
  })();

  return { ok: true, is_active: isActive };
}

export function archiveCustomer(customerId: string, godownId: string, actorId: string) {
  const db = getDb();
  const existing = getScopedCustomerOrThrow(customerId, godownId);
  const due = computeDueBreakdown(customerId, godownId);

  if (due.pendingDuePaise > 0) {
    throw new AppError(
      409,
      `Cannot archive customer with ₹${(due.pendingDuePaise / 100).toFixed(2)} pending due. Clear dues first.`
    );
  }

  const openOrders = (
    db
      .prepare(`
        SELECT COUNT(*) as cnt
        FROM bookings
        WHERE customer_id = ? AND location_id = ?
          AND status NOT IN ('DELIVERED', 'CANCELLED', 'REJECTED')
      `)
      .get(customerId, godownId) as { cnt: number }
  ).cnt;

  if (openOrders > 0) {
    throw new AppError(409, `Cannot archive customer with ${openOrders} active/open order(s).`);
  }

  db.transaction(() => {
    db.prepare(`
      UPDATE customers
      SET is_archived = 1, deleted_at = datetime('now'), deleted_by = ?, updated_at = datetime('now')
      WHERE user_id = ?
    `).run(actorId, existing.id);
    db.prepare(`UPDATE users SET is_active = 0, updated_at = datetime('now') WHERE id = ?`).run(existing.id);
    db.prepare(`UPDATE sessions SET is_revoked = 1 WHERE user_id = ?`).run(existing.id);
    db.prepare(`
      INSERT INTO customer_audit_logs (id, customer_id, godown_id, action, performed_by)
      VALUES (?, ?, ?, 'ARCHIVED', ?)
    `).run(uuidv4(), existing.id, godownId, actorId);
  })();

  return { ok: true };
}

export function restoreCustomer(customerId: string, godownId: string, actorId: string) {
  const db = getDb();
  const existing = getScopedCustomerOrThrow(customerId, godownId);

  db.transaction(() => {
    db.prepare(`
      UPDATE customers
      SET is_archived = 0, deleted_at = NULL, deleted_by = NULL, updated_at = datetime('now')
      WHERE user_id = ?
    `).run(existing.id);
    db.prepare(`UPDATE users SET is_active = 1, updated_at = datetime('now') WHERE id = ?`).run(existing.id);
    db.prepare(`
      INSERT INTO customer_audit_logs (id, customer_id, godown_id, action, performed_by)
      VALUES (?, ?, ?, 'RESTORED', ?)
    `).run(uuidv4(), existing.id, godownId, actorId);
  })();

  return { ok: true };
}

export async function exportHubCustomersFile(filters: {
  godownId: string;
  format: 'xlsx' | 'csv';
  search?: string;
  status?: 'all' | 'active' | 'due' | 'inactive' | 'archived';
  zoneRouteId?: string;
}) {
  const data = listHubCustomers({
    godownId: filters.godownId,
    search: filters.search,
    status: filters.status,
    zoneRouteId: filters.zoneRouteId,
    page: 1,
    limit: 50,
  });

  const headers = ['Code', 'Shop Name', 'Owner Name', 'Phone', 'Account Type', 'Zone/Route', 'Status', 'Total Orders', 'Lifetime Volume (₹)', 'Pending Due (₹)'];
  const rows = data.items.map((c) => [
    c.customer_code,
    c.shop_name,
    c.owner_name,
    c.phone,
    c.account_type,
    c.zone_route_name || '',
    c.is_archived ? 'Archived' : c.is_active ? 'Active' : 'Inactive',
    c.total_orders,
    c.lifetime_volume.toFixed(2),
    c.pending_due.toFixed(2),
  ]);

  if (filters.format === 'csv') {
    const esc = (v: any) => `"${String(v).replace(/"/g, '""')}"`;
    const csv = '\uFEFF' + [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
    return {
      filename: `hub-customers-${filters.godownId}.csv`,
      mimeType: 'text/csv; charset=utf-8',
      buffer: Buffer.from(csv, 'utf8'),
    };
  }

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet('Hub Customers');
  ws.addRow(headers);
  for (const r of rows) ws.addRow(r);
  const buf = await wb.xlsx.writeBuffer();
  return {
    filename: `hub-customers-${filters.godownId}.xlsx`,
    mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    buffer: Buffer.from(buf),
  };
}
