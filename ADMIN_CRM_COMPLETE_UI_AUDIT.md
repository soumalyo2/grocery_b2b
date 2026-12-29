# M. I. Traders — Super Admin CRM Complete UI & Functionality Audit

**Target Application:** `super_admin_crm/` (React + TypeScript + Vite)  
**Backend API & Real-Time Stream:** `demo_backend/` (`/api/...`, `/api/v1/...`, SSE `/api/events/stream`)  
**Design System:** Light-only Warm Sand (`#F2ECE1` base, `#F7F3EB` raised, `#E8E0D1` inset) & Deep Slate-Teal (`#3B595C`), `JetBrains Mono` typography, `tabular-nums` financial formatting.

This document provides a complete, code-verified UI and functional audit of every shell component, page, drawer, and modal in `super_admin_crm/`, answering four core questions for each:
1. **What is displayed?** — Information and data fields.
2. **How is it displayed?** — Tables, cards, forms, charts, drawers, and modals.
3. **What can the user do?** — Buttons, actions, filters, and workflows.
4. **Why is it there?** — Business purpose and operational value.

---

## 0. Global Shell & Shared Navigation (`src/App.tsx`)

### 1. What is displayed?
- **Sidebar Brand Lockup:** Circular `mi_logo.png`, title `M. I. Traders`, subtitle `GLOBAL CONTROL`.
- **Collapsible Navigation Groups (5 groups, 12 routes):**
  - **Overview:** `Global Dashboard`
  - **Orders & Fulfilment:** `All Bookings` (live count badge), `Stock Alerts` (urgent low-stock count badge), `Cancellations` (urgent cancellation request count badge)
  - **Warehouse & Catalogue:** `Godowns & Pincodes`, `Inventory & Transfers`, `Catalogue, Units & Rates`, `Delivery Rules`
  - **Customers & Support:** `All Customers`, `Complaints` (urgent unresolved count badge)
  - **Governance:** `Admin Accounts`, `Global Audit Logs`
- **Sidebar Footer:** Quick Godown Switcher (`All Godowns`, `Kolkata Central`, `Howrah Hub`, `North 24 Parganas`) and `Logout` button.
- **Top Utility Bar:**
  - Left: Dynamic breadcrumb (`CRM / <Group> / <Page>`) and Live SSE Sync pill (`Global Live Sync` or `Reconnecting...` with timestamp tooltip).
  - Right: `Quick Search (Ctrl+K)` trigger, Notification Bell with unread dot, and Super Admin Profile Chip (`user.name` + `SUPER ADMIN` badge).
- **Overlays:** Live Activity & Alerts drawer (`recentEvents`), Global Quick Search modal (`Ctrl+K`), and Logout Confirmation modal.

### 2. How is it displayed?
- Fixed left collapsible rail (`aside.sidebar`) + sticky top bar (`header.topbar`) + scrollable main content area (`main.main-scroll`).
- Slide-over drawer for notifications (`drawer-backdrop`) and centered modals (`modal-backdrop`) for Quick Search and Logout.

### 3. What can the user do?
- Expand/collapse navigation groups and switch between all 12 CRM views.
- Filter the Dashboard globally by godown via the sidebar switcher.
- Click the Live Sync pill to force-refresh data (`refreshSignal`) and badge counts.
- Press `Ctrl+K` (or `Cmd+K`) or click **Quick Search** to search bookings by booking #, shop name, or phone and jump to `All Bookings`.
- Open the Notification Bell drawer to inspect recent audit events and jump directly to `All Bookings` or `Global Audit Logs`.
- Click the Profile Chip to jump to `Admin Accounts`, or click **Logout** (with confirmation modal).

### 4. Why is it there?
- Provides persistent multi-godown situational awareness, real-time SSE synchronization across 11 event types (`BOOKING_CREATED`, `STOCK_UPDATED`, `RATE_UPDATED`, `COMPLAINT_UPDATED`, etc.), and sub-second navigation for Super Admins overseeing all 3 hubs.

---

## 1. Login Page (`src/pages/LoginPage.tsx`)

### 1. What is displayed?
- Brand emblem (`mi_logo.png`), title `M. I. Traders — Super Admin CRM`, and subtitle explaining global scope across Kolkata Central, Howrah Hub, and North 24 Parganas.
- Input fields: `Super Admin Phone` (`e.g. 9999900000`) and `Password`.
- Inline error banner when authentication fails.
- Demo helper button (`Fill Demo Super Admin (9999900000)`).

### 2. How is it displayed?
- Centered single card (`login-card`) over a full-viewport background (`login-page`).

### 3. What can the user do?
- Enter credentials or click the 1-click demo autofill button, then submit `Sign In to Global CRM` (`POST /api/v1/auth/login`).
- On success, `crm_token` is persisted to `localStorage` and `App.tsx` verifies `role === 'SUPER_ADMIN'` via `/api/v1/auth/me`.

### 4. Why is it there?
- Gates global configuration, pricing, user management, and financial audit controls strictly behind `SUPER_ADMIN` authentication.

---

## 2. Global Dashboard (`src/pages/GlobalDashboardPage.tsx` — route `dashboard`)

### 1. What is displayed?
- **Header:** Active godown scope (or `All 3 Godowns`), total bookings count, and active date period (`ALL`, `TODAY`, `7D`, `30D`).
- **Zone 2 — 5 Interactive KPI Cards:**
  1. `Total Customers` (registered B2B shops)
  2. `Total Bookings` (active + delivered breakdown)
  3. `Pending Review` (bookings awaiting godown admin approval)
  4. `Inventory Value` (total ₹ value across enabled godown SKUs)
  5. `Low Stock Alerts` (SKUs requiring replenishment)
- **Zone 3 — 3 Analytical Cards:**
  - **Hub Share Breakdown:** SVG donut ring chart + legend showing booking value (`₹`) and `%` share for Kolkata Central, Howrah Hub, and North 24 Parganas.
  - **Booking Volume Trend:** Vertical bar chart toggleable between `₹ Value` and `Orders` count by day, with hover tooltips.
  - **Triage Queue & SLA:** SLA compliance percentage badge (`(total - rejected) / total`) + 4 live queue counters (`Pending Approvals`, `Low Stock SKUs`, `Cancellation Requests`, `Review Complaints`).
- **Unified Filter Bar:** Text search (`booking #`, `shop`, `godown`), Location dropdown, Quick Period pills, and active chart/KPI filter clear button.
- **Zone 4 — Interactive Ledgers:**
  - **Location Performance Comparison:** Table with Location, Status (`Active`/`Inactive`), Total Bookings, Pending, Accepted, Rejected, Active Value (`₹`).
  - **Recent Global Bookings:** Table with Booking #, Godown, Shop/Buyer, Weight (`kg`), Total (`₹`), Status pill.
- **Drawers/Modals:** Low-Stock Restock Drawer, Quick Actions Modal, and Booking Inspect Drawer.

### 2. How is it displayed?
- Standardized 4-Zone Enterprise Blueprint (`ZoneHeader`, `.kpi-grid-5`, `.charts-grid-3` with SVG donut & flex bar chart, `.filter-card`, and `LedgerCard` tables).

### 3. What can the user do?
- **Cross-filter:** Click KPI cards (`Pending Review`, `Total Bookings`), donut slices/legend rows (scopes to godown), or trend bars (scopes to a single day).
- **Restock:** Click `Low Stock Alerts` or triage `Low Stock SKUs` to open the Low-Stock Restock Drawer and perform 1-click `+25 units` replenishment (`adjustInventory`).
- **Navigate & Triage:** Jump directly to `customers`, `inventory`, `cancellations`, `complaints`, `catalog`, `delivery`, or `bookings`.
- **Inspect & Export:** Click any recent booking row to inspect summary details, or click `Export CSV` to download `global-bookings-overview.csv`.

### 4. Why is it there?
- Gives executive oversight across all hubs in one screen, turning passive metrics into immediate restocking, approval triage, and hub-level drill-downs.

---

## 3. All Bookings & Cancellation Requests (`GlobalBookingsPage` in `src/pages/GlobalBookingsCustomersPage.tsx` — routes `bookings` & `cancellations`)

### 1. What is displayed?
- **4 KPI Cards:** `Matching Bookings`, `Pending Approval`, `Active Fulfilment`, `Booking Value (₹)`.
- **Filter Controls:** Search (`booking #`, `shop`, `phone`), Godown dropdown, Status dropdown (`PENDING`, `ACCEPTED`, `PREPARING`, `OUT_FOR_DELIVERY`, `DELIVERED`, `CANCELLATION_REQUESTED`, `REJECTED`, `CANCELLED`), and Quick Period pills. (`cancellations` pre-selects `CANCELLATION_REQUESTED`).
- **Bookings Ledger Table:** `Booking #`, `Godown`, `Customer (Name & Phone)`, `Weight (kg)`, `Subtotal (₹)`, `Delivery (₹)`, `Grand Total (₹)`, `Status` pill, and row action buttons.
- **Booking Inspect Drawer:** Header with booking number, status pill, `Bill PDF` & `KOT Print` buttons; Summary card (`Godown`, `Customer`, `Address`, `Grand Total`, `Delivery Charge`); `Snapshot Line Items` table (`Product`, `Qty + Base Qty`, `Rate`, `Total`); and `Authorized Super Admin Override` panel.

### 2. How is it displayed?
- 4-Zone layout with `.kpi-grid-4`, `.filter-card`, `LedgerCard` table, and a right-side slide-over `.drawer`.

### 3. What can the user do?
- Filter bookings by text, godown, status, and date period; export matching rows to `global-bookings.csv`.
- Print/download A4 operational **Bill PDF** (`printOperationalBill`) or warehouse **KOT Print** (`printPickTicketKot`) directly from table rows or the drawer via `/api/admin/invoices/:bookingId`.
- Inspect frozen booking snapshots and perform an **Authorized Super Admin Override** (`ACCEPTED`, `REJECTED`, or `CANCELLED`) with a mandatory audit reason (min 3 chars).

### 4. Why is it there?
- Centralizes order fulfilment auditing, document printing (Bill/KOT), and exception resolution (cancellations/overrides) across all 3 godowns.

---

## 4. Godowns & Pincodes (`LocationsPage` in `src/pages/LocationsAdminsPage.tsx` — route `locations`)

### 1. What is displayed?
- **Branch → Multi-Godown Hierarchy Card:** Form to create branches (`code`, `name`, `address`, `city`, `pincode`) + cards listing existing branches and their assigned godowns.
- **Godown Cards (per location):** Godown name, address, `Active`/`Inactive` pill, `Total Bookings`, `Inventory Value (₹)`, `Serviceable Pincodes`, `Assigned Admin(s)` (`Name (Phone)`), current parent `Branch` selector, and status toggle.
- **Add Serviceable Pincode Card:** Form for `6-digit Pincode`, `Delivery Area Name`, `Godown`, and `Area Extra ₹`.

### 2. How is it displayed?
- Card grid layout with inline forms (`.toolbar`) and per-godown status cards.

### 3. What can the user do?
- Create new branches (`POST /api/v1/super-admin/branches`).
- Assign or reassign any godown to a parent branch (`assignLocationBranch`).
- Activate or deactivate a godown (`setLocationStatus`).
- Map new delivery pincodes with optional area surcharge (`addPincode`) to a godown.

### 4. Why is it there?
- Controls physical warehouse topology (Branch → 2–3 Godowns), serviceability boundaries (pincode-to-godown auto-resolution for customers), and hub availability.

---

## 5. Inventory, Stock Alerts & Transfers (`GlobalInventoryPage` in `src/pages/GlobalInventoryCatalogPage.tsx` — routes `inventory` & `stock_conflicts`)

### 1. What is displayed?
- **Inter-Godown Stock Transfer Card:** `From Godown`, `To Godown`, `Product ID`, `Qty`, and `Reason`.
- **Inventory Toolbar:** Godown selector (`Kolkata Central`, `Howrah Hub`, `North 24 Parganas`), search input, `Low Stock Only` checkbox, and `+ Add Product` CTA.
- **Inventory Table:** `SKU`, `Product`, `Sales Unit (with base conversion)`, `Rate (₹)`, `Available` (highlighted in red pill when `isLowStock`), `Reserved`, and `Adjust` button.
- **Add Product Drawer (`AddProductDrawer.tsx`):** 3-section form:
  - *Section A (Product Identity):* `Product Name *`, `SKU Code *`, `Product Image Preset`, `Category *` (or create new category).
  - *Section B (Wholesale Pricing & Pack Rules):* `Type of Unit *` dropdown (`Bag`, `Box`, `Carton`, `Crate`, `Tin`, `Bottle`, `Packet`, `Sack`), `Weight / Vol. Unit` (`kg`/`L`), `Size per Unit *`, `Wholesale Price (₹ / unit) *`, `Min. Order Qty (MOQ) *`, plus live unit-rate breakdown banner.
  - *Section C (Godown / Opening Stock):* Per-hub checkboxes (`KOL`, `HWH`, `N24`) with `Opening Stock` and `Low-Stock Alert Qty` inputs + live Opening Stock Value banner.

### 2. How is it displayed?
- Top transfer form card + toolbar + full-width data table + slide-over `AddProductDrawer`.

### 3. What can the user do?
- Execute atomic inter-godown stock transfers (`transferStock`).
- Filter stock by godown, search term, or low-stock status.
- Adjust stock quantity (`adjustInventory`) via prompt with mandatory audit reason.
- Create new godown-scoped products (`AddProductDrawer`) allocated to 1, 2, or all 3 hubs with opening stock and alert thresholds.

### 4. Why is it there?
- Prevents stockouts across hubs by enabling rapid stock rebalancing, manual cycle-count corrections, and multi-godown SKU onboarding.

---

## 6. Catalogue, Units & Rates (`GlobalCatalogPage` in `src/pages/GlobalInventoryCatalogPage.tsx` — route `catalog`)

### 1. What is displayed?
- **Header & Toolbar:** Godown selector, Search, `Category` filter, `Status` filter (`All`, `Enabled`, `Disabled`), `Sort by` (`SKU`, `Rate High→Low`, `Rate Low→High`, `Base Rate/kg`, `Product Name`), live counter (`Showing X of Y products`), `Export CSV`, and `+ Add Product`.
- **Catalogue Table:** `SKU`, `Product` (with variety), `Unit & Conversion`, `Rate / Unit (₹)`, `Rate / Base (₹/kg or ₹/L)`, `Assigned Hubs` (`All 3 Hubs ▾` expandable pill or individual hub chips + `+ Hub`), `Status` (`Enabled`/`Disabled`), and row actions (`Configure`, `Unit Rates`, `Disable`/`Enable`).
- **Rate & Conversion History Table:** Filterable audit table showing `Timestamp (IST)`, `SKU / Product`, `Godown`, `Field Changed`, `Old → New Value`, `Audit Reason`, and `Updated By`.
- **Configure Godown Product Drawer:** `Sales Unit *` dropdown, `Conversion Factor`, `Rate per Sales Unit (₹) *` with live `₹/baseUnit` & `% delta` preview banner, `Min Order Qty`, `Shipping Weight (kg)`, `Apply to all 3 godowns` toggle, `Assigned Hubs` checkboxes, and required `Audit Reason *` with quick-select suggestion chips.
- **Manage Unit Rates Drawer (`ManageUnitRatesDrawer.tsx`):** Lists existing POS/wholesale `item_rates` (`unit_type`, `is_loose`, `base_unit`, `conversion_factor`, `selling_price_paise`, `hsn_code`, `gst_rate_percent`) and provides a form to add/edit multi-unit rates per product.

### 2. How is it displayed?
- Multi-filter toolbar, interactive table with modified-row highlighting, audit history table below, and two slide-over drawers (`Configure Godown Product` and `Manage Unit Rates`).

### 3. What can the user do?
- Filter, sort, and export godown pricing catalogues to CSV.
- Edit a SKU's sales unit, conversion, shipping weight, and rate for one hub or broadcast across all 3 hubs with an audit trail.
- Toggle SKU visibility (`Enable`/`Disable`) per hub or assign an unassigned SKU to additional hubs.
- Configure multi-unit POS/wholesale rate slabs (`BAG`, `BOX`, `KG`, `G`, `LITER`, `ML`, `PIECE`, optional HSN/GST) via `ManageUnitRatesDrawer`.

### 4. Why is it there?
- Serves as the single pricing and pack-configuration control plane for both the B2B Customer App (`godown_products`) and the Multi-Branch Staff POS (`item_rates`).

---

## 7. Delivery Rules (`DeliveryRulesPage` in `src/pages/GlobalReportsAuditPage.tsx` — route `delivery`)

### 1. What is displayed?
- **Table:** `Godown`, `Base Slab` (`₹X up to Y kg`), `Additional Slab` (`+₹X / Y kg`), `Min Charge (₹)`, `Free Threshold (₹ or None)`, `Status` (`Active`/`Disabled`), `Action`.
- **Edit Delivery Rule Drawer:** Numeric inputs for `Base Weight Slab (kg)`, `Base Delivery Charge (₹)`, `Additional Slab Weight (kg)`, `Additional Slab Charge (₹)`, `Minimum Delivery Charge (₹)`, `Free Delivery Threshold (₹)`, and `Rule Active` checkbox.

### 2. How is it displayed?
- Single table card + slide-over edit drawer.

### 3. What can the user do?
- Inspect weight-slab delivery pricing for every godown and update slabs, minimum charges, free-delivery thresholds, or active status (`PUT /api/v1/super-admin/delivery-rules/:locationId`).

### 4. Why is it there?
- Ensures transport/delivery charges scale dynamically with order shipping weight per hub without code deployments.

---

## 8. All Customers (`GlobalCustomersPage` in `src/pages/GlobalBookingsCustomersPage.tsx` — route `customers`)

### 1. What is displayed?
- **4 KPI Cards:** `Registered Customers`, `Customers with Orders`, `Total Orders Placed`, `Lifetime Procurement (₹)`.
- **Customers Ledger Table:** `Shop / Name`, `Phone`, `Billing` (`DAILY` / `MONTHLY` pill), `GSTIN`, `Bookings` count, `Total Volume (₹)`, and `Action` (`View Profile` + `⋯` portal menu).
- **Customer Detail Drawer (`View Profile`):**
  - Header with Shop Name, Phone, `Reset Password`, `Delete`, and `Close`.
  - **Billing Cycle & Credit Limit Card:** `Customer Billing Type` (`DAILY` / `MONTHLY`), `Credit Limit (₹)`, and `Save Billing Settings` button (`PATCH /api/v1/super-admin/customers/:id/billing`).
  - Historical **Bookings List** (`Booking #`, `Godown`, `Status`, `Total`, `Item count`).
- **Modals/Menus:** Smart-flipping `⋯` Portal Menu (`Reset / Set Password`, `Delete Account`), Password Reset Modal (with `Generate Temp Password`, required audit reason, and `Copy Temp Password`), and Delete Account Confirmation Modal (requires typing `DELETE` or shop name + audit reason; explains soft-delete/archive when bookings exist).

### 2. How is it displayed?
- 4-Zone layout with KPIs, search bar, ledger table, `ReactDOM.createPortal` action menu, profile drawer, and confirmation modals.

### 3. What can the user do?
- Search customers, export `registered-customers.csv`, and inspect customer order history.
- Switch a customer between `DAILY` (cash/walk-in) and `MONTHLY` (credit ledger) billing cycles and set a credit limit.
- Reset a customer's password with a generated temporary password and audit reason.
- Archive (soft-delete) customers with order history or hard-delete customers with zero bookings.

### 4. Why is it there?
- Manages B2B buyer accounts, credit-ledger eligibility (`DAILY` vs `MONTHLY`), password support, and safe account lifecycle governance.

---

## 9. Complaints Oversight (`ComplaintsOversightPage` in `src/pages/GlobalReportsAuditPage.tsx` — route `complaints`)

### 1. What is displayed?
- **Filters:** Search (`booking #`, `customer`, `issue`), Godown selector, Status selector (`Open`, `In Review`, `Escalated`, `Resolved`), and `Escalated Only` toggle button.
- **Complaints Table:** `Booking #`, `Godown`, `Customer`, `Category` (`Shortage`, `Damaged Goods`, `Incorrect Items`, `Other`), `Latest Message`, `Status` badge, and actions (`Thread (N)`, `Resolve`).
- **Complaint Thread Drawer:** Two-way chronological chat bubbles (Customer vs Hub Admin vs Super Admin with IST timestamps and status-change tags), quick status buttons (`Mark In Review`, `Mark Resolved`), and reply input.

### 2. How is it displayed?
- Toolbar + table + right-side slide-over chat drawer.

### 3. What can the user do?
- Filter complaints across all hubs or isolate escalated issues.
- Open any complaint thread, reply in real time as Super Admin (`sendComplaintMessage`), or update status (`IN_REVIEW`, `RESOLVED`) with notes (`updateComplaint`).

### 4. Why is it there?
- Provides an escalation path and two-way resolution channel when hub-level support needs Super Admin intervention.

---

## 10. Admin Accounts (`AdminsPage` in `src/pages/LocationsAdminsPage.tsx` — route `admins`)

### 1. What is displayed?
- **Create Location Admin Card:** Inputs for `Admin Name`, `10-digit Phone`, `Password`, and `Assigned Godown` (`Kolkata Central`, `Howrah Hub`, `North 24 Parganas`).
- **Admins Table:** `Name`, `Phone`, `Assigned Godown`, `Status` (`Active`/`Deactivated`), and `Actions` (`Deactivate`/`Activate`, `Reset Password`).

### 2. How is it displayed?
- Top creation form card + table card.

### 3. What can the user do?
- Provision new `LOCATION_ADMIN` accounts (`createAdmin`).
- Activate or deactivate existing Location Admins (`updateAdmin`).
- Reset an admin's password (`resetAdminPassword` via `window.prompt`).

### 4. Why is it there?
- Controls hub-scoped administrative access and enforces godown isolation by binding each Location Admin to a single warehouse.

---

## 11. Global Audit Logs (`GlobalAuditLogsPage` in `src/pages/GlobalReportsAuditPage.tsx` — route `audit`)

### 1. What is displayed?
- **Filters:** Godown dropdown and Action dropdown (`AUDIT_ACTION_OPTIONS`).
- **Audit Table:** `Timestamp` (IST formatted with full tooltip), `Actor`, `Role` (friendly label), `Godown`, `Action` (color-coded friendly badge), `Summary` (human-readable sentence + entity reference chip), and `Raw` (`Details ▾` toggle).
- **Expandable Raw JSON Row:** Pretty-printed JSON payload (`det.prettyRaw`) when `Details ▾` is clicked.

### 2. How is it displayed?
- Filter toolbar + ledger table with expandable `<pre>` detail rows using `shared/utils/auditFormatter.ts`.

### 3. What can the user do?
- Filter system-wide security and operational events by godown and action type, and expand raw JSON payloads for forensic inspection.

### 4. Why is it there?
- Ensures full accountability and non-repudiation across pricing edits, stock transfers, booking overrides, password resets, and account deletions.

---

## 12. Key Findings & Recommendations Before CRM Redesign

1. **Duplicate Route Destination (`stock_conflicts` vs `inventory`):** In `App.tsx`, both `Stock Alerts` and `Inventory & Transfers` render `<GlobalInventoryPage />` with `lowStockOnly` defaulting to `false`. Pre-enabling `lowStockOnly={true}` for `stock_conflicts` will make the sidebar alert route immediately actionable.
2. **Inconsistent Page Headers & Legacy Dialogs:** `GlobalDashboardPage`, `GlobalBookingsPage`, and `GlobalCustomersPage` use the 4-Zone `ZoneHeader` + `KpiCard` pattern, whereas `LocationsPage`, `AdminsPage`, `DeliveryRulesPage`, `ComplaintsOversightPage`, and `GlobalAuditLogsPage` still use plain `<h1>` headings. Additionally, `AdminsPage` and `ComplaintsOversightPage` still use `window.prompt` / `window.alert` for password resets and status notes, which should be replaced with styled modals/drawers matching `GlobalCustomersPage`.
3. **Staff (`STAFF`) & Branch Assignment Gap in `AdminsPage`:** While the backend supports `STAFF` accounts and `branch_id` scoping for the Staff POS (`staff_pos/`), `AdminsPage` currently only creates `LOCATION_ADMIN` users scoped to `locationId` without a role selector (`LOCATION_ADMIN` vs `STAFF`) or branch selector.
4. **Customer POS Ledger Visibility in `GlobalCustomersPage`:** `GlobalCustomersPage` displays online `bookings` and the `DAILY`/`MONTHLY` billing toggle inside the customer drawer, but does not yet show POS `invoices`, `currentDuePaise`, or installment history for that customer.



