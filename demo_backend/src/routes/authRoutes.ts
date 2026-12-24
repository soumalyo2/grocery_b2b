import { Router } from 'express';
import { authenticate, requireRole } from '../middleware/auth';
import {
  getUserProfile,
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
