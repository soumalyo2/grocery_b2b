# Bulk Grocery B2B — Complete Demo Ecosystem

An independent, fully functional B2B wholesale grocery demonstration ecosystem for one seller operating three godowns (**Kolkata Central**, **Howrah Hub**, **North 24 Parganas**), with three connected applications sharing one Node.js/TypeScript backend and one SQLite database.

> **Project Isolation**: 100% self-contained inside `bulk-grocery-demo/`. Does not touch or connect to any production FastAPI/MySQL services.

## Architecture
- `demo_backend/` — Node.js + TypeScript + Express + SQLite (`node:sqlite` WAL) + SSE (`/api/events/stream`) on port `4000`
- `customer_app/` — React Native + Expo SDK 54 + TypeScript + `expo-sqlite` (Home, Catalog, Orders, Account tabs; Phone + OTP; Pincode-to-Godown resolution; configurable sales units & conversion factors; delivery quotes; order tracking; cancellation requests; complaints)
- `admin_portal/` — React + Vite + TypeScript on port `5173` (Dark minimal fintech/logistics dashboard with light/dark theme toggle; godown-isolated bookings, delivery dispatch, inventory ledger, customers, complaints)
- `super_admin_crm/` — React + Vite + TypeScript on port `5174` (Global dashboard, godowns & pincodes, admin accounts, godown-specific units/rates/availability, delivery rules, inter-godown stock transfers, overrides, complaints, audit logs)
- `shared/` — Shared TypeScript contracts, 3 godowns, exact 61 products (preserving both `Maida` records), and integer-paise/delivery-slab calculations

## Demo Login Credentials & OTP

### Customer Mobile App (Expo — `http://localhost:8081`)
- **Phone + OTP (Demo-Only Mode)**: Enter any valid 10-digit Indian mobile number (e.g. `9830098300`) -> tap **Send OTP** -> enter demo OTP **`123456`** (no SMS gateway is used; OTPs are SHA-256 hashed and stored with expiry and attempt limits).
- **Serviceable Demo Pincodes**:
  - Kolkata Central: `700001`, `700007`, `700012`
  - Howrah Hub: `711101`, `711106`
  - North 24 Parganas: `700124`, `700126`

### Location Admin Portal (`http://localhost:5173`)
- **Kolkata Central**: `9000000001` / `AdminKol@123`
- **Howrah Hub**: `9000000002` / `AdminHwh@123`
- **North 24 Parganas**: `9000000003` / `AdminN24@123`

### Super Admin CRM (`http://localhost:5174`)
- **Super Admin**: `9999900000` / `SuperAdmin@123`

## Quick Start
Requires **Node.js >= 22.5.0**:
```bash
cd bulk-grocery-demo
npm install
npm --prefix demo_backend install
npm --prefix admin_portal install
npm --prefix super_admin_crm install
npm --prefix customer_app install --legacy-peer-deps

npm run backend:reset
```
Start each service in a separate terminal:
```bash
npm run backend:dev    # Port 4000
npm run admin:dev      # Port 5173
npm run crm:dev        # Port 5174
npm run customer:start # Expo Metro (8081)
```

## Running Tests
```bash
npm run test:unit
npm run test:integration
npm run test:e2e
```
