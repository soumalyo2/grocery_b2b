import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../database/db';
import type { UserRole } from '../../../shared/types';

export interface AuditInput {
  actorId: string;
  actorRole: UserRole;
  locationId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  details?: Record<string, unknown> | string | null;
}

export function recordAudit(input: AuditInput): void {
  const db = getDb();
  const detailsStr =
    input.details == null
      ? null
      : typeof input.details === 'string'
        ? input.details
        : JSON.stringify(input.details);

  db.prepare(`
    INSERT INTO audit_logs (id, actor_id, actor_role, location_id, action, entity_type, entity_id, details)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    uuidv4(),
    input.actorId,
    input.actorRole,
    input.locationId ?? null,
    input.action,
    input.entityType,
    input.entityId ?? null,
    detailsStr
  );
}
