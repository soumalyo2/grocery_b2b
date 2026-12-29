import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../database/db';
import { AppError } from './authService';
import { recordAudit } from './auditService';
import { sseHub } from './sseHub';
import { normalizePhone, isValidPhone } from '../../../shared/validation';
import type { LocationDto, UserDto } from '../../../shared/types';

export function listLocations(activeOnly = false): LocationDto[] {
  const db = getDb();
  const where = activeOnly ? 'WHERE is_active = 1' : '';
  const rows = db.prepare(`SELECT * FROM locations ${where} ORDER BY name ASC`).all() as any[];
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    code: r.code,
    address: r.address,
    branchId: r.branch_id ?? null,
    isActive: r.is_active === 1,
    createdAt: r.created_at,
  }));
}

export function setLocationActive(locationId: string, isActive: boolean, actorId: string): LocationDto {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM locations WHERE id = ?').get(locationId) as any;
  if (!existing) throw new AppError(404, 'Location not found');

  db.transaction(() => {
    db.prepare(`UPDATE locations SET is_active = ?, updated_at = datetime('now') WHERE id = ?`).run(
      isActive ? 1 : 0,
      locationId
    );
    recordAudit({
      actorId,
      actorRole: 'SUPER_ADMIN',
      locationId,
      action: isActive ? 'LOCATION_ACTIVATED' : 'LOCATION_DEACTIVATED',
      entityType: 'LOCATION',
      entityId: locationId,
      details: { name: existing.name },
    });
  })();

  sseHub.broadcast({ type: 'LOCATION_UPDATED', locationId, timestamp: new Date().toISOString() });
  return listLocations().find((l) => l.id === locationId)!;
}

export function listAdmins(): UserDto[] {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT u.*, l.name as location_name, l.code as location_code
      FROM users u
      LEFT JOIN locations l ON u.location_id = l.id
      WHERE u.role = 'LOCATION_ADMIN'
      ORDER BY l.name ASC, u.created_at ASC
    `)
    .all() as any[];

  return rows.map((r, idx) => ({
    id: r.id,
    name: r.name,
    phone: r.phone,
    role: r.role,
    locationId: r.location_id,
    locationName: r.location_name,
    adminCode: `ADM-${r.location_code || 'HUB'}-${String(idx + 1).padStart(3, '0')}`,
    lastActiveAt: r.last_active_at ?? null,
    mustChangePassword: r.must_change_password === 1,
    isActive: r.is_active === 1,
    createdAt: r.created_at,
  }));
}

export function createLocationAdmin(
  input: { name: string; phone: string; password: string; locationId: string },
  actorId: string
): UserDto {
  const db = getDb();
  const phone = normalizePhone(input.phone);
  if (!isValidPhone(phone)) throw new AppError(400, 'Please enter a valid 10-digit phone number');

  const loc = db.prepare('SELECT id, name FROM locations WHERE id = ?').get(input.locationId) as any;
  if (!loc) throw new AppError(404, 'Location not found');

  const existing = db.prepare('SELECT id FROM users WHERE phone = ?').get(phone);
  if (existing) throw new AppError(409, 'Phone number is already in use');

  const adminId = uuidv4();
  const passwordHash = bcrypt.hashSync(input.password, 10);

  db.transaction(() => {
    db.prepare(`
      INSERT INTO users (id, name, phone, password_hash, role, location_id, is_active)
      VALUES (?, ?, ?, ?, 'LOCATION_ADMIN', ?, 1)
    `).run(adminId, input.name.trim(), phone, passwordHash, input.locationId);

    db.prepare(`
      INSERT INTO admin_assignments (id, admin_user_id, location_id, is_primary, is_active, assigned_by)
      VALUES (?, ?, ?, 1, 1, ?)
    `).run(uuidv4(), adminId, input.locationId, actorId);

    recordAudit({
      actorId,
      actorRole: 'SUPER_ADMIN',
      locationId: input.locationId,
      action: 'ADMIN_CREATED',
      entityType: 'USER',
      entityId: adminId,
      details: { name: input.name.trim(), phone, locationName: loc.name },
    });
  })();

  sseHub.broadcast({ type: 'ADMIN_UPDATED', locationId: input.locationId, timestamp: new Date().toISOString() });
  return listAdmins().find((a) => a.id === adminId)!;
}

export function updateLocationAdmin(
  adminId: string,
  updates: { name?: string; locationId?: string; isActive?: boolean },
  actorId: string
): UserDto {
  const db = getDb();
  const existing = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'LOCATION_ADMIN'").get(adminId) as any;
  if (!existing) throw new AppError(404, 'Admin account not found');

  const nextLocationId = updates.locationId ?? existing.location_id;
  const nextActive = updates.isActive !== undefined ? (updates.isActive ? 1 : 0) : existing.is_active;

  if (nextActive === 0 && existing.is_active === 1 && existing.location_id) {
    const otherActive = db
      .prepare("SELECT COUNT(*) as cnt FROM users WHERE role = 'LOCATION_ADMIN' AND location_id = ? AND is_active = 1 AND id != ?")
      .get(existing.location_id, adminId) as { cnt: number };
    if ((otherActive?.cnt ?? 0) === 0) {
      throw new AppError(409, 'Cannot deactivate the only active Hub Admin for this godown');
    }
  }

  db.transaction(() => {
    db.prepare(`
      UPDATE users SET name = ?, location_id = ?, is_active = ?, updated_at = datetime('now') WHERE id = ?
    `).run(updates.name?.trim() ?? existing.name, nextLocationId, nextActive, adminId);

    if (nextActive === 0) {
      db.prepare('UPDATE sessions SET is_revoked = 1 WHERE user_id = ?').run(adminId);
    }

    recordAudit({
      actorId,
      actorRole: 'SUPER_ADMIN',
      locationId: nextLocationId,
      action: 'ADMIN_UPDATED',
      entityType: 'USER',
      entityId: adminId,
      details: updates,
    });
  })();

  sseHub.broadcast({ type: 'ADMIN_UPDATED', locationId: nextLocationId, timestamp: new Date().toISOString() });
  return listAdmins().find((a) => a.id === adminId)!;
}

export function resetAdminPassword(adminId: string, newPassword: string, actorId: string): void {
  const db = getDb();
  const existing = db.prepare("SELECT id, location_id, name FROM users WHERE id = ? AND role = 'LOCATION_ADMIN'").get(adminId) as any;
  if (!existing) throw new AppError(404, 'Admin account not found');

  const hash = bcrypt.hashSync(newPassword, 10);
  db.transaction(() => {
    db.prepare(`UPDATE users SET password_hash = ?, must_change_password = 1, updated_at = datetime('now') WHERE id = ?`).run(hash, adminId);
    db.prepare('UPDATE sessions SET is_revoked = 1 WHERE user_id = ?').run(adminId);
    recordAudit({
      actorId,
      actorRole: 'SUPER_ADMIN',
      locationId: existing.location_id,
      action: 'ADMIN_PASSWORD_RESET',
      entityType: 'USER',
      entityId: adminId,
      details: { adminName: existing.name },
    });
  })();
}

export function listCustomers(filters: { locationId?: string | null; search?: string | null }) {
  const db = getDb();
  const conditions: string[] = ["u.role = 'CUSTOMER'", 'u.is_active = 1', 'COALESCE(c.is_archived, 0) = 0'];
  const params: any[] = [];

  if (filters.locationId) {
    conditions.push(
      '(COALESCE(c.default_location_id, u.location_id) = ? OR EXISTS (SELECT 1 FROM bookings b2 WHERE b2.customer_id = u.id AND b2.location_id = ?) OR EXISTS (SELECT 1 FROM invoices i2 WHERE i2.customer_id = u.id AND i2.godown_id = ?))'
    );
    params.push(filters.locationId, filters.locationId, filters.locationId);
  }

  if (filters.search) {
    conditions.push('(u.name LIKE ? OR u.phone LIKE ? OR COALESCE(c.shop_name, "") LIKE ? OR COALESCE(c.customer_code, "") LIKE ?)');
    const q = `%${filters.search.trim()}%`;
    params.push(q, q, q, q);
  }

  const rows = db
    .prepare(`
      SELECT
        u.id, u.name, u.phone, u.is_active, u.created_at,
        u.customer_type, u.credit_limit_paise, u.current_due_paise,
        COALESCE(c.default_location_id, u.location_id) as default_location_id,
        l.name as location_name, l.code as location_code,
        c.customer_code, c.shop_name, c.owner_name, c.gstin, c.address,
        COALESCE(c.account_type, 'REGULAR_B2B') as account_type,
        (SELECT COUNT(*) FROM bookings b WHERE b.customer_id = u.id ${filters.locationId ? 'AND b.location_id = ?' : ''}) as bg_count,
        (SELECT COALESCE(SUM(b.grand_total_paise), 0) FROM bookings b WHERE b.customer_id = u.id AND b.status NOT IN ('REJECTED', 'CANCELLED') ${filters.locationId ? 'AND b.location_id = ?' : ''}) as bg_spent_paise,
        (SELECT MAX(b.created_at) FROM bookings b WHERE b.customer_id = u.id) as last_bg_at,
        (SELECT COUNT(*) FROM invoices i WHERE i.customer_id = u.id ${filters.locationId ? 'AND i.godown_id = ?' : ''}) as inv_count,
        (SELECT COALESCE(SUM(i.total_amount_paise), 0) FROM invoices i WHERE i.customer_id = u.id ${filters.locationId ? 'AND i.godown_id = ?' : ''}) as inv_spent_paise,
        (SELECT MAX(i.created_at) FROM invoices i WHERE i.customer_id = u.id) as last_inv_at,
        (SELECT COALESCE(SUM(cdl.amount_signed_paise), 0) FROM customer_due_ledger cdl WHERE cdl.customer_id = u.id) as ledger_due_paise
      FROM users u
      LEFT JOIN customers c ON c.user_id = u.id
      LEFT JOIN locations l ON l.id = COALESCE(c.default_location_id, u.location_id)
      WHERE ${conditions.join(' AND ')}
      ORDER BY u.created_at DESC
    `)
    .all(...(filters.locationId ? [filters.locationId, filters.locationId, filters.locationId, filters.locationId, ...params] : params)) as any[];

  return rows.map((r) => {
    const cleanPhone = String(r.phone || '').replace(/\D/g, '');
    const phoneInvalid = !/^[6-9]\d{9}$/.test(cleanPhone);
    const gstinStr = String(r.gstin || '').trim().toUpperCase();
    const gstinInvalid = Boolean(gstinStr) && !/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(gstinStr);
    const totalOrders = (r.bg_count || 0) + (r.inv_count || 0);
    const totalSpentPaise = (r.bg_spent_paise || 0) + (r.inv_spent_paise || 0);
    const lastOrderAt = [r.last_bg_at, r.last_inv_at].filter(Boolean).sort().pop() || null;
    const duePaise = Math.max(0, r.ledger_due_paise || r.current_due_paise || 0);

    return {
      id: r.id,
      name: r.name,
      phone: r.phone,
      customerCode: r.customer_code ?? null,
      shopName: r.shop_name || r.name,
      ownerName: r.owner_name || r.name,
      gstin: r.gstin,
      address: r.address ?? null,
      accountType: r.account_type || 'REGULAR_B2B',
      customerType: r.customer_type || 'DAILY',
      defaultLocationId: r.default_location_id ?? null,
      locationName: r.location_name ?? null,
      locationCode: r.location_code ?? null,
      creditLimitPaise: r.credit_limit_paise ?? 0,
      currentDuePaise: duePaise,
      phoneInvalid,
      gstinInvalid,
      isActive: r.is_active === 1,
      createdAt: r.created_at,
      totalBookings: totalOrders,
      bgCount: r.bg_count || 0,
      invCount: r.inv_count || 0,
      totalSpentPaise,
      lastBookingAt: lastOrderAt,
    };
  });
}

export function resetCustomerPassword(
  customerId: string,
  newPassword: string,
  reason: string,
  actorId: string
): void {
  const db = getDb();
  const existing = db
    .prepare(
      `SELECT u.id, u.name, u.phone, c.shop_name
       FROM users u
       LEFT JOIN customers c ON c.user_id = u.id
       WHERE u.id = ? AND u.role = 'CUSTOMER'`
    )
    .get(customerId) as any;
  if (!existing) throw new AppError(404, 'Customer account not found');

  const hash = bcrypt.hashSync(newPassword, 10);
  db.transaction(() => {
    db.prepare(`UPDATE users SET password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
      hash,
      customerId
    );
    db.prepare('UPDATE sessions SET is_revoked = 1 WHERE user_id = ?').run(customerId);
    recordAudit({
      actorId,
      actorRole: 'SUPER_ADMIN',
      locationId: null,
      action: 'CUSTOMER_PASSWORD_RESET',
      entityType: 'USER',
      entityId: customerId,
      details: {
        shopName: existing.shop_name || existing.name,
        phone: existing.phone,
        reason,
      },
    });
  })();
}

export function deleteOrArchiveCustomerAccount(
  customerId: string,
  reason: string,
  actorId: string
): { mode: 'ARCHIVED' | 'HARD_DELETED'; bookingCount: number } {
  const db = getDb();
  const existing = db
    .prepare(
      `SELECT u.id, u.name, u.phone, c.shop_name
       FROM users u
       LEFT JOIN customers c ON c.user_id = u.id
       WHERE u.id = ? AND u.role = 'CUSTOMER'`
    )
    .get(customerId) as any;
  if (!existing) throw new AppError(404, 'Customer account not found');

  const bookingCount = (
    db.prepare('SELECT COUNT(*) as cnt FROM bookings WHERE customer_id = ?').get(customerId) as { cnt: number }
  ).cnt;

  const mode: 'ARCHIVED' | 'HARD_DELETED' = bookingCount > 0 ? 'ARCHIVED' : 'HARD_DELETED';

  db.transaction(() => {
    db.prepare('UPDATE sessions SET is_revoked = 1 WHERE user_id = ?').run(customerId);

    if (mode === 'ARCHIVED') {
      db.prepare(`UPDATE users SET is_active = 0, updated_at = datetime('now') WHERE id = ?`).run(customerId);
    } else {
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(customerId);
      db.prepare('DELETE FROM customer_addresses WHERE customer_id = ?').run(customerId);
      db.prepare('DELETE FROM customers WHERE user_id = ?').run(customerId);
      db.prepare('DELETE FROM users WHERE id = ?').run(customerId);
    }

    recordAudit({
      actorId,
      actorRole: 'SUPER_ADMIN',
      locationId: null,
      action: 'CUSTOMER_ACCOUNT_DELETED',
      entityType: 'USER',
      entityId: customerId,
      details: {
        mode,
        shopName: existing.shop_name || existing.name,
        phone: existing.phone,
        bookingCount,
        reason,
      },
    });
  })();

  return { mode, bookingCount };
}

export function listDeliveryOpsResources(locationId: string) {
  const db = getDb();
  const vehicles = db.prepare('SELECT * FROM vehicles WHERE location_id = ? AND is_active = 1').all(locationId);
  const drivers = db.prepare('SELECT * FROM drivers WHERE location_id = ? AND is_active = 1').all(locationId);
  const slots = db.prepare('SELECT * FROM delivery_slots WHERE location_id = ? AND is_active = 1').all(locationId);
  return { vehicles, drivers, slots };
}
