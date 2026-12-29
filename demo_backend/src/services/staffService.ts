import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../database/db';
import { AppError } from './authService';
import { recordAudit } from './auditService';
import type { UserRole } from '../../../shared/types';

function nextStaffCode(godownCode: string): string {
  const db = getDb();
  const seqKey = `STF-${godownCode.toUpperCase()}`;
  db.prepare(`
    INSERT INTO document_sequences (seq_key, current_val)
    VALUES (?, 0)
    ON CONFLICT(seq_key) DO NOTHING
  `).run(seqKey);
  db.prepare(`UPDATE document_sequences SET current_val = current_val + 1, updated_at = datetime('now') WHERE seq_key = ?`).run(seqKey);
  const row = db.prepare('SELECT current_val FROM document_sequences WHERE seq_key = ?').get(seqKey) as { current_val: number };
  return `STF-${godownCode.toUpperCase()}-${String(row.current_val).padStart(3, '0')}`;
}

export function listStaff(filters: {
  godownId?: string | null;
  isActive?: boolean | null;
  search?: string;
}) {
  const db = getDb();
  const conditions: string[] = ["u.role = 'GODOWN_STAFF'"];
  const params: any[] = [];

  if (filters.godownId) {
    conditions.push('u.location_id = ?');
    params.push(filters.godownId);
  }
  if (typeof filters.isActive === 'boolean') {
    conditions.push('u.is_active = ?');
    params.push(filters.isActive ? 1 : 0);
  }
  if (filters.search?.trim()) {
    const q = `%${filters.search.trim()}%`;
    conditions.push('(u.name LIKE ? OR u.phone LIKE ? OR COALESCE(u.staff_code, \'\') LIKE ?)');
    params.push(q, q, q);
  }

  const rows = db
    .prepare(`
      SELECT
        u.id, u.name, u.phone, u.role, u.location_id, u.staff_code, u.is_active, u.last_active_at, u.created_at,
        l.name as godown_name, l.code as godown_code,
        (
          SELECT COUNT(*)
          FROM truck_allocations ta
          WHERE (ta.lead_staff_id = u.id OR EXISTS (
            SELECT 1 FROM allocation_assignees aa WHERE aa.allocation_id = ta.id AND aa.user_id = u.id AND aa.unassigned_at IS NULL
          ))
          AND ta.status IN ('ARRIVED', 'UNLOADING', 'COUNTED_BY_STAFF', 'RECOUNT_REQUESTED')
        ) as active_tasks_count,
        (
          SELECT COUNT(*)
          FROM grn_records gr
          JOIN truck_allocations ta ON gr.allocation_id = ta.id
          WHERE ta.counted_by = u.id
        ) as completed_grns_count,
        (
          SELECT COUNT(*)
          FROM count_revisions cr
          WHERE cr.performed_by = u.id AND cr.action = 'SUBMITTED'
        ) as submitted_counts,
        (
          SELECT COUNT(DISTINCT cr.allocation_id)
          FROM count_revisions cr
          JOIN truck_allocations ta ON cr.allocation_id = ta.id
          WHERE ta.counted_by = u.id AND cr.action = 'RECOUNT_REQUESTED'
        ) as recount_hits
      FROM users u
      LEFT JOIN locations l ON u.location_id = l.id
      WHERE ${conditions.join(' AND ')}
      ORDER BY u.is_active DESC, u.name ASC
    `)
    .all(...params) as any[];

  return rows.map((r) => {
    const totalDone = r.completed_grns_count || 0;
    const recounts = r.recount_hits || 0;
    const accuracyPct = totalDone > 0 ? Math.max(0, Math.round(((totalDone - recounts) / totalDone) * 100)) : 100;
    return {
      id: r.id,
      name: r.name,
      phone: r.phone,
      role: r.role,
      godownId: r.location_id,
      godownName: r.godown_name,
      godownCode: r.godown_code,
      staffCode: r.staff_code,
      isActive: r.is_active === 1,
      lastActiveAt: r.last_active_at,
      createdAt: r.created_at,
      activeTasksCount: r.active_tasks_count || 0,
      completedGrnsCount: totalDone,
      submittedCounts: r.submitted_counts || 0,
      accuracyPct,
    };
  });
}

export function createStaff(input: {
  name: string;
  phone: string;
  password: string;
  godownId: string;
  staffCode?: string;
  actorId: string;
  actorRole: UserRole;
}) {
  const db = getDb();
  const id = uuidv4();

  const created = db.transaction(() => {
    const loc = db.prepare('SELECT id, code, name FROM locations WHERE id = ?').get(input.godownId) as
      | { id: string; code: string; name: string }
      | undefined;
    if (!loc) throw new AppError(404, 'Godown not found');

    const dupPhone = db.prepare('SELECT id FROM users WHERE phone = ?').get(input.phone.trim());
    if (dupPhone) throw new AppError(409, 'Phone number is already registered');

    const code = input.staffCode?.trim() || nextStaffCode(loc.code);
    const dupCode = db.prepare('SELECT id FROM users WHERE staff_code = ?').get(code);
    if (dupCode) throw new AppError(409, `Staff code ${code} already exists`);

    const hash = bcrypt.hashSync(input.password, 10);
    db.prepare(`
      INSERT INTO users (id, name, phone, password_hash, role, location_id, staff_code, is_active)
      VALUES (?, ?, ?, ?, 'GODOWN_STAFF', ?, ?, 1)
    `).run(id, input.name.trim(), input.phone.trim(), hash, loc.id, code);

    recordAudit({
      actorId: input.actorId,
      actorRole: input.actorRole,
      locationId: loc.id,
      action: 'CREATE_GODOWN_STAFF',
      entityType: 'USER',
      entityId: id,
      details: { name: input.name.trim(), phone: input.phone.trim(), staffCode: code },
    });

    return { id, name: input.name.trim(), phone: input.phone.trim(), staffCode: code, godownId: loc.id, godownCode: loc.code };
  })();

  return created;
}

export function updateStaff(input: {
  staffId: string;
  godownId?: string | null;
  name?: string;
  phone?: string;
  password?: string;
  actorId: string;
  actorRole: UserRole;
}) {
  const db = getDb();
  return db.transaction(() => {
    const user = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'GODOWN_STAFF'").get(input.staffId) as any;
    if (!user) throw new AppError(404, 'Godown staff member not found');
    if (input.godownId && user.location_id !== input.godownId) {
      throw new AppError(403, 'Access denied: staff member belongs to another godown');
    }

    if (input.phone && input.phone.trim() !== user.phone) {
      const dup = db.prepare('SELECT id FROM users WHERE phone = ? AND id != ?').get(input.phone.trim(), user.id);
      if (dup) throw new AppError(409, 'Phone number is already in use');
    }

    const nextName = input.name?.trim() || user.name;
    const nextPhone = input.phone?.trim() || user.phone;
    const nextHash = input.password?.trim() ? bcrypt.hashSync(input.password.trim(), 10) : user.password_hash;

    db.prepare(`UPDATE users SET name = ?, phone = ?, password_hash = ?, updated_at = datetime('now') WHERE id = ?`).run(
      nextName,
      nextPhone,
      nextHash,
      user.id
    );

    recordAudit({
      actorId: input.actorId,
      actorRole: input.actorRole,
      locationId: user.location_id,
      action: 'UPDATE_GODOWN_STAFF',
      entityType: 'USER',
      entityId: user.id,
      details: { name: nextName, phone: nextPhone },
    });

    return { ok: true };
  })();
}

export function setStaffStatus(input: {
  staffId: string;
  godownId?: string | null;
  isActive: boolean;
  actorId: string;
  actorRole: UserRole;
}) {
  const db = getDb();
  return db.transaction(() => {
    const user = db.prepare("SELECT * FROM users WHERE id = ? AND role = 'GODOWN_STAFF'").get(input.staffId) as any;
    if (!user) throw new AppError(404, 'Godown staff member not found');
    if (input.godownId && user.location_id !== input.godownId) {
      throw new AppError(403, 'Access denied: staff member belongs to another godown');
    }

    db.prepare(`UPDATE users SET is_active = ?, updated_at = datetime('now') WHERE id = ?`).run(
      input.isActive ? 1 : 0,
      user.id
    );

    recordAudit({
      actorId: input.actorId,
      actorRole: input.actorRole,
      locationId: user.location_id,
      action: input.isActive ? 'ACTIVATE_GODOWN_STAFF' : 'DEACTIVATE_GODOWN_STAFF',
      entityType: 'USER',
      entityId: user.id,
      details: { isActive: input.isActive },
    });

    return { ok: true, isActive: input.isActive };
  })();
}

export function getStaffActivity(staffId: string, scopedGodownId?: string | null) {
  const db = getDb();
  const user = db.prepare("SELECT id, name, phone, staff_code, location_id, is_active, last_active_at FROM users WHERE id = ? AND role = 'GODOWN_STAFF'").get(staffId) as any;
  if (!user) throw new AppError(404, 'Godown staff member not found');
  if (scopedGodownId && user.location_id !== scopedGodownId) {
    throw new AppError(403, 'Access denied: cannot inspect staff from another godown');
  }

  const tasks = db
    .prepare(`
      SELECT
        ta.id, ta.sku, ta.status, ta.arrived_at, ta.unloading_started_at, ta.counted_at,
        ta.staff_good_qty, ta.staff_damaged_qty,
        tl.truck_load_id as truck_code, tl.vehicle_no, tl.is_blind_count,
        tli.product_name, tli.sales_unit
      FROM truck_allocations ta
      JOIN truck_loads tl ON ta.truck_load_id = tl.id
      JOIN truck_load_items tli ON ta.truck_load_item_id = tli.id
      WHERE ta.lead_staff_id = ? OR EXISTS (
        SELECT 1 FROM allocation_assignees aa WHERE aa.allocation_id = ta.id AND aa.user_id = ? AND aa.unassigned_at IS NULL
      )
      ORDER BY COALESCE(ta.counted_at, ta.unloading_started_at, ta.arrived_at, tl.created_at) DESC
      LIMIT 50
    `)
    .all(staffId, staffId) as any[];

  const revisions = db
    .prepare(`
      SELECT cr.*, ta.sku, tl.truck_load_id as truck_code
      FROM count_revisions cr
      JOIN truck_allocations ta ON cr.allocation_id = ta.id
      JOIN truck_loads tl ON ta.truck_load_id = tl.id
      WHERE cr.performed_by = ?
      ORDER BY cr.created_at DESC
      LIMIT 50
    `)
    .all(staffId) as any[];

  return { staff: user, tasks, revisions };
}

export function getHubOperationsDashboard(godownId: string) {
  const db = getDb();
  const today = new Date().toISOString().slice(0, 10);

  const incomingToday = (
    db
      .prepare(`
        SELECT COUNT(*) as cnt
        FROM truck_allocations ta
        JOIN truck_loads tl ON ta.truck_load_id = tl.id
        WHERE ta.godown_id = ?
          AND ta.status IN ('IN_TRANSIT', 'ARRIVED', 'UNLOADING')
          AND tl.expected_arrival_date <= ?
      `)
      .get(godownId, today) as { cnt: number }
  ).cnt;

  const awaitingVerification = (
    db
      .prepare(`
        SELECT COUNT(*) as cnt
        FROM truck_allocations
        WHERE godown_id = ? AND status = 'COUNTED_BY_STAFF'
      `)
      .get(godownId) as { cnt: number }
  ).cnt;

  const openDiscrepancies = (
    db
      .prepare(`
        SELECT COUNT(*) as cnt
        FROM truck_allocations
        WHERE godown_id = ? AND status = 'DISCREPANCY' AND stock_resolution_status = 'PENDING'
      `)
      .get(godownId) as { cnt: number }
  ).cnt;

  const activeStaff = (
    db
      .prepare(`
        SELECT COUNT(*) as cnt
        FROM users
        WHERE location_id = ? AND role = 'GODOWN_STAFF' AND is_active = 1
      `)
      .get(godownId) as { cnt: number }
  ).cnt;

  const verifyQueue = db
    .prepare(`
      SELECT ta.id, ta.sku, ta.status, ta.counted_at, ta.staff_good_qty, ta.staff_damaged_qty,
             ta.weight_variance_pct, tl.truck_load_id as truck_code, tli.product_name, u.name as staff_name
      FROM truck_allocations ta
      JOIN truck_loads tl ON ta.truck_load_id = tl.id
      JOIN truck_load_items tli ON ta.truck_load_item_id = tli.id
      LEFT JOIN users u ON ta.counted_by = u.id
      WHERE ta.godown_id = ? AND ta.status = 'COUNTED_BY_STAFF'
      ORDER BY ta.counted_at ASC
      LIMIT 10
    `)
    .all(godownId) as any[];

  const unassignedArrived = db
    .prepare(`
      SELECT ta.id, ta.sku, ta.arrived_at, tl.truck_load_id as truck_code, tl.vehicle_no, tli.product_name
      FROM truck_allocations ta
      JOIN truck_loads tl ON ta.truck_load_id = tl.id
      JOIN truck_load_items tli ON ta.truck_load_item_id = tli.id
      WHERE ta.godown_id = ? AND ta.status = 'ARRIVED' AND ta.lead_staff_id IS NULL
      ORDER BY ta.arrived_at ASC
      LIMIT 10
    `)
    .all(godownId) as any[];

  const overdueUnloading = db
    .prepare(`
      SELECT ta.id, ta.sku, ta.unloading_started_at, tl.truck_load_id as truck_code, tli.product_name, u.name as staff_name
      FROM truck_allocations ta
      JOIN truck_loads tl ON ta.truck_load_id = tl.id
      JOIN truck_load_items tli ON ta.truck_load_item_id = tli.id
      LEFT JOIN users u ON ta.lead_staff_id = u.id
      WHERE ta.godown_id = ? AND ta.status = 'UNLOADING'
        AND ta.unloading_started_at <= datetime('now', '-2 hours')
      ORDER BY ta.unloading_started_at ASC
      LIMIT 10
    `)
    .all(godownId) as any[];

  const quarantinePending = db
    .prepare(`
      SELECT p.sku, p.name as product_name, gp.sales_unit, i.damaged_quarantine_qty
      FROM inventory i
      JOIN godown_products gp ON i.godown_product_id = gp.id
      JOIN products p ON i.product_id = p.id
      WHERE i.location_id = ? AND COALESCE(i.damaged_quarantine_qty, 0) > 0
      ORDER BY i.damaged_quarantine_qty DESC
      LIMIT 10
    `)
    .all(godownId) as any[];

  const priorityQueue: any[] = [
    ...verifyQueue.map((r) => ({
      kind: 'VERIFY_GRN',
      allocationId: r.id,
      sku: r.sku,
      title: `Verify GRN: ${r.product_name} (${r.sku})`,
      subtitle: `${r.truck_code} · Counted by ${r.staff_name || 'Staff'}${Math.abs(r.weight_variance_pct || 0) > 5 ? ` · ⚠ ${r.weight_variance_pct}% weight variance` : ''}`,
      severity: Math.abs(r.weight_variance_pct || 0) > 5 ? 'high' : 'medium',
    })),
    ...unassignedArrived.map((r) => ({
      kind: 'ASSIGN_STAFF',
      allocationId: r.id,
      sku: r.sku,
      title: `Assign Staff: ${r.product_name} (${r.sku})`,
      subtitle: `${r.truck_code} (${r.vehicle_no}) arrived · No lead staff assigned`,
      severity: 'high',
    })),
    ...overdueUnloading.map((r) => ({
      kind: 'OVERDUE_UNLOADING',
      allocationId: r.id,
      sku: r.sku,
      title: `Overdue Unloading: ${r.product_name} (${r.sku})`,
      subtitle: `${r.truck_code} · Assigned to ${r.staff_name || 'Staff'}`,
      severity: 'medium',
    })),
    ...quarantinePending.map((r) => ({
      kind: 'QUARANTINE_PENDING',
      sku: r.sku,
      title: `Damaged Quarantine: ${r.product_name} (${r.sku})`,
      subtitle: `${r.damaged_quarantine_qty} ${r.sales_unit} awaiting return or write-off`,
      severity: 'low',
    })),
  ];

  return {
    kpis: {
      incomingToday,
      awaitingVerification,
      openDiscrepancies,
      activeStaff,
    },
    priorityQueue,
  };
}

const INDIAN_MOBILE_RE = /^[6-9]\d{9}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function generateTempStaffPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  let out = 'Stf@';
  for (let i = 0; i < 6; i += 1) {
    out += chars[crypto.randomInt(0, chars.length)];
  }
  return out;
}

export function listSuperAdminStaff(filters: {
  locationId?: string;
  status?: 'all' | 'active' | 'inactive';
  q?: string;
}) {
  const db = getDb();

  const hubs = db
    .prepare(`
      SELECT
        l.id, l.code, l.name, l.is_active,
        (
          SELECT u.name FROM users u
          WHERE u.location_id = l.id AND u.role = 'LOCATION_ADMIN' AND u.is_active = 1
          ORDER BY u.created_at ASC LIMIT 1
        ) as hub_admin_name,
        (
          SELECT COUNT(*) FROM users u
          WHERE u.location_id = l.id AND u.role IN ('GODOWN_STAFF', 'STAFF') AND u.is_active = 1
        ) as active_count,
        (
          SELECT COUNT(*) FROM users u
          WHERE u.location_id = l.id AND u.role IN ('GODOWN_STAFF', 'STAFF') AND u.is_active = 0
        ) as inactive_count
      FROM locations l
      WHERE l.is_active = 1
      ORDER BY l.name ASC
    `)
    .all() as any[];

  const conditions: string[] = ["u.role IN ('GODOWN_STAFF', 'STAFF')"];
  const params: any[] = [];

  if (filters.locationId) {
    conditions.push('u.location_id = ?');
    params.push(filters.locationId);
  }
  if (filters.status === 'active') {
    conditions.push('u.is_active = 1');
  } else if (filters.status === 'inactive') {
    conditions.push('u.is_active = 0');
  }
  if (filters.q?.trim()) {
    const q = `%${filters.q.trim()}%`;
    conditions.push(
      "(u.name LIKE ? OR u.phone LIKE ? OR COALESCE(u.staff_code, '') LIKE ? OR COALESCE(u.email, '') LIKE ?)"
    );
    params.push(q, q, q, q);
  }

  const rows = db
    .prepare(`
      SELECT
        u.id, u.staff_code, u.name, u.phone, u.email, u.location_id, u.branch_id,
        u.is_active, COALESCE(u.must_change_password, 0) as must_change_password,
        u.last_login_at, COALESCE(u.session_version, 1) as session_version, u.created_at,
        l.code as location_code, l.name as location_name,
        (
          SELECT COUNT(*) FROM invoices i
          WHERE i.created_by_user_id = u.id OR i.created_by = u.id
        ) as pos_bill_count
      FROM users u
      LEFT JOIN locations l ON u.location_id = l.id
      WHERE ${conditions.join(' AND ')}
      ORDER BY u.is_active DESC, l.name ASC, u.name ASC
    `)
    .all(...params) as any[];

  const staff = rows.map((r) => ({
    id: r.id,
    staffCode: r.staff_code,
    name: r.name,
    phone: r.phone,
    email: r.email || null,
    locationId: r.location_id,
    locationCode: r.location_code,
    locationName: r.location_name,
    isActive: r.is_active === 1,
    mustChangePassword: r.must_change_password === 1,
    lastLoginAt: r.last_login_at || null,
    sessionVersion: r.session_version ?? 1,
    posBillCount: r.pos_bill_count || 0,
    createdAt: r.created_at,
  }));

  // KPI counts scoped by locationId (if selected) regardless of status/search filter
  const kpiRows = db
    .prepare(`
      SELECT u.is_active, COALESCE(u.must_change_password, 0) as must_change_password
      FROM users u
      WHERE u.role IN ('GODOWN_STAFF', 'STAFF')
        ${filters.locationId ? 'AND u.location_id = ?' : ''}
    `)
    .all(...(filters.locationId ? [filters.locationId] : [])) as Array<{
    is_active: number;
    must_change_password: number;
  }>;

  const kpis = {
    totalStaff: kpiRows.length,
    activeLogins: kpiRows.filter((r) => r.is_active === 1).length,
    resetPending: kpiRows.filter((r) => r.is_active === 1 && r.must_change_password === 1).length,
    inactive: kpiRows.filter((r) => r.is_active === 0).length,
  };

  return {
    staff,
    hubs: hubs
      .filter((h) => !filters.locationId || h.id === filters.locationId)
      .map((h) => ({
        id: h.id,
        code: h.code,
        name: h.name,
        hubAdminName: h.hub_admin_name || null,
        activeCount: h.active_count || 0,
        inactiveCount: h.inactive_count || 0,
      })),
    kpis,
  };
}

export function createSuperAdminStaff(input: {
  name: string;
  phone: string;
  email?: string;
  locationId: string;
  passwordMode: 'generate' | 'manual';
  password?: string;
  mustChangePassword?: boolean;
  actorId: string;
  actorRole: UserRole;
}) {
  const cleanPhone = input.phone.replace(/\D/g, '').slice(-10);
  if (!INDIAN_MOBILE_RE.test(cleanPhone)) {
    throw new AppError(400, 'Phone must be a valid 10-digit Indian mobile number starting with 6–9');
  }

  const cleanEmail = input.email?.trim() || null;
  if (cleanEmail && !EMAIL_RE.test(cleanEmail)) {
    throw new AppError(400, 'Enter a valid email address');
  }

  const rawPassword =
    input.passwordMode === 'manual' ? (input.password || '').trim() : generateTempStaffPassword();
  if (rawPassword.length < 8) {
    throw new AppError(400, 'Password must be at least 8 characters');
  }

  const mustChange = input.mustChangePassword ?? true;
  const db = getDb();
  const id = uuidv4();

  const created = db.transaction(() => {
    const loc = db.prepare('SELECT id, code, name, branch_id FROM locations WHERE id = ?').get(input.locationId) as
      | { id: string; code: string; name: string; branch_id: string | null }
      | undefined;
    if (!loc) throw new AppError(404, 'Hub / Godown not found');

    const dupPhone = db.prepare('SELECT id FROM users WHERE phone = ?').get(cleanPhone);
    if (dupPhone) throw new AppError(409, 'Phone number is already registered');

    const staffCode = nextStaffCode(loc.code);
    const hash = bcrypt.hashSync(rawPassword, 10);

    db.prepare(`
      INSERT INTO users (
        id, name, phone, email, password_hash, role, location_id, branch_id,
        staff_code, must_change_password, session_version,
        can_bill_pos, can_collect_due, can_receive_trucks, is_active
      ) VALUES (?, ?, ?, ?, ?, 'GODOWN_STAFF', ?, ?, ?, ?, 1, 1, 1, 1, 1)
    `).run(id, input.name.trim(), cleanPhone, cleanEmail, hash, loc.id, loc.branch_id, staffCode, mustChange ? 1 : 0);

    recordAudit({
      actorId: input.actorId,
      actorRole: input.actorRole,
      locationId: loc.id,
      action: 'STAFF_CREATED',
      entityType: 'USER',
      entityId: id,
      details: {
        old: null,
        new: {
          staffCode,
          name: input.name.trim(),
          phone: cleanPhone,
          email: cleanEmail,
          locationCode: loc.code,
          locationName: loc.name,
          mustChangePassword: mustChange,
        },
      },
    });

    return {
      staff: {
        id,
        staffCode,
        name: input.name.trim(),
        phone: cleanPhone,
        email: cleanEmail,
        locationId: loc.id,
        locationCode: loc.code,
        locationName: loc.name,
        isActive: true,
        mustChangePassword: mustChange,
        lastLoginAt: null,
        posBillCount: 0,
      },
      temporaryPassword: rawPassword,
    };
  })();

  return created;
}

export function updateSuperAdminStaff(input: {
  staffId: string;
  name?: string;
  phone?: string;
  email?: string | null;
  locationId?: string;
  auditReason?: string;
  actorId: string;
  actorRole: UserRole;
}) {
  const db = getDb();
  return db.transaction(() => {
    const user = db
      .prepare(`
        SELECT u.*, l.code as location_code, l.name as location_name
        FROM users u
        LEFT JOIN locations l ON u.location_id = l.id
        WHERE u.id = ? AND u.role IN ('GODOWN_STAFF', 'STAFF')
      `)
      .get(input.staffId) as any;
    if (!user) throw new AppError(404, 'Staff member not found');

    const nextName = input.name?.trim() || user.name;
    let nextPhone = user.phone;
    if (input.phone !== undefined) {
      const cleanPhone = input.phone.replace(/\D/g, '').slice(-10);
      if (!INDIAN_MOBILE_RE.test(cleanPhone)) {
        throw new AppError(400, 'Phone must be a valid 10-digit Indian mobile number starting with 6–9');
      }
      if (cleanPhone !== user.phone) {
        const dup = db.prepare('SELECT id FROM users WHERE phone = ? AND id != ?').get(cleanPhone, user.id);
        if (dup) throw new AppError(409, 'Phone number is already registered to another user');
      }
      nextPhone = cleanPhone;
    }

    let nextEmail = user.email ?? null;
    if (input.email !== undefined) {
      const cleanEmail = input.email?.trim() || null;
      if (cleanEmail && !EMAIL_RE.test(cleanEmail)) {
        throw new AppError(400, 'Enter a valid email address');
      }
      nextEmail = cleanEmail;
    }

    let nextLocationId = user.location_id;
    let nextBranchId = user.branch_id;
    let nextLocationCode = user.location_code;
    let nextLocationName = user.location_name;
    const isReassigningHub = Boolean(input.locationId && input.locationId !== user.location_id);

    if (isReassigningHub) {
      if (!input.auditReason || input.auditReason.trim().length < 5) {
        throw new AppError(400, 'Audit reason (at least 5 characters) is required when reassigning hub');
      }
      const newLoc = db
        .prepare('SELECT id, code, name, branch_id FROM locations WHERE id = ?')
        .get(input.locationId!) as { id: string; code: string; name: string; branch_id: string | null } | undefined;
      if (!newLoc) throw new AppError(404, 'Target hub not found');
      nextLocationId = newLoc.id;
      nextBranchId = newLoc.branch_id;
      nextLocationCode = newLoc.code;
      nextLocationName = newLoc.name;
    }

    const nextSessionVersion = isReassigningHub ? (user.session_version ?? 1) + 1 : user.session_version ?? 1;

    db.prepare(`
      UPDATE users
      SET name = ?, phone = ?, email = ?, location_id = ?, branch_id = ?,
          session_version = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(nextName, nextPhone, nextEmail, nextLocationId, nextBranchId, nextSessionVersion, user.id);

    if (isReassigningHub) {
      db.prepare('UPDATE sessions SET is_revoked = 1 WHERE user_id = ?').run(user.id);
    }

    recordAudit({
      actorId: input.actorId,
      actorRole: input.actorRole,
      locationId: nextLocationId,
      action: isReassigningHub ? 'STAFF_HUB_REASSIGNED' : 'STAFF_UPDATED',
      entityType: 'USER',
      entityId: user.id,
      details: {
        staffCode: user.staff_code,
        reason: input.auditReason?.trim() || null,
        old: {
          name: user.name,
          phone: user.phone,
          email: user.email || null,
          locationCode: user.location_code,
          locationName: user.location_name,
        },
        new: {
          name: nextName,
          phone: nextPhone,
          email: nextEmail,
          locationCode: nextLocationCode,
          locationName: nextLocationName,
        },
      },
    });

    return { ok: true, sessionRevoked: isReassigningHub };
  })();
}

export function resetSuperAdminStaffPassword(input: {
  staffId: string;
  actorId: string;
  actorRole: UserRole;
}) {
  const db = getDb();
  return db.transaction(() => {
    const user = db
      .prepare("SELECT * FROM users WHERE id = ? AND role IN ('GODOWN_STAFF', 'STAFF')")
      .get(input.staffId) as any;
    if (!user) throw new AppError(404, 'Staff member not found');

    const temporaryPassword = generateTempStaffPassword();
    const nextHash = bcrypt.hashSync(temporaryPassword, 10);
    const nextSv = (user.session_version ?? 1) + 1;

    db.prepare(`
      UPDATE users
      SET password_hash = ?, must_change_password = 1, session_version = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(nextHash, nextSv, user.id);

    db.prepare('UPDATE sessions SET is_revoked = 1 WHERE user_id = ?').run(user.id);

    recordAudit({
      actorId: input.actorId,
      actorRole: input.actorRole,
      locationId: user.location_id,
      action: 'STAFF_PASSWORD_RESET',
      entityType: 'USER',
      entityId: user.id,
      details: {
        staffCode: user.staff_code,
        old: { mustChangePassword: user.must_change_password === 1, sessionVersion: user.session_version ?? 1 },
        new: { mustChangePassword: true, sessionVersion: nextSv },
      },
    });

    return {
      staffCode: user.staff_code,
      name: user.name,
      phone: user.phone,
      temporaryPassword,
    };
  })();
}

export function setSuperAdminStaffStatus(input: {
  staffId: string;
  isActive: boolean;
  auditReason?: string;
  actorId: string;
  actorRole: UserRole;
}) {
  const db = getDb();
  return db.transaction(() => {
    const user = db
      .prepare("SELECT * FROM users WHERE id = ? AND role IN ('GODOWN_STAFF', 'STAFF')")
      .get(input.staffId) as any;
    if (!user) throw new AppError(404, 'Staff member not found');

    const nextActive = input.isActive ? 1 : 0;
    const nextSv = !input.isActive ? (user.session_version ?? 1) + 1 : user.session_version ?? 1;

    db.prepare(`
      UPDATE users SET is_active = ?, session_version = ?, updated_at = datetime('now') WHERE id = ?
    `).run(nextActive, nextSv, user.id);

    if (!input.isActive) {
      db.prepare('UPDATE sessions SET is_revoked = 1 WHERE user_id = ?').run(user.id);
    }

    recordAudit({
      actorId: input.actorId,
      actorRole: input.actorRole,
      locationId: user.location_id,
      action: input.isActive ? 'STAFF_REACTIVATED' : 'STAFF_DEACTIVATED',
      entityType: 'USER',
      entityId: user.id,
      details: {
        staffCode: user.staff_code,
        reason: input.auditReason?.trim() || null,
        old: { isActive: user.is_active === 1 },
        new: { isActive: input.isActive },
      },
    });

    return { ok: true, isActive: input.isActive };
  })();
}
