import type { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { env } from '../config/env';
import { getDb } from '../database/db';
import type { UserRole } from '../../../shared/types';

export interface AuthenticatedUser {
  id: string;
  name: string;
  phone: string;
  role: UserRole;
  locationId: string | null;
  locationCode?: string | null;
  locationName?: string | null;
  branchId: string | null;
  staffCode?: string | null;
  sessionVersion?: number;
  mustChangePassword?: boolean;
  canBillPos: boolean;
  canCollectDue: boolean;
  canReceiveTrucks: boolean;
  jti: string;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthenticatedUser;
    }
  }
}

interface JwtPayload {
  sub: string;
  role: UserRole;
  jti: string;
  sv?: number;
}

export function authenticate(req: Request, res: Response, next: NextFunction): void {
  const authHeader = req.headers.authorization;
  const queryToken = typeof req.query.token === 'string' ? req.query.token : undefined;
  const token = authHeader?.startsWith('Bearer ') ? authHeader.slice(7).trim() : queryToken;

  if (!token) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  try {
    const decoded = jwt.verify(token, env.jwtSecret) as JwtPayload;
    const db = getDb();

    const session = db
      .prepare('SELECT id, is_revoked, expires_at FROM sessions WHERE token_jti = ? AND user_id = ?')
      .get(decoded.jti, decoded.sub) as { id: string; is_revoked: number; expires_at: string } | undefined;

    if (!session || session.is_revoked === 1 || new Date(session.expires_at).getTime() < Date.now()) {
      res.status(401).json({ error: 'Session expired or revoked' });
      return;
    }

    const user = db
      .prepare(
        `SELECT u.id, u.name, u.phone, u.role, u.location_id, u.branch_id, u.is_active,
                u.staff_code, COALESCE(u.session_version, 1) as session_version,
                COALESCE(u.must_change_password, 0) as must_change_password,
                l.code as location_code, l.name as location_name,
                COALESCE(u.can_bill_pos, 1) as can_bill_pos,
                COALESCE(u.can_collect_due, 1) as can_collect_due,
                COALESCE(u.can_receive_trucks, 0) as can_receive_trucks
         FROM users u
         LEFT JOIN locations l ON u.location_id = l.id
         WHERE u.id = ?`
      )
      .get(decoded.sub) as
      | {
          id: string;
          name: string;
          phone: string;
          role: UserRole;
          location_id: string | null;
          branch_id: string | null;
          is_active: number;
          staff_code: string | null;
          session_version: number;
          must_change_password: number;
          location_code: string | null;
          location_name: string | null;
          can_bill_pos: number;
          can_collect_due: number;
          can_receive_trucks: number;
        }
      | undefined;

    if (!user || user.is_active !== 1) {
      res.status(401).json({ error: 'Account inactive or not found' });
      return;
    }

    if (typeof decoded.sv === 'number' && decoded.sv !== user.session_version) {
      res.status(401).json({ error: 'Session expired or revoked' });
      return;
    }

    req.user = {
      id: user.id,
      name: user.name,
      phone: user.phone,
      role: user.role,
      locationId: user.location_id,
      locationCode: user.location_code,
      locationName: user.location_name,
      branchId: user.branch_id,
      staffCode: user.staff_code,
      sessionVersion: user.session_version,
      mustChangePassword: user.must_change_password === 1,
      canBillPos: user.can_bill_pos === 1,
      canCollectDue: user.can_collect_due === 1,
      canReceiveTrucks: user.can_receive_trucks === 1,
      jti: decoded.jti,
    };
    next();
  } catch {
    res.status(401).json({ error: 'Invalid authentication token' });
  }
}

export function requireRole(...allowedRoles: UserRole[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.user) {
      res.status(401).json({ error: 'Authentication required' });
      return;
    }
    if (!allowedRoles.includes(req.user.role)) {
      res.status(403).json({ error: 'Insufficient permissions' });
      return;
    }
    next();
  };
}

/**
 * Enforces strict backend location isolation for LOCATION_ADMIN.
 * If a LOCATION_ADMIN supplies any locationId (query, params, or body) that does not match
 * their assigned locationId, throws a 403 error.
 */
export function enforceLocationScope(
  req: Request,
  res: Response,
  requestedLocationId?: string | null
): string | null {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return null;
  }

  if (req.user.role === 'LOCATION_ADMIN' || req.user.role === 'GODOWN_STAFF' || req.user.role === 'STAFF') {
    if (!req.user.locationId) {
      res.status(403).json({ error: 'User is not assigned to any godown' });
      return null;
    }
    if (requestedLocationId && requestedLocationId !== req.user.locationId) {
      res.status(403).json({ error: 'Access denied: cannot access another godown' });
      return null;
    }
    return req.user.locationId;
  }

  return requestedLocationId ?? null;
}

/**
 * Enforces strict branch isolation for STAFF users.
 */
export function enforceBranchScope(
  req: Request,
  res: Response,
  requestedBranchId?: string | null
): string | null {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return null;
  }

  if (req.user.role === 'STAFF') {
    if (!req.user.branchId) {
      res.status(403).json({ error: 'Staff user is not assigned to any branch' });
      return null;
    }
    if (requestedBranchId && requestedBranchId !== req.user.branchId) {
      res.status(403).json({ error: 'Access denied: cannot access another branch' });
      return null;
    }
    return req.user.branchId;
  }

  return requestedBranchId ?? null;
}

/**
 * Blocks STAFF from modifying or deleting finalized (is_locked = 1) invoices.
 */
export function enforceInvoiceImmutability(req: Request, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required' });
    return;
  }

  const isMutatingMethod = req.method === 'PUT' || req.method === 'PATCH' || req.method === 'DELETE';
  if (isMutatingMethod && req.user.role === 'STAFF') {
    const invoiceId = req.params.id;
    if (invoiceId) {
      const db = getDb();
      const inv = db.prepare('SELECT is_locked FROM invoices WHERE id = ?').get(invoiceId) as
        | { is_locked: number }
        | undefined;
      if (inv && inv.is_locked === 1) {
        res.status(403).json({ error: 'Forbidden: finalized invoices are locked and cannot be modified by staff' });
        return;
      }
    }
  }

  next();
}
