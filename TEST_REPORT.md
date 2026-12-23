# Test Report — Bulk Grocery B2B Demo Ecosystem (Upgraded v2)

## 1. Environment & Runtime Versions
- **OS**: Windows
- **Node.js**: v22.18.0 (`node:sqlite` WAL-mode SQLite engine)
- **npm**: 10.9.3
- **Customer App**: Expo `~54.0.0`, React Native `0.81.5`, React `19.1.0`, `expo-sqlite ~16.0.0`, TypeScript `~5.9.2`
- **Admin Portal**: React `18.3.1`, Vite `6.0.3`, TypeScript `5.7.2`
- **Super Admin CRM**: React `18.3.1`, Vite `6.0.3`, TypeScript `5.7.2`
- **Testing**: Vitest `2.1.9`, Supertest `7.0.0`, Playwright `1.49.1` (Microsoft Edge headless channel)

## 2. Build & TypeScript Verification
| Component | Command | Result |
|---|---|---|
| `demo_backend` | `npm run typecheck && npm run build && npm run reset` | **PASSED** (3 godowns, 61 exact products, godown rates/units, delivery rules, 4 admins) |
| `customer_app` | `npm run typecheck` | **PASSED** (0 errors) |
| `admin_portal` | `npm run build` (`tsc -b && vite build`) | **PASSED** (`1.91s`) |
| `super_admin_crm` | `npm run build` (`tsc -b && vite build`) | **PASSED** (`1.90s`) |

## 3. Automated Tests Executed
- **Unit Tests (`tests/unit/catalogue_and_validation.test.ts`)**: **7/7 passed**
  - Exact 61 product names across 5 categories (11, 17, 5, 16, 12) and both duplicate `Maida` entries preserved separately
  - Sales-unit & base-unit formatting (`25 Sacks · 250 kg`), rate-per-base-unit conversion, weight-slab delivery charges & free-delivery threshold
- **Shared-DB Integration & 28-Step E2E Scenario (`tests/integration/ecosystem_workflow.test.ts`)**: **2/2 passed**
  - Phone + OTP registration/login, invalid OTP rejection (`401`), unauthenticated request rejection (`401`)
  - Pincode-to-godown resolution (`700001` -> Kolkata Central)
  - Delivery quote & atomic stock reservation for `25` sacks rice + `50` pouches oil
  - Strict backend godown isolation (`403 Forbidden` when Howrah Admin tampers with `locationId=loc_kolkata`)
  - Rejection releasing reserved stock **exactly once**
  - Acceptance + delivery status progression (`OUT_FOR_DELIVERY` with vehicle `WB-04-KOL-101` & driver)
  - Super Admin godown rate & conversion factor update preserving historical booking snapshots
  - Super Admin delivery rule update affecting new quotes
  - Customer complaint submission & backend DB restart persistence
- **Web Portal Browser E2E (`tests/e2e/web_portals.spec.ts`)**: **2/2 passed** (`3.2s`)
  - `admin_portal` (`http://localhost:5173`) Kolkata Admin login & live sync verification
  - `super_admin_crm` (`http://localhost:5174`) Super Admin login & 3-godown overview verification

## 4. Known Limitations
- `customer_app` was verified via TypeScript strict check (`tsc --noEmit`), Expo Metro bundling, and backend API integration tests; physical Android/iOS device builds were not executed.
- OTP delivery uses a clearly labelled demo-only OTP (`123456`) with hashed server storage rather than a live SMS gateway.

## 5. Final Readiness Assessment
- **Total Automated Tests**: 11 executed, **11 passed**, **0 failed**.
- **All Builds & Migrations**: **PASSED**.
