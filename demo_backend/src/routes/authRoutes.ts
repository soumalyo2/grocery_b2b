import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRole } from '../middleware/auth';
import {
  changeStaffPassword,
  getUserProfile,
  loginStaff,
  loginUser,
  logoutUser,
  sendCustomerOtp,
  updateCustomerProfile,
  verifyCustomerOtp,
} from '../services/authService';
import { loginSchema, sendOtpSchema, updateProfileSchema, verifyOtpSchema } from '../validation/schemas';
import type { UserRole } from '../../../shared/types';

export const authRouter = Router();

authRouter.post('/otp/send', (req, res, next) => {
  try {
    const parsed = sendOtpSchema.parse(req.body);
    const result = sendCustomerOtp(parsed.phone);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

authRouter.post('/otp/verify', (req, res, next) => {
  try {
    const parsed = verifyOtpSchema.parse(req.body);
    const result = verifyCustomerOtp(parsed);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

authRouter.post('/login', (req, res, next) => {
  try {
    const parsed = loginSchema.parse(req.body);
    const portalRole = req.headers['x-portal-role'] as UserRole | undefined;
    const allowedRoles: UserRole[] | undefined =
      portalRole === 'LOCATION_ADMIN'
        ? ['LOCATION_ADMIN', 'GODOWN_STAFF']
        : portalRole
        ? [portalRole]
        : undefined;
    const result = loginUser(parsed.phone, parsed.password, allowedRoles);
    res.json(result);
  } catch (err) {
    next(err);
  }
});

authRouter.post('/staff/login', (req, res, next) => {
  try {
    const parsed = z
      .object({
        identifier: z.string().trim().min(1, 'Phone or Staff Code is required').optional(),
        phone: z.string().trim().min(1).optional(),
        password: z.string().min(1, 'Password is required'),
      })
      .parse(req.body);
    const identifier = parsed.identifier || parsed.phone || '';
    const result = loginStaff(identifier, parsed.password);
    res.setHeader('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    next(err);
  }
});

authRouter.post('/staff/change-password', authenticate, requireRole('GODOWN_STAFF', 'STAFF'), (req, res, next) => {
  try {
    const parsed = z
      .object({
        currentPassword: z.string().min(1, 'Current password is required'),
        newPassword: z.string().min(8, 'New password must be at least 8 characters'),
      })
      .parse(req.body);
    const result = changeStaffPassword(req.user!.id, parsed.currentPassword, parsed.newPassword);
    res.setHeader('Cache-Control', 'no-store');
    res.json(result);
  } catch (err) {
    next(err);
  }
});

authRouter.post('/staff/logout', authenticate, (req, res) => {
  if (req.user) {
    logoutUser(req.user.id, req.user.jti);
  }
  res.json({ ok: true });
});

authRouter.get('/staff/me', authenticate, requireRole('GODOWN_STAFF', 'STAFF'), (req, res, next) => {
  try {
    const user = getUserProfile(req.user!.id);
    res.json({ user });
  } catch (err) {
    next(err);
  }
});

authRouter.post('/logout', authenticate, (req, res) => {
  if (req.user) {
    logoutUser(req.user.id, req.user.jti);
  }
  res.json({ ok: true });
});

authRouter.get('/me', authenticate, (req, res, next) => {
  try {
    const user = getUserProfile(req.user!.id);
    res.json({ user });
  } catch (err) {
    next(err);
  }
});

authRouter.patch('/profile', authenticate, requireRole('CUSTOMER'), (req, res, next) => {
  try {
    const parsed = updateProfileSchema.parse(req.body);
    const user = updateCustomerProfile(req.user!.id, parsed);
    res.json({ user });
  } catch (err) {
    next(err);
  }
});
