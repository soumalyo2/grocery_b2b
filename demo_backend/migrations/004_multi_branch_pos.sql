PRAGMA foreign_keys = ON;

-- Register STAFF role for branch POS operations
INSERT OR IGNORE INTO roles (code, description)
VALUES ('STAFF', 'Branch POS staff scoped to assigned branch');

-- 1. Branches registry (one branch maps to 2-3 godowns/locations)
CREATE TABLE IF NOT EXISTS branches (
  id TEXT PRIMARY KEY,
  code TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  address TEXT NOT NULL,
  city TEXT NOT NULL,
  pincode TEXT NOT NULL,
  gstin TEXT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 2. Extend locations (godowns) with branch_id
ALTER TABLE locations ADD COLUMN branch_id TEXT NULL REFERENCES branches(id);
CREATE INDEX IF NOT EXISTS idx_locations_branch ON locations(branch_id);

-- 3. Extend users with branch scoping & credit ledger fields
ALTER TABLE users ADD COLUMN branch_id TEXT NULL REFERENCES branches(id);
ALTER TABLE users ADD COLUMN customer_type TEXT NOT NULL DEFAULT 'DAILY' CHECK (customer_type IN ('DAILY', 'MONTHLY'));
ALTER TABLE users ADD COLUMN credit_limit_paise INTEGER NOT NULL DEFAULT 0 CHECK (credit_limit_paise >= 0);
ALTER TABLE users ADD COLUMN current_due_paise INTEGER NOT NULL DEFAULT 0 CHECK (current_due_paise >= 0);
CREATE INDEX IF NOT EXISTS idx_users_branch ON users(branch_id);

-- 4. Multi-unit & optional GST item_rates table
CREATE TABLE IF NOT EXISTS item_rates (
  id TEXT PRIMARY KEY,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  unit_type TEXT NOT NULL CHECK (unit_type IN ('BOX', 'BAG', 'KG', 'G', 'LITER', 'ML', 'PIECE')),
  is_loose INTEGER NOT NULL DEFAULT 0 CHECK (is_loose IN (0, 1)),
  base_unit TEXT NOT NULL CHECK (base_unit IN ('box', 'kg', 'liter')),
  conversion_factor REAL NOT NULL CHECK (conversion_factor > 0),
  selling_price_paise INTEGER NOT NULL CHECK (selling_price_paise >= 0),
  hsn_code TEXT NULL,
  gst_rate_percent REAL NOT NULL DEFAULT 0 CHECK (gst_rate_percent >= 0),
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(product_id, unit_type)
);

CREATE INDEX IF NOT EXISTS idx_item_rates_product ON item_rates(product_id);

-- 5. Unified invoices table (source of truth for billing & dues)
CREATE TABLE IF NOT EXISTS invoices (
  id TEXT PRIMARY KEY,
  invoice_number TEXT NOT NULL UNIQUE,
  branch_id TEXT NOT NULL REFERENCES branches(id),
  godown_id TEXT NOT NULL REFERENCES locations(id),
  customer_id TEXT NOT NULL REFERENCES users(id),
  created_by TEXT NOT NULL REFERENCES users(id),
  booking_id TEXT NULL REFERENCES bookings(id),
  order_type TEXT NOT NULL CHECK (order_type IN ('WALK_IN', 'DELIVERY', 'ADMIN_ASSISTED')),
  subtotal_paise INTEGER NOT NULL DEFAULT 0 CHECK (subtotal_paise >= 0),
  delivery_fee_paise INTEGER NOT NULL DEFAULT 0 CHECK (delivery_fee_paise >= 0),
  is_tax_enabled INTEGER NOT NULL DEFAULT 0 CHECK (is_tax_enabled IN (0, 1)),
  tax_amount_paise INTEGER NOT NULL DEFAULT 0 CHECK (tax_amount_paise >= 0),
  total_amount_paise INTEGER NOT NULL DEFAULT 0 CHECK (total_amount_paise >= 0),
  previous_due_paise INTEGER NOT NULL DEFAULT 0 CHECK (previous_due_paise >= 0),
  paid_amount_paise INTEGER NOT NULL DEFAULT 0 CHECK (paid_amount_paise >= 0),
  due_amount_paise INTEGER NOT NULL DEFAULT 0 CHECK (due_amount_paise >= 0),
  is_locked INTEGER NOT NULL DEFAULT 1 CHECK (is_locked IN (0, 1)),
  notes TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_invoices_customer ON invoices(customer_id);
CREATE INDEX IF NOT EXISTS idx_invoices_branch ON invoices(branch_id);

-- 6. Invoice line items
CREATE TABLE IF NOT EXISTS invoice_items (
  id TEXT PRIMARY KEY,
  invoice_id TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id),
  item_rate_id TEXT NULL REFERENCES item_rates(id),
  product_name TEXT NOT NULL,
  sku TEXT NOT NULL,
  unit_type TEXT NOT NULL,
  is_loose INTEGER NOT NULL DEFAULT 0 CHECK (is_loose IN (0, 1)),
  qty REAL NOT NULL CHECK (qty > 0),
  qty_in_base_unit REAL NOT NULL CHECK (qty_in_base_unit > 0),
  unit_price_paise INTEGER NOT NULL CHECK (unit_price_paise >= 0),
  gst_rate_percent REAL NOT NULL DEFAULT 0 CHECK (gst_rate_percent >= 0),
  tax_amount_paise INTEGER NOT NULL DEFAULT 0 CHECK (tax_amount_paise >= 0),
  line_total_paise INTEGER NOT NULL CHECK (line_total_paise >= 0)
);

CREATE INDEX IF NOT EXISTS idx_invoice_items_invoice ON invoice_items(invoice_id);

-- 7. Invoice payments (split payments + later due installments)
CREATE TABLE IF NOT EXISTS invoice_payments (
  id TEXT PRIMARY KEY,
  invoice_id TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  customer_id TEXT NOT NULL REFERENCES users(id),
  collected_by TEXT NOT NULL REFERENCES users(id),
  payment_mode TEXT NOT NULL CHECK (payment_mode IN ('CASH', 'UPI', 'BANK_TRANSFER', 'CREDIT_ADJUSTMENT')),
  amount_paise INTEGER NOT NULL CHECK (amount_paise > 0),
  is_due_collection INTEGER NOT NULL DEFAULT 0 CHECK (is_due_collection IN (0, 1)),
  reference_no TEXT NULL,
  notes TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_invoice_payments_invoice ON invoice_payments(invoice_id);

-- 8. Invoice returns (full & partial item returns with due-first policy)
CREATE TABLE IF NOT EXISTS invoice_returns (
  id TEXT PRIMARY KEY,
  invoice_id TEXT NOT NULL REFERENCES invoices(id) ON DELETE CASCADE,
  invoice_item_id TEXT NOT NULL REFERENCES invoice_items(id),
  godown_id TEXT NOT NULL REFERENCES locations(id),
  customer_id TEXT NOT NULL REFERENCES users(id),
  processed_by TEXT NOT NULL REFERENCES users(id),
  return_qty REAL NOT NULL CHECK (return_qty > 0),
  return_qty_base_unit REAL NOT NULL CHECK (return_qty_base_unit > 0),
  return_value_paise INTEGER NOT NULL CHECK (return_value_paise >= 0),
  due_deducted_paise INTEGER NOT NULL DEFAULT 0 CHECK (due_deducted_paise >= 0),
  refund_paise INTEGER NOT NULL DEFAULT 0 CHECK (refund_paise >= 0),
  refund_mode TEXT NULL CHECK (refund_mode IN ('CASH', 'UPI', 'STORE_CREDIT') OR refund_mode IS NULL),
  reason TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_invoice_returns_invoice ON invoice_returns(invoice_id);
