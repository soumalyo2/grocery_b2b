# Security Audit — Role, Authentication & Location Isolation

## 1. Authentication & Session Controls
- **Password Hashing**: Admin and Super Admin passwords are hashed with `bcryptjs` (cost factor 10).
- **OTP Storage**: Customer OTPs are hashed with SHA-256 + server secret before storage in `otp_challenges`; includes 5-minute expiry, 5-attempt limit, 10s resend cooldown (outside `NODE_ENV=test`), and 15/hour rate cap. Clearly labelled as a demo-only OTP mechanism.
- **Session Revocation**: JWTs include a `jti` persisted in `sessions`. `POST /api/auth/logout` and admin deactivation revoke the `jti` immediately.
- **Role & Location Derivation**: `authenticate` middleware (`demo_backend/src/middleware/auth.ts`) loads `role` and `location_id` from the `users` table on every request and never trusts frontend-supplied role/location headers or body fields.

## 2. Role & Location Isolation Test Matrix
| # | Test Scenario | Expected Result | Actual Result | Status | Evidence |
|---|---|---|---|---|---|
| 1 | Kolkata Admin accesses Howrah bookings (`?locationId=loc_howrah`) | 403 Forbidden | 403 Forbidden | PASS | `enforceLocationScope` in `auth.ts` |
| 2 | Howrah Admin accesses Kolkata bookings (`?locationId=loc_kolkata`) | 403 Forbidden | 403 Forbidden | PASS | `tests/integration/ecosystem_workflow.test.ts` |
| 3 | North 24 Parganas Admin modifies body `locationId` on stock adjust | 403 Forbidden | 403 Forbidden | PASS | `enforceLocationScope` in `adminRoutes.ts` |
| 4 | Customer accesses another customer's booking (`GET /api/customer/bookings/:id`) | 403 Forbidden | 403 Forbidden | PASS | Ownership check in `customerRoutes.ts` |
| 5 | Customer accesses Admin APIs (`/api/admin/*`) | 403 Forbidden | 403 Forbidden | PASS | `requireRole('LOCATION_ADMIN', 'SUPER_ADMIN')` |
| 6 | Location Admin accesses Super Admin APIs (`/api/super-admin/*`) | 403 Forbidden | 403 Forbidden | PASS | `requireRole('SUPER_ADMIN')` |
| 7 | Unauthenticated user accesses protected endpoints | 401 Unauthorized | 401 Unauthorized | PASS | `tests/integration/ecosystem_workflow.test.ts` |
| 8 | Invalid OTP verification attempt | 401 Unauthorized | 401 Unauthorized | PASS | `tests/integration/ecosystem_workflow.test.ts` |
| 9 | Super Admin performs global rate/rule update | 200 OK + Audit Log | 200 OK + Audit Log | PASS | `tests/integration/ecosystem_workflow.test.ts` |
| 10 | Unauthorized user accesses complaint attachments | No binary attachment endpoint | N/A | NOT TESTED | Only `attachmentNote` text field exists |

## 3. Identified Security Gaps
1. **SEC-01 (Medium)**: `/api/auth/login` (Admin/Super Admin password login) lacks brute-force rate limiting middleware.
2. **SEC-02 (Medium)**: `POST /api/customer/notifications/:id/read` and `POST /api/admin/notifications/:id/read` call `markNotificationRead(req.params.id)` without verifying that the notification belongs to `req.user.id` or `req.user.locationId`.
3. **SEC-03 (Low)**: `admin_portal` and `super_admin_crm` store JWTs in `localStorage` (acceptable for local demo SPAs, but `HttpOnly` cookies are recommended for production).
4. **SEC-04 (Informational)**: Default fallback `jwtSecret` in `env.ts` exists if `JWT_SECRET` env var is unset.
