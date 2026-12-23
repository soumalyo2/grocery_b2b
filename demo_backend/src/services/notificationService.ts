import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../database/db';
import type { NotificationDto } from '../../../shared/types';

export function createNotification(input: {
  userId?: string | null;
  locationId?: string | null;
  targetRole?: string | null;
  title: string;
  message: string;
}): void {
  const db = getDb();
  db.prepare(`
    INSERT INTO notifications (id, user_id, location_id, target_role, title, message, is_read)
    VALUES (?, ?, ?, ?, ?, ?, 0)
  `).run(uuidv4(), input.userId ?? null, input.locationId ?? null, input.targetRole ?? null, input.title, input.message);
}

export function listNotifications(filters: {
  userId?: string;
  locationId?: string | null;
  role: string;
}): NotificationDto[] {
  const db = getDb();
  let rows: any[] = [];

  if (filters.role === 'CUSTOMER' && filters.userId) {
    rows = db
      .prepare('SELECT * FROM notifications WHERE user_id = ? ORDER BY created_at DESC LIMIT 50')
      .all(filters.userId);
  } else if (filters.role === 'LOCATION_ADMIN' && filters.locationId) {
    rows = db
      .prepare(
        `SELECT * FROM notifications WHERE location_id = ? AND (target_role = 'LOCATION_ADMIN' OR target_role IS NULL) ORDER BY created_at DESC LIMIT 50`
      )
      .all(filters.locationId);
  } else {
    rows = db
      .prepare('SELECT * FROM notifications ORDER BY created_at DESC LIMIT 80')
      .all();
  }

  return rows.map((r) => ({
    id: r.id,
    userId: r.user_id,
    locationId: r.location_id,
    targetRole: r.target_role,
    title: r.title,
    message: r.message,
    isRead: r.is_read === 1,
    createdAt: r.created_at,
  }));
}

export function markNotificationRead(notificationId: string): void {
  const db = getDb();
  db.prepare('UPDATE notifications SET is_read = 1 WHERE id = ?').run(notificationId);
}

export function markAllNotificationsRead(userId: string): void {
  const db = getDb();
  db.prepare('UPDATE notifications SET is_read = 1 WHERE user_id = ? AND is_read = 0').run(userId);
}
