import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../database/db';
import { AppError } from './authService';
import { recordAudit } from './auditService';
import { createNotification } from './notificationService';
import { sseHub } from './sseHub';
import type { ComplaintDto, ComplaintMessageDto, UserRole } from '../../../shared/types';

function hydrateComplaintMessages(complaintIds: string[]): Map<string, ComplaintMessageDto[]> {
  const map = new Map<string, ComplaintMessageDto[]>();
  if (complaintIds.length === 0) return map;
  const db = getDb();
  const placeholders = complaintIds.map(() => '?').join(',');
  const rows = db
    .prepare(
      `SELECT * FROM complaint_messages WHERE complaint_id IN (${placeholders}) ORDER BY created_at ASC, rowid ASC`
    )
    .all(...complaintIds) as any[];
  for (const r of rows) {
    const arr = map.get(r.complaint_id) || [];
    arr.push({
      id: r.id,
      complaintId: r.complaint_id,
      senderUserId: r.sender_user_id,
      senderRole: r.sender_role as UserRole,
      senderName: r.sender_name,
      message: r.message,
      statusChangeTo: r.status_change_to,
      createdAt: r.created_at,
    });
    map.set(r.complaint_id, arr);
  }
  return map;
}

export function createComplaint(input: {
  customerId: string;
  bookingId: string;
  category: 'SHORTAGE' | 'DAMAGED_GOODS' | 'INCORRECT_ITEMS' | 'OTHER';
  description: string;
  affectedQuantity?: string | null;
  attachmentNote?: string | null;
}): ComplaintDto {
  const db = getDb();
  const booking = db.prepare('SELECT * FROM bookings WHERE id = ?').get(input.bookingId) as any;
  if (!booking) throw new AppError(404, 'Booking not found');
  if (booking.customer_id !== input.customerId) throw new AppError(403, 'Access denied');

  const id = uuidv4();
  const ymd = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const seqKey = `CMP-${ymd}`;
  db.transaction(() => {
    db.prepare(`INSERT INTO document_sequences (seq_key, current_val) VALUES (?, 0) ON CONFLICT(seq_key) DO NOTHING`).run(seqKey);
    db.prepare(`UPDATE document_sequences SET current_val = current_val + 1, updated_at = datetime('now') WHERE seq_key = ?`).run(seqKey);
    const seqRow = db.prepare('SELECT current_val FROM document_sequences WHERE seq_key = ?').get(seqKey) as { current_val: number };
    const ticketNo = `CMP-${ymd}-${String(seqRow.current_val).padStart(4, '0')}`;

    db.prepare(`
      INSERT INTO complaints (
        id, ticket_no, booking_id, customer_id, location_id, category, description, affected_quantity, attachment_note, status
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'OPEN')
    `).run(
      id,
      ticketNo,
      input.bookingId,
      input.customerId,
      booking.location_id,
      input.category,
      input.description,
      input.affectedQuantity ?? null,
      input.attachmentNote ?? null
    );

    const actor = db.prepare('SELECT name FROM users WHERE id = ?').get(input.customerId) as { name?: string } | undefined;
    const senderName = actor?.name || 'Customer';

    db.prepare(`
      INSERT INTO complaint_messages (
        id, complaint_id, sender_user_id, sender_role, sender_name, message, status_change_to
      ) VALUES (?, ?, ?, 'CUSTOMER', ?, ?, 'OPEN')
    `).run(uuidv4(), id, input.customerId, senderName, input.description);

    createNotification({
      locationId: booking.location_id,
      targetRole: 'LOCATION_ADMIN',
      title: 'New Customer Complaint',
      message: `${input.category} reported on ${booking.booking_number}`,
    });

    recordAudit({
      actorId: input.customerId,
      actorRole: 'CUSTOMER',
      locationId: booking.location_id,
      action: 'COMPLAINT_CREATED',
      entityType: 'COMPLAINT',
      entityId: id,
      details: { bookingNumber: booking.booking_number, category: input.category },
    });
  })();

  const created = listComplaints({ customerId: input.customerId }).find((c) => c.id === id)!;
  sseHub.broadcast({ type: 'COMPLAINT_UPDATED', locationId: booking.location_id, bookingId: booking.id, timestamp: new Date().toISOString() }, input.customerId);
  return created;
}

export function listComplaints(filters: {
  locationId?: string | null;
  customerId?: string | null;
  status?: string | null;
  search?: string | null;
  escalatedOnly?: boolean;
}): ComplaintDto[] {
  const db = getDb();
  const conditions: string[] = ['1=1'];
  const params: any[] = [];

  if (filters.locationId) {
    conditions.push('cp.location_id = ?');
    params.push(filters.locationId);
  }
  if (filters.customerId) {
    conditions.push('cp.customer_id = ?');
    params.push(filters.customerId);
  }
  if (filters.status) {
    conditions.push('cp.status = ?');
    params.push(filters.status);
  }
  if (filters.escalatedOnly) {
    conditions.push(`cp.status = 'ESCALATED'`);
  }
  if (filters.search && filters.search.trim()) {
    const q = `%${filters.search.trim()}%`;
    conditions.push('(b.booking_number LIKE ? OR cp.description LIKE ? OR u.name LIKE ? OR u.phone LIKE ?)');
    params.push(q, q, q, q);
  }

  const rows = db
    .prepare(`
      SELECT cp.*, b.booking_number, u.name as customer_name, u.phone as customer_phone, l.name as location_name
      FROM complaints cp
      JOIN bookings b ON cp.booking_id = b.id
      JOIN users u ON cp.customer_id = u.id
      JOIN locations l ON cp.location_id = l.id
      WHERE ${conditions.join(' AND ')}
      ORDER BY cp.updated_at DESC, cp.created_at DESC
    `)
    .all(...params) as any[];

  const msgMap = hydrateComplaintMessages(rows.map((r) => r.id));

  return rows.map((r) => {
    const msgs = msgMap.get(r.id) || [];
    const lastAdmin = [...msgs].reverse().find((m) => m.senderRole !== 'CUSTOMER');
    const rawLatest = lastAdmin?.message || r.resolution_notes || null;
    const isResolvedMismatch =
      r.status === 'RESOLVED' && rawLatest && /under review/i.test(rawLatest);
    const normalizedLatest = (isResolvedMismatch ? r.resolution_notes || 'Marked Resolved' : rawLatest)
      ?.replace(/\b(Godown Admin|godown admin|hub admin)\b/g, 'Hub Admin') ?? null;
    return {
      id: r.id,
      ticketNo: r.ticket_no || `CMP-${String(r.id).slice(0, 8).toUpperCase()}`,
      bookingId: r.booking_id,
      bookingNumber: r.booking_number,
      customerId: r.customer_id,
      customerName: r.customer_name,
      customerPhone: r.customer_phone,
      locationId: r.location_id,
      locationName: r.location_name,
      category: r.category,
      description: r.description,
      affectedQuantity: r.affected_quantity,
      attachmentNote: r.attachment_note,
      status: r.status,
      resolutionNotes: r.resolution_notes,
      latestAdminResponse: normalizedLatest,
      messages: msgs,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    };
  });
}

export function getComplaintThread(
  complaintId: string,
  actor: { id: string; role: UserRole; locationId: string | null }
): ComplaintDto {
  const db = getDb();
  const row = db.prepare('SELECT id, customer_id, location_id FROM complaints WHERE id = ?').get(complaintId) as any;
  if (!row) throw new AppError(404, 'Complaint not found');
  if (actor.role === 'CUSTOMER' && row.customer_id !== actor.id) {
    throw new AppError(403, 'Access denied');
  }
  if (actor.role === 'LOCATION_ADMIN' && row.location_id !== actor.locationId) {
    throw new AppError(403, 'Access denied: complaint belongs to another godown');
  }
  const found = listComplaints({}).find((c) => c.id === complaintId);
  if (!found) throw new AppError(404, 'Complaint not found');
  return found;
}

export function addComplaintMessage(input: {
  complaintId: string;
  senderId: string;
  senderRole: UserRole;
  senderLocationId: string | null;
  message: string;
}): ComplaintDto {
  const db = getDb();
  const existing = db
    .prepare(`
      SELECT cp.*, b.booking_number
      FROM complaints cp
      JOIN bookings b ON cp.booking_id = b.id
      WHERE cp.id = ?
    `)
    .get(input.complaintId) as any;
  if (!existing) throw new AppError(404, 'Complaint not found');

  if (input.senderRole === 'CUSTOMER') {
    if (existing.customer_id !== input.senderId) throw new AppError(403, 'Access denied');
    if (existing.status === 'RESOLVED') {
      throw new AppError(400, 'This complaint is already resolved');
    }
  } else if (input.senderRole === 'LOCATION_ADMIN' && existing.location_id !== input.senderLocationId) {
    throw new AppError(403, 'Access denied: complaint belongs to another godown');
  }

  const userRow = db.prepare('SELECT name FROM users WHERE id = ?').get(input.senderId) as { name?: string } | undefined;
  const senderName = userRow?.name || input.senderRole;

  let nextStatus = existing.status;
  if (input.senderRole !== 'CUSTOMER' && existing.status === 'OPEN') {
    nextStatus = 'IN_REVIEW';
  }

  db.transaction(() => {
    db.prepare(`
      INSERT INTO complaint_messages (
        id, complaint_id, sender_user_id, sender_role, sender_name, message, status_change_to
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      uuidv4(),
      input.complaintId,
      input.senderId,
      input.senderRole,
      senderName,
      input.message.trim(),
      nextStatus !== existing.status ? nextStatus : null
    );

    db.prepare(`
      UPDATE complaints SET status = ?, updated_at = datetime('now') WHERE id = ?
    `).run(nextStatus, input.complaintId);

    if (input.senderRole === 'CUSTOMER') {
      createNotification({
        locationId: existing.location_id,
        targetRole: 'LOCATION_ADMIN',
        title: 'Customer Reply on Complaint',
        message: `New reply on ${existing.booking_number}: ${input.message.trim().slice(0, 80)}`,
      });
    } else {
      createNotification({
        userId: existing.customer_id,
        locationId: existing.location_id,
        title: 'Support Reply on Complaint',
        message: `Reply on ${existing.booking_number}: ${input.message.trim().slice(0, 80)}`,
      });
    }

    recordAudit({
      actorId: input.senderId,
      actorRole: input.senderRole,
      locationId: existing.location_id,
      action: 'COMPLAINT_MESSAGE_SENT',
      entityType: 'COMPLAINT',
      entityId: input.complaintId,
      details: { bookingNumber: existing.booking_number, senderRole: input.senderRole },
    });
  })();

  const updated = listComplaints({}).find((c) => c.id === input.complaintId)!;
  sseHub.broadcast(
    {
      type: 'COMPLAINT_UPDATED',
      locationId: existing.location_id,
      bookingId: existing.booking_id,
      timestamp: new Date().toISOString(),
    },
    existing.customer_id
  );
  return updated;
}

export function updateComplaintStatus(input: {
  complaintId: string;
  status: 'OPEN' | 'IN_REVIEW' | 'RESOLVED' | 'ESCALATED';
  resolutionNotes: string;
  actorId: string;
  actorRole: UserRole;
  actorLocationId: string | null;
}): ComplaintDto {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM complaints WHERE id = ?').get(input.complaintId) as any;
  if (!existing) throw new AppError(404, 'Complaint not found');
  if (input.actorRole === 'LOCATION_ADMIN' && existing.location_id !== input.actorLocationId) {
    throw new AppError(403, 'Access denied: complaint belongs to another godown');
  }
  if (existing.status === 'RESOLVED' && input.status === 'RESOLVED') {
    throw new AppError(400, 'Complaint is already resolved');
  }

  db.transaction(() => {
    db.prepare(`
      UPDATE complaints SET status = ?, resolution_notes = ?, resolved_by = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(input.status, input.resolutionNotes, input.actorId, input.complaintId);

    const actorRow = db.prepare('SELECT name FROM users WHERE id = ?').get(input.actorId) as { name?: string } | undefined;
    db.prepare(`
      INSERT INTO complaint_messages (
        id, complaint_id, sender_user_id, sender_role, sender_name, message, status_change_to
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
    `).run(
      uuidv4(),
      input.complaintId,
      input.actorId,
      input.actorRole,
      actorRow?.name || input.actorRole,
      input.resolutionNotes,
      input.status
    );

    const statusLabelMap: Record<string, string> = {
      OPEN: 'Open',
      IN_REVIEW: 'In Review',
      RESOLVED: 'Resolved',
      ESCALATED: 'Escalated',
    };
    const statusLabel = statusLabelMap[input.status] || input.status;

    createNotification({
      userId: existing.customer_id,
      locationId: existing.location_id,
      title: 'Complaint Updated',
      message: `Your complaint status is now ${statusLabel}: ${input.resolutionNotes}`,
    });

    recordAudit({
      actorId: input.actorId,
      actorRole: input.actorRole,
      locationId: existing.location_id,
      action: 'COMPLAINT_UPDATED',
      entityType: 'COMPLAINT',
      entityId: input.complaintId,
      details: { status: input.status, resolutionNotes: input.resolutionNotes },
    });
  })();

  const updated = listComplaints({}).find((c) => c.id === input.complaintId)!;
  sseHub.broadcast({ type: 'COMPLAINT_UPDATED', locationId: existing.location_id, bookingId: existing.booking_id, timestamp: new Date().toISOString() }, existing.customer_id);
  return updated;
}
