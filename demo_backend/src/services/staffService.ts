import bcrypt from 'bcryptjs';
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
  return `STF-${godownCode.toUpperCase()}-${String(row.current_val + 1).padStart(3, '0')}`;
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
