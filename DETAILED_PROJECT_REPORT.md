# Detailed Technical & Functional Audit Report — Bulk Grocery Demo Ecosystem

## Part A — Executive Summary
- **Project Name**: `bulk-grocery-demo`
- **Project Purpose**: Independent B2B bulk grocery procurement demonstration ecosystem for a single wholesale seller operating three regional godowns (**Kolkata Central**, **Howrah Hub**, **North 24 Parganas**).
- **Architecture Overview**: Three frontend applications (**Customer Mobile App**, **Location Admin Portal**, **Super Admin CRM**) communicating over HTTP REST + Server-Sent Events (SSE) with one shared Node.js/Express/TypeScript backend (`demo_backend`) backed by one authoritative SQLite database (`bulk_grocery_demo.sqlite`).
- **Number of Applications**: 3 client apps + 1 shared backend service + 1 shared constants/types module.
- **Backend Technology**: Node.js `v22.18.0`, Express `^4.21.2`, TypeScript `^5.7.2`, Zod `^3.24.1`, Server-Sent Events (`sseHub.ts`).
- **Database Technology**: SQLite via Node.js 22 built-in `node:sqlite` (`DatabaseSync`) in WAL mode with raw SQL migrations (`001_initial_schema.sql`).
- **Main Modules**: Phone+OTP & password auth, Godown/Pincode resolution, 61-product godown catalogue, configurable sales units & conversion factors, godown-isolated inventory & stock ledger, atomic booking & stock reservation, delivery charge slab calculator, dispatch/vehicle/driver tracking, complaints, notifications, and audit logs.
- **Current Implementation Status**: Core business workflows, database integrity, role/location isolation, and web portals are implemented and functional.
- **Overall Functional Readiness**: **Mostly Complete** (Ready for local demonstration and internal testing; not production-ready without production hardening, real SMS OTP, and native mobile device testing).
- **Major Achievements**:
  - 100% isolated from any production FastAPI/MySQL systems.
  - All 61 exact products seeded across 5 categories, with both `Maida` entries preserved as distinct records (`prod_042`, `prod_043`).
  - Atomic SQLite transactions (`BEGIN IMMEDIATE ... COMMIT`) for stock reservation, exact-once reservation release on rejection/cancellation, and historical snapshot preservation on `booking_items`.
  - Backend-enforced `LOCATION_ADMIN` isolation (`403 Forbidden` on cross-godown parameter tampering).
- **Major Limitations / Critical Findings**:
  - Uses `node:sqlite` with raw SQL rather than Prisma/Drizzle ORM.
  - Customer App native mobile runtime (Android/iOS APK/IPA) and Expo UI interactions were not executed in this audit (verified via `tsc --noEmit` and backend API integration tests).
  - Playwright E2E test #2 failed on a strict-mode table-cell locator when live bookings existed in the DB (`North 24 Parganas` appeared in two tables simultaneously).
  - Minor security/functional gaps: no rate limiting on admin `/api/auth/login`, no ownership check on `POST /*/notifications/:id/read`, and complaint attachments are text notes only (no binary file upload).

---

## Part B — Project Structure
- `demo_backend/`: Shared Express + TypeScript backend (`src/config/`, `src/database/`, `src/middleware/`, `src/routes/`, `src/services/`, `src/validation/`, `migrations/`, `seeds/`, `data/`).
- `customer_app/`: React Native + Expo SDK 54 mobile app (`App.tsx`, `src/screens/`, `components/`, `services/`, `types/`).
- `admin_portal/`: Shared Location Admin web portal (`src/pages/`, `src/services/`, `src/types/`, `src/styles.css`).
- `super_admin_crm/`: Global Super Admin CRM web portal (`src/pages/`, `src/services/`, `src/styles.css`).
- `shared/`: Shared TypeScript types (`types/index.ts`), 3 godowns (`constants/locations.ts`), 61 products (`constants/catalogue.ts`), and decimal-safe currency/delivery helpers (`validation/index.ts`).
- `tests/`: `tests/unit/`, `tests/integration/`, `tests/e2e/`.
- `scripts/`: `reset-db.ps1`, `run-all-tests.ps1`.
- **Observations**: Sub-package `package.json` files contain a `"bulk-grocery-demo": "file:.."` self-reference artifact from workspace/prefix installs; `tsconfig.tsbuildinfo` caches exist in web portals.

---

## Part C — Technology Stack & Dependencies
| Component | Runtime / Key Dependencies (Declared) |
|---|---|
| Root / Test | Node `v22.18.0`, npm `10.9.3`, `vitest ^2.1.8`, `supertest ^7.0.0`, `@playwright/test ^1.49.1` |
| `demo_backend` | `express ^4.21.2`, `zod ^3.24.1`, `bcryptjs ^2.4.3`, `jsonwebtoken ^9.0.2`, `uuid ^11.0.3`, `cors ^2.8.5`, `dotenv ^16.4.7`, `tsx ^4.19.2`, `typescript ^5.7.2`, built-in `node:sqlite` |
| `customer_app` | `expo ~54.0.0`, `react-native 0.81.5`, `react 19.1.0`, `expo-sqlite ~16.0.0`, `@expo/vector-icons ^15.0.0`, `react-native-web ^0.21.0`, `typescript ~5.9.2` |
| `admin_portal` | `react ^18.3.1`, `react-dom ^18.3.1`, `vite ^6.0.3`, `lucide-react ^0.468.0`, `typescript ^5.7.2` |
| `super_admin_crm` | `react ^18.3.1`, `react-dom ^18.3.1`, `vite ^6.0.3`, `lucide-react ^0.468.0`, `typescript ^5.7.2` |

- **Notes**: `customer_app` uses React `19.1.0` (required by Expo SDK 54) while the two web portals use React `18.3.1`. No Prisma/Drizzle ORM is installed; `node:sqlite` is used directly (requires Node.js `>=22.5.0`).

---

## Part D — Backend Audit & Endpoint Inventory
All routes are mounted in `demo_backend/src/app.ts`:
- **Health**: `GET /health` (Public)
- **Auth (`authRoutes.ts`)**:
  - `POST /api/auth/otp/send` (Public, demo-only OTP flow with cooldown & hourly cap)
  - `POST /api/auth/otp/verify` (Public, verifies hashed OTP, creates/logs in `CUSTOMER`)
  - `POST /api/auth/login` (Public, password login for `LOCATION_ADMIN` / `SUPER_ADMIN`)
  - `POST /api/auth/logout` (Authenticated, revokes session `jti`)
  - `GET /api/auth/me` (Authenticated)
  - `PATCH /api/auth/profile` (`CUSTOMER`)
- **Customer (`customerRoutes.ts`, role `CUSTOMER`)**:
  - `GET /api/customer/locations`, `GET /api/customer/pincode/:pincode`
  - `GET /api/customer/addresses`, `POST /api/customer/addresses`
  - `GET /api/customer/catalog`
  - `POST /api/customer/quote`
  - `GET /api/customer/bookings`, `GET /api/customer/bookings/:id`, `POST /api/customer/bookings`, `POST /api/customer/bookings/:id/cancel-request`
  - `GET /api/customer/complaints`, `POST /api/customer/complaints`
  - `GET /api/customer/notifications`, `POST /api/customer/notifications/:id/read`
- **Location Admin (`adminRoutes.ts`, roles `LOCATION_ADMIN` | `SUPER_ADMIN`, scoped via `enforceLocationScope`)**:
  - `GET /api/admin/dashboard`, `GET /api/admin/bookings`, `GET /api/admin/bookings/:id`
  - `POST /api/admin/bookings/:id/accept`, `POST /api/admin/bookings/:id/reject`, `POST /api/admin/bookings/:id/cancellation-decision`
  - `POST /api/admin/bookings/:id/delivery`, `GET /api/admin/delivery-resources`
  - `GET /api/admin/inventory`, `POST /api/admin/inventory/adjust`, `GET /api/admin/inventory/ledger`
  - `GET /api/admin/customers`, `GET /api/admin/customers/:customerId/bookings`
  - `GET /api/admin/complaints`, `PATCH /api/admin/complaints/:id`
  - `GET /api/admin/notifications`, `POST /api/admin/notifications/:id/read`
  - `GET /api/admin/audit-logs`
- **Super Admin (`superAdminRoutes.ts`, role `SUPER_ADMIN`)**:
  - `GET /api/super-admin/dashboard`, `GET /api/super-admin/locations`, `PATCH /api/super-admin/locations/:id/status`
  - `GET /api/super-admin/pincodes`, `POST /api/super-admin/pincodes`
  - `GET /api/super-admin/delivery-rules`, `PUT /api/super-admin/delivery-rules/:locationId`
  - `GET /api/super-admin/admins`, `POST /api/super-admin/admins`, `PATCH /api/super-admin/admins/:id`, `POST /api/super-admin/admins/:id/reset-password`
  - `GET /api/super-admin/customers`, `GET /api/super-admin/customers/:customerId/bookings`
  - `GET /api/super-admin/bookings`, `POST /api/super-admin/bookings/:id/override`
  - `GET /api/super-admin/catalog/global`, `GET /api/super-admin/catalog/godown-products`, `PATCH /api/super-admin/catalog/godown-products/:id`, `GET /api/super-admin/catalog/rate-history`
  - `POST /api/super-admin/inventory/adjust`, `POST /api/super-admin/inventory/transfer`, `GET /api/super-admin/inventory/ledger`
  - `GET /api/super-admin/complaints`, `PATCH /api/super-admin/complaints/:id`
  - `GET /api/super-admin/audit-logs`
- **Realtime (`eventsRoutes.ts`)**: `GET /api/events/stream` (Authenticated SSE stream)

---

## Part E — Database Audit
Inspected `bulk_grocery_demo.sqlite` (28 tables):
- **Tables Verified**: `admin_assignments` (3), `app_settings` (1), `audit_logs` (12), `booking_items` (3), `booking_status_history` (3), `bookings` (1), `categories` (5), `complaints` (0), `customer_addresses` (0), `customers` (1), `delivery_rules` (3), `delivery_slots` (6), `drivers` (6), `godown_products` (183 = 3 × 61), `inventory` (183), `locations` (3), `migrations` (1), `notifications` (3), `otp_challenges` (1), `products` (61), `rate_history` (0), `roles` (3), `serviceable_pincodes` (7), `sessions` (9), `stock_ledger` (186), `stock_reservations` (3), `users` (5), `vehicles` (6).
- **Duplicate Maida Verification**: `prod_042` (`STP-009`, `Standard Grade`) and `prod_043` (`STP-010`, `Bakery Bulk Grade (Separate Record)`) are stored as separate records.
- **Financial & Integrity Checks**: Prices and charges use integer paise; quantities/conversions use integer sales units + milli-base units (`conversion_factor_millis`); `CHECK` constraints prevent negative inventory; `stock_reservations` enforces `UNIQUE(booking_id, godown_product_id)` with `ACTIVE`/`RETAINED`/`RELEASED` state transitions.
- **Schema Differences vs. Idealized Spec**: `carts`/`cart_items`, `product_varieties`, `deliveries`/`delivery_events`, and `complaint_attachments` are normalized into parent tables/columns (`variety`, `bookings` dispatch columns, `attachment_note`) rather than separate tables.

---

## Parts F, G, H, I, K, L — Applications, Business Logic & UI/UX Audit
- **Customer App (`customer_app/`)**: Connected to real backend APIs; no Admin UI present. Supports OTP auth, shop profile, address/pincode resolution, 61-product godown catalogue, sales/base unit display, manual whole-number quantity entry, floating cart bar, delivery quote, booking confirmation (no payment), tracking, cancellation requests, reorder, and complaints. Minor gap: `ProductCard.tsx` enforces whole-number inputs (`Number.isInteger`) even if `allowFractionalSalesUnit` were enabled in DB; no image upload picker for complaints.
- **Location Admin Portal (`admin_portal/`)**: One shared React+Vite app with dark/light fintech theme (`styles.css`), serving all 3 godowns via backend token scoping. Supports dashboard, booking accept/reject/cancellation, vehicle/driver/slot dispatch, inventory adjustments/ledger, customers, complaints, reports, and audit logs.
- **Super Admin CRM (`super_admin_crm/`)**: Separate React+Vite enterprise CRM supporting global dashboard, godowns & pincodes, admin lifecycle, godown-specific unit/rate/availability configuration, delivery slab rules, inter-godown stock transfers, booking overrides, complaints oversight, and global audit logs.
- **Realtime Sync**: Uses SSE (`EventSource`) in web portals and Customer App Web; native React Native falls back to 10-second polling because `EventSource` is not built into React Native's runtime.
