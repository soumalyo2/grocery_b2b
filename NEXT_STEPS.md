# Prioritized Next Steps Roadmap

## Phase 1 — Critical & Security Fixes
1. **Enforce Notification Ownership (`demo_backend/src/services/notificationService.ts`, `customerRoutes.ts`, `adminRoutes.ts`)**: Scope `markNotificationRead` by `user_id` (Customer) and `location_id` (Location Admin).
2. **Add Login Rate Limiting (`demo_backend/src/routes/authRoutes.ts`)**: Protect `POST /api/auth/login` against brute-force attempts.
3. **Require Explicit `JWT_SECRET` in Non-Dev Modes (`demo_backend/src/config/env.ts`)**: Fail fast if `NODE_ENV=production` and `JWT_SECRET` is unset.

## Phase 2 — Functional & Realtime Enhancements
1. **Native SSE / WebSocket Support (`customer_app/App.tsx`, `demo_backend/src/services/sseHub.ts`)**: Add `ws` or `react-native-sse` so native Android/iOS receives instant push updates without 10s polling.
2. **Complaint Photo Uploads (`demo_backend/src/routes/customerRoutes.ts`, `customer_app/src/screens/BookingsScreen.tsx`)**: Support image attachment upload and authorized viewing in Admin/CRM portals.
3. **Fractional Sales Unit Support (`customer_app/components/ProductCard.tsx`)**: Honor `allowFractionalSalesUnit` when enabled.

## Phase 3 — UI/UX Improvements
1. **Dedicated Notification Center (`customer_app`, `admin_portal`)**: Add mark-as-read buttons and unread filters.
2. **Interactive Charts (`admin_portal`, `super_admin_crm`)**: Add visual bar/line charts for daily booking trends and godown comparisons.

## Phase 4 — Testing Improvements
1. **Fix Playwright Strict Locator (`tests/e2e/web_portals.spec.ts`)**: Scope hub assertions to the Location Performance table and run Playwright against an isolated test DB.
2. **Add Integration Tests for Cancellation Requests & Stock Transfers (`tests/integration/ecosystem_workflow.test.ts`)**: Verify `CANCELLATION_REQUESTED` -> `CANCELLED` stock release and inter-godown `transferGodownStock` atomicity.
3. **Mobile E2E / Emulator Verification**: Run Expo on Android Emulator / iOS Simulator and verify end-to-end UI flows.

## Phase 5 — Packaging & Hygiene
1. **Clean Sub-Package Dependencies (`*/package.json`)**: Remove `"bulk-grocery-demo": "file:.."` entries and `tsconfig.tsbuildinfo` artifacts before archiving.
