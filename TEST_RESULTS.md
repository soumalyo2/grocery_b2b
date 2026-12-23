# Executed Test & Build Results

## 1. Static Checks & Production Builds (Executed in Audit Session)
| Check | Command | Actual Result | Status |
|---|---|---|---|
| Backend Typecheck | `npm --prefix demo_backend run typecheck` | Exited 0 (0 TS errors) | **PASSED** |
| Backend Build | `npm --prefix demo_backend run build` | Exited 0 (`dist/` emitted) | **PASSED** |
| Customer App Typecheck | `npm --prefix customer_app run typecheck` | Exited 0 (0 TS errors) | **PASSED** |
| Admin Portal Build | `npm --prefix admin_portal run build` | `tsc -b && vite build` succeeded (`4.90s`) | **PASSED** |
| Super Admin CRM Build | `npm --prefix super_admin_crm run build` | `tsc -b && vite build` succeeded (`4.92s`) | **PASSED** |

## 2. Automated Unit & Integration Tests (Vitest + Supertest)
Command: `npx vitest run tests/unit tests/integration`
- **Total Executed**: 9
- **Passed**: 9
- **Failed**: 0
- **Skipped**: 0
- **Pass Percentage**: **100%** (Duration: `4.78s`)
  - `tests/unit/catalogue_and_validation.test.ts`: 7/7 passed (3 godowns, 61 products, duplicate Maida records, sales/base formatting, rate-per-base conversion, delivery slabs, phone validation).
  - `tests/integration/ecosystem_workflow.test.ts`: 2/2 passed (invalid OTP rejection, 401 unauthenticated rejection, full 28-step OTP + pincode + quote + booking + reject/release + accept/dispatch + rate/factor snapshot + delivery rule + complaint + DB restart persistence).

## 3. Automated Browser E2E Tests (Playwright + Microsoft Edge)
Command: `npx playwright test`
- **Total Executed**: 2
- **Passed**: 1
- **Failed**: 1
- **Skipped**: 0
- **Pass Percentage**: **50%** (Duration: `1.9s`)
  - Test 1 (`Kolkata Admin logs in and sees Kolkata Central Overview`): **PASSED** (`663ms`).
  - Test 2 (`Super Admin CRM logs in and sees all 3 hubs`): **FAILED** (`429ms`) — Playwright strict-mode locator `getByRole('cell', { name: 'North 24 Parganas' })` matched 2 table cells because the live SQLite DB contained a booking for North 24 Parganas, so the hub name appeared in both the Location Performance table and Recent Global Bookings table.

## 4. Tests Not Performed (Marked NOT TESTED)
- **Customer App Native Android/iOS Build & Device Testing**: **NOT TESTED** — No Android APK/AAB or iOS IPA build was executed in this audit.
- **Cancellation Request Automated Integration Test**: **NOT TESTED** — Implemented in `bookingService.ts` and UI, but not yet covered by an automated Vitest case.
- **Inter-Godown Stock Transfer Automated Test**: **NOT TESTED** — Implemented in `inventoryService.ts` and `super_admin_crm`, not yet covered by a Vitest case.
