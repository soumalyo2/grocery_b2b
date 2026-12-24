# M. I. Traders — Global UI & Engineering Conventions

## 1. Centered Modal Card Only (Zero Slide-Over Drawers)
- **Mandatory Policy:** All inspect, view, create, edit, approve, import, filter-detail, and confirmation overlays across **Super Admin (`super_admin_crm`)**, **Hub Admin (`admin_portal`)**, and **Godown Staff** MUST use the shared `<ModalCard />` component.
- Slide-over panels, side drawers, and off-canvas overlays are **disallowed** across existing screens and all future features.
- Standardized `<ModalCard size="..." />` tiers:
  - `sm` (`520px`): Confirmations, Clear Stock, Reallocate, Archive / Delete, One-time Temp Password, Request Recount / Reopen.
  - `md` (`720px`): `+ Add Product`, `Receive Stock (GRN)`, `+ Add Customer`, `Add / Edit Staff`, `Assign Staff`, `Record Payment`.
  - `lg` (`960px`): Customer Profile (`Profile` / `Order History` / `Due & Payments`), Product Detail & Update Stock, Import Excel/CSV (4-step wizard), `In Transit` Breakdown, Quarantine Release.
  - `xl` (`1080px`): Truck Load Create / Detail / Reconciliation, Receiving & GRN Dual-Count Verification, Discrepancy & Financial Claim Resolution.

## 2. Tables, Sticky Headers & Row Menus
- Keep semantic HTML `<table>` tags (`border-collapse: separate; border-spacing: 0;`).
- Scroll wrappers must have `padding: 0` (`padding-top: 0` mandatory).
- `thead th` must be `position: sticky; top: 0; z-index: 10;` with **100% opaque** solid background fill in both Light and Dark modes.
- Row `⋯` overflow menus must render in a React Portal (`position: fixed`) with automatic upward flip near the bottom edge.

## 3. Terminology, Currency & Dates
- Never use `Delta` (use `Change`) or `Ledger` for physical inventory (use `Stock Movements`).
- Use `Orders` (not `Bookings`) on Hub Customer screens.
- Format Indian currency with sign before `₹` (`+₹4,508.00`, `-₹4,508.00`, never `₹-4,508.00`).
- Format UI dates in `DD/MM/YYYY` (with `hh:mm AM/PM` subline in tables) and DB/API dates in `YYYY-MM-DD`.
- Never display raw UUIDs in UI; use atomic human codes (`TRK-...`, `GRN-...`, `CUST-...`, `STF-...`).
