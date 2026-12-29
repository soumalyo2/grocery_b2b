import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../database/db';
import { env } from '../config/env';
import { recordAudit } from './auditService';
import { isValidPhone, normalizePhone } from '../../../shared/validation';
import type { UserDto, UserRole } from '../../../shared/types';

export class AppError extends Error {
  constructor(
    public statusCode: number,
    message: string,
    public code?: string,
    public details?: Record<string, unknown>
  ) {
    super(message);
    this.name = 'AppError';
  }
}

function hashOtp(otp: string): string {
  return crypto.createHash('sha256').update(`${otp}:${env.jwtSecret}`).digest('hex');
}

function mapUserRow(row: any): UserDto {
  return {
    id: row.id,
    name: row.name,
    phone: row.phone,
    role: row.role as UserRole,
    locationId: row.location_id ?? null,
    locationCode: row.location_code ?? null,
    locationName: row.location_name ?? null,
    branchId: row.branch_id ?? null,
    branchName: row.branch_name ?? null,
    customerType: row.customer_type ?? 'DAILY',
    creditLimitPaise: row.credit_limit_paise ?? 0,
    currentDuePaise: row.current_due_paise ?? 0,
    shopName: row.shop_name ?? null,
    ownerName: row.owner_name ?? null,
    gstin: row.gstin ?? null,
    email: row.email ?? null,
    staffCode: row.staff_code ?? null,
    sessionVersion: row.session_version ?? 1,
    mustChangePassword: row.must_change_password === 1,
    lastLoginAt: row.last_login_at ?? null,
    canBillPos: row.can_bill_pos !== 0,
    canCollectDue: row.can_collect_due !== 0,
    canReceiveTrucks: row.can_receive_trucks === 1 || row.role === 'GODOWN_STAFF',
    isActive: row.is_active === 1,
    createdAt: row.created_at,
  };
}

function issueSessionToken(userId: string, role: UserRole, sessionVersion = 1): { token: string; jti: string } {
  const db = getDb();
  const jti = uuidv4();
  const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000).toISOString();

  db.prepare(`
    INSERT INTO sessions (id, user_id, token_jti, is_revoked, expires_at)
    VALUES (?, ?, ?, 0, ?)
  `).run(uuidv4(), userId, jti, expiresAt);

  const token = jwt.sign({ sub: userId, role, jti, sv: sessionVersion }, env.jwtSecret, { expiresIn: '7d' });
  return { token, jti };
}

export function sendCustomerOtp(phoneInput: string) {
  const db = getDb();
  const phone = normalizePhone(phoneInput);
  if (!isValidPhone(phone)) {
    throw new AppError(400, 'Please enter a valid 10-digit Indian mobile number');
  }

  // Cooldown check (2 seconds in test/demo, or 15s unless skipped, let's check recent)
  const recent = db
    .prepare(
      `SELECT id, last_sent_at FROM otp_challenges WHERE phone = ? AND is_used = 0 ORDER BY created_at DESC LIMIT 1`
    )
    .get(phone) as { id: string; last_sent_at: string } | undefined;

  if (recent && process.env.NODE_ENV !== 'test') {
    const elapsedMs = Date.now() - new Date(recent.last_sent_at + 'Z').getTime();
    if (elapsedMs >= 0 && elapsedMs < 10000) {
      throw new AppError(429, 'Please wait 10 seconds before requesting another OTP');
    }
  }

  // Rate limit: max 10 OTPs per phone per hour
  const hourCount = db
    .prepare(
      `SELECT COUNT(*) as cnt FROM otp_challenges WHERE phone = ? AND datetime(created_at) >= datetime('now', '-1 hour')`
    )
    .get(phone) as { cnt: number };
  if (hourCount.cnt >= 15) {
    throw new AppError(429, 'OTP rate limit exceeded. Try again later.');
  }

  // Demo-only deterministic/clear OTP mechanism (no SMS gateway claimed)
  const demoOtp = '123456';
  const otpHash = hashOtp(demoOtp);
  const expiresAt = new Date(Date.now() + 5 * 60 * 1000).toISOString();

  db.prepare(`UPDATE otp_challenges SET is_used = 1 WHERE phone = ? AND is_used = 0`).run(phone);
  db.prepare(`
    INSERT INTO otp_challenges (id, phone, otp_hash, attempts, max_attempts, is_used, expires_at)
    VALUES (?, ?, ?, 0, 5, 0, ?)
  `).run(uuidv4(), phone, otpHash, expiresAt);

  const existingUser = db
    .prepare(`SELECT id FROM users WHERE phone = ? AND role = 'CUSTOMER'`)
    .get(phone);

  return {
    phone,
    isExistingCustomer: Boolean(existingUser),
    expiresInSeconds: 300,
    demoOtpNote: 'DEMO-ONLY OTP (no SMS sent): use 123456',
    demoOtp,
  };
}

export function verifyCustomerOtp(input: {
  phone: string;
  otp: string;
  name?: string;
  shopName?: string;
  ownerName?: string;
  gstin?: string | null;
}) {
  const db = getDb();
  const phone = normalizePhone(input.phone);
  if (!isValidPhone(phone)) {
    throw new AppError(400, 'Invalid phone number');
  }

  const challenge = db
    .prepare(
      `SELECT * FROM otp_challenges WHERE phone = ? AND is_used = 0 ORDER BY created_at DESC LIMIT 1`
    )
    .get(phone) as any;

  if (!challenge) {
    throw new AppError(400, 'No active OTP challenge found. Please request a new OTP.');
  }

  if (new Date(challenge.expires_at).getTime() < Date.now()) {
    db.prepare('UPDATE otp_challenges SET is_used = 1 WHERE id = ?').run(challenge.id);
    throw new AppError(400, 'OTP has expired. Please request a new OTP.');
  }

  if (challenge.attempts >= challenge.max_attempts) {
    db.prepare('UPDATE otp_challenges SET is_used = 1 WHERE id = ?').run(challenge.id);
    throw new AppError(429, 'Maximum OTP verification attempts exceeded. Request a new OTP.');
  }

  if (hashOtp(input.otp.trim()) !== challenge.otp_hash) {
    db.prepare('UPDATE otp_challenges SET attempts = attempts + 1 WHERE id = ?').run(challenge.id);
    throw new AppError(401, 'Invalid OTP');
  }

  let userRow = db
    .prepare(`SELECT * FROM users WHERE phone = ?`)
    .get(phone) as any;

  if (userRow && userRow.role !== 'CUSTOMER') {
    throw new AppError(403, 'Phone belongs to an admin account');
  }

  if (userRow && userRow.is_active !== 1) {
    throw new AppError(403, 'Customer account is deactivated');
  }

  let userId = userRow?.id as string | undefined;

  db.transaction(() => {
    db.prepare('UPDATE otp_challenges SET is_used = 1 WHERE id = ?').run(challenge.id);

    if (!userId) {
      const shopName = (input.shopName || input.name || '').trim();
      const ownerName = (input.ownerName || input.name || shopName).trim();
      if (!shopName || shopName.length < 2) {
        throw new AppError(400, 'Shop name is required for new customer registration');
      }
      userId = uuidv4();
      const randomPassHash = bcrypt.hashSync(uuidv4(), 8);
      db.prepare(`
        INSERT INTO users (id, name, phone, password_hash, role, location_id, is_active)
        VALUES (?, ?, ?, ?, 'CUSTOMER', NULL, 1)
      `).run(userId, shopName, phone, randomPassHash);

      db.prepare(`
        INSERT INTO customers (user_id, shop_name, owner_name, gstin, default_location_id)
        VALUES (?, ?, ?, ?, NULL)
      `).run(userId, shopName, ownerName, input.gstin || null);

      recordAudit({
        actorId: userId,
        actorRole: 'CUSTOMER',
        action: 'CUSTOMER_REGISTERED_OTP',
        entityType: 'USER',
        entityId: userId,
        details: { phone, shopName, ownerName },
      });
    } else {
      recordAudit({
        actorId: userId,
        actorRole: 'CUSTOMER',
        action: 'CUSTOMER_LOGIN_OTP',
        entityType: 'USER',
        entityId: userId,
        details: { phone },
      });
    }
  })();

  const profile = getUserProfile(userId!);
  const { token } = issueSessionToken(userId!, 'CUSTOMER');
  return { token, user: profile };
}

export function updateCustomerProfile(
  userId: string,
  updates: { name?: string; shopName?: string; ownerName?: string; gstin?: string | null }
): UserDto {
  const db = getDb();
  const existing = getUserProfile(userId);
  const nextShop = updates.shopName ?? updates.name ?? existing.shopName ?? existing.name;
  const nextOwner = updates.ownerName ?? existing.ownerName ?? nextShop;

  db.transaction(() => {
    db.prepare(`UPDATE users SET name = ?, updated_at = datetime('now') WHERE id = ?`).run(
      nextShop,
      userId
    );
    db.prepare(`
      UPDATE customers SET shop_name = ?, owner_name = ?, gstin = ?, updated_at = datetime('now')
      WHERE user_id = ?
    `).run(nextShop, nextOwner, updates.gstin !== undefined ? updates.gstin : existing.gstin, userId);
  })();

  return getUserProfile(userId);
}

export function loginUser(
  phoneInput: string,
  password: string,
  allowedRoles?: UserRole[]
) {
  const db = getDb();
  const phone = normalizePhone(phoneInput);

  const row = db
    .prepare(`
      SELECT u.*, l.name as location_name, b.name as branch_name, c.shop_name, c.owner_name, c.gstin
      FROM users u
      LEFT JOIN locations l ON u.location_id = l.id
      LEFT JOIN branches b ON u.branch_id = b.id
      LEFT JOIN customers c ON c.user_id = u.id
      WHERE u.phone = ?
    `)
    .get(phone) as any;

  if (!row || !bcrypt.compareSync(password, row.password_hash)) {
    throw new AppError(401, 'Invalid phone number or password');
  }

  if (row.is_active !== 1) {
    throw new AppError(403, 'Account is deactivated. Contact Super Admin.');
  }

  if (allowedRoles && !allowedRoles.includes(row.role)) {
    throw new AppError(403, 'Account is not authorized for this portal');
  }

  const { token } = issueSessionToken(row.id, row.role, row.session_version ?? 1);

  if (row.role === 'LOCATION_ADMIN' || row.role === 'SUPER_ADMIN') {
    recordAudit({
      actorId: row.id,
      actorRole: row.role,
      locationId: row.location_id,
      action: 'ADMIN_LOGIN',
      entityType: 'USER',
      entityId: row.id,
      details: { phone: row.phone },
    });
  }

  return { token, user: mapUserRow(row) };
}

const staffFailedAttempts = new Map<string, { count: number; lockedUntil: number }>();

export function loginStaff(identifierInput: string, password: string) {
  const raw = identifierInput.trim();
  if (!raw || !password) {
    throw new AppError(400, 'Phone or Staff Code and password are required');
  }

  const rateKey = raw.toUpperCase();
  const now = Date.now();
  const attempt = staffFailedAttempts.get(rateKey);
  if (attempt && attempt.lockedUntil > now) {
    throw new AppError(429, 'Too many failed login attempts. Please wait a few minutes and try again.');
  }

  const db = getDb();
  const normalizedPhone = normalizePhone(raw);
  const upperCode = raw.toUpperCase();

  const row = db
    .prepare(`
      SELECT u.*, l.code as location_code, l.name as location_name, b.name as branch_name
      FROM users u
      LEFT JOIN locations l ON u.location_id = l.id
      LEFT JOIN branches b ON u.branch_id = b.id
      WHERE (u.phone = ? OR UPPER(COALESCE(u.staff_code, '')) = ?)
        AND u.role IN ('GODOWN_STAFF', 'STAFF')
      LIMIT 1
    `)
    .get(normalizedPhone, upperCode) as any;

  if (!row || !bcrypt.compareSync(password, row.password_hash)) {
    const nextCount = (attempt && attempt.lockedUntil <= now ? 0 : attempt?.count || 0) + 1;
    staffFailedAttempts.set(rateKey, {
      count: nextCount,
      lockedUntil: nextCount >= 5 ? now + 5 * 60 * 1000 : 0,
    });
    throw new AppError(401, 'Invalid phone/staff code or password');
  }

  staffFailedAttempts.delete(rateKey);

  if (row.is_active !== 1) {
    throw new AppError(403, 'Account is deactivated. Contact your Hub Admin or Super Admin.');
  }
  if (!row.location_id) {
    throw new AppError(403, 'Staff account is not assigned to any godown.');
  }

  const loginIso = new Date().toISOString();
  db.prepare(`UPDATE users SET last_login_at = ?, last_active_at = ?, updated_at = datetime('now') WHERE id = ?`).run(
    loginIso,
    loginIso,
    row.id
  );
  row.last_login_at = loginIso;
  row.last_active_at = loginIso;

  const { token } = issueSessionToken(row.id, row.role, row.session_version ?? 1);

  recordAudit({
    actorId: row.id,
    actorRole: row.role,
    locationId: row.location_id,
    action: 'STAFF_LOGIN',
    entityType: 'USER',
    entityId: row.id,
    details: {
      staffCode: row.staff_code,
      name: row.name,
      locationCode: row.location_code,
      locationName: row.location_name,
    },
  });

  return { token, user: mapUserRow(row) };
}

export function changeStaffPassword(userId: string, currentPassword: string, newPassword: string) {
  if (!newPassword || newPassword.length < 8) {
    throw new AppError(400, 'New password must be at least 8 characters');
  }

  const db = getDb();
  const row = db
    .prepare(`
      SELECT u.*, l.code as location_code, l.name as location_name, b.name as branch_name
      FROM users u
      LEFT JOIN locations l ON u.location_id = l.id
      LEFT JOIN branches b ON u.branch_id = b.id
      WHERE u.id = ? AND u.role IN ('GODOWN_STAFF', 'STAFF')
    `)
    .get(userId) as any;

  if (!row) {
    throw new AppError(404, 'Staff account not found');
  }
  if (row.is_active !== 1) {
    throw new AppError(403, 'Account is deactivated');
  }
  if (!bcrypt.compareSync(currentPassword, row.password_hash)) {
    throw new AppError(400, 'Current password is incorrect');
  }
  if (bcrypt.compareSync(newPassword, row.password_hash)) {
    throw new AppError(400, 'New password must be different from your current/temporary password');
  }

  const nextHash = bcrypt.hashSync(newPassword, 10);
  const nextSessionVersion = (row.session_version ?? 1) + 1;

  db.transaction(() => {
    db.prepare(`
      UPDATE users
      SET password_hash = ?, must_change_password = 0, session_version = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(nextHash, nextSessionVersion, userId);

    db.prepare('UPDATE sessions SET is_revoked = 1 WHERE user_id = ?').run(userId);
  })();

  row.must_change_password = 0;
  row.session_version = nextSessionVersion;

  const { token } = issueSessionToken(row.id, row.role, nextSessionVersion);

  recordAudit({
    actorId: row.id,
    actorRole: row.role,
    locationId: row.location_id,
    action: 'STAFF_PASSWORD_CHANGED',
    entityType: 'USER',
    entityId: row.id,
    details: { staffCode: row.staff_code, sessionVersion: nextSessionVersion },
  });

  return { token, user: mapUserRow(row) };
}

export function logoutUser(userId: string, jti: string): void {
  const db = getDb();
  db.prepare('UPDATE sessions SET is_revoked = 1 WHERE token_jti = ? AND user_id = ?').run(jti, userId);
}

export function getUserProfile(userId: string): UserDto {
  const db = getDb();
  const row = db
    .prepare(`
      SELECT u.*, l.code as location_code, l.name as location_name, b.name as branch_name, c.shop_name, c.owner_name, c.gstin
      FROM users u
      LEFT JOIN locations l ON u.location_id = l.id
      LEFT JOIN branches b ON u.branch_id = b.id
      LEFT JOIN customers c ON c.user_id = u.id
      WHERE u.id = ?
    `)
    .get(userId);

  if (!row) {
    throw new AppError(404, 'User not found');
  }
  return mapUserRow(row);
}
