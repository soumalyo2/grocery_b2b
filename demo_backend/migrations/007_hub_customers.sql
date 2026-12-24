PRAGMA foreign_keys = ON;

ALTER TABLE customers ADD COLUMN customer_code TEXT NULL;
ALTER TABLE customers ADD COLUMN account_type TEXT NOT NULL DEFAULT 'REGULAR_B2B';
ALTER TABLE customers ADD COLUMN email TEXT NULL;
ALTER TABLE customers ADD COLUMN zone_route_id TEXT NULL REFERENCES serviceable_pincodes(id);
ALTER TABLE customers ADD COLUMN address TEXT NULL;
ALTER TABLE customers ADD COLUMN landmark TEXT NULL;
ALTER TABLE customers ADD COLUMN pincode TEXT NULL;
ALTER TABLE customers ADD COLUMN portal_login_enabled INTEGER NOT NULL DEFAULT 0;
ALTER TABLE customers ADD COLUMN must_change_password INTEGER NOT NULL DEFAULT 0;
ALTER TABLE customers ADD COLUMN is_archived INTEGER NOT NULL DEFAULT 0;
ALTER TABLE customers ADD COLUMN deleted_at TEXT NULL;
ALTER TABLE customers ADD COLUMN deleted_by TEXT NULL REFERENCES users(id);
ALTER TABLE customers ADD COLUMN created_by TEXT NULL REFERENCES users(id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_customers_code ON customers(customer_code);
CREATE INDEX IF NOT EXISTS idx_customers_hub_arch ON customers(default_location_id, is_archived);
CREATE INDEX IF NOT EXISTS idx_customers_zone ON customers(zone_route_id);

CREATE TABLE IF NOT EXISTS customer_due_ledger (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  godown_id TEXT NOT NULL REFERENCES locations(id),
  entry_type TEXT NOT NULL CHECK(entry_type IN (
    'OPENING_BALANCE',
    'ORDER_INVOICE',
    'PAYMENT_RECEIVED',
    'CREDIT_NOTE',
    'MANUAL_ADJUSTMENT',
    'REFUND'
  )),
  ref_type TEXT NULL,
  ref_id TEXT NULL,
  amount_signed_paise INTEGER NOT NULL,
  note TEXT NOT NULL,
  created_by TEXT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_cdl_customer_time ON customer_due_ledger(customer_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_cdl_godown ON customer_due_ledger(godown_id);

CREATE TABLE IF NOT EXISTS customer_audit_logs (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  godown_id TEXT NOT NULL REFERENCES locations(id),
  action TEXT NOT NULL CHECK(action IN (
    'CREATED',
    'UPDATED',
    'STATUS_CHANGED',
    'PASSWORD_RESET',
    'ARCHIVED',
    'RESTORED',
    'OPENING_BALANCE_ADDED',
    'CREDIT_LIMIT_UPDATED'
  )),
  before_json TEXT NULL,
  after_json TEXT NULL,
  reason TEXT NULL,
  performed_by TEXT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_cal_customer_time ON customer_audit_logs(customer_id, created_at DESC);

-- Ensure every CUSTOMER user has a customers row
INSERT OR IGNORE INTO customers (user_id, shop_name, owner_name, default_location_id)
SELECT u.id, u.name, u.name, COALESCE(u.location_id, (SELECT id FROM locations LIMIT 1))
FROM users u
WHERE u.role = 'CUSTOMER';

-- Backfill missing default_location_id from user's location or first invoice/booking
UPDATE customers
SET default_location_id = COALESCE(
  default_location_id,
  (SELECT location_id FROM users WHERE id = customers.user_id),
  (SELECT godown_id FROM invoices WHERE customer_id = customers.user_id ORDER BY created_at DESC LIMIT 1),
  (SELECT location_id FROM bookings WHERE customer_id = customers.user_id ORDER BY created_at DESC LIMIT 1),
  (SELECT id FROM locations WHERE code = 'N24' LIMIT 1),
  (SELECT id FROM locations LIMIT 1)
)
WHERE default_location_id IS NULL;

-- Backfill customer_code for existing customers
UPDATE customers
SET customer_code = (
  'CUST-' ||
  COALESCE((SELECT code FROM locations WHERE id = customers.default_location_id), 'HUB') ||
  '-' ||
  printf('%04d', rowid)
)
WHERE customer_code IS NULL;

-- Backfill ORDER_INVOICE entries from existing invoices
INSERT INTO customer_due_ledger (id, customer_id, godown_id, entry_type, ref_type, ref_id, amount_signed_paise, note, created_by, created_at)
SELECT
  'cdl-inv-' || i.id,
  i.customer_id,
  i.godown_id,
  'ORDER_INVOICE',
  'ORDER',
  i.invoice_number,
  i.total_amount_paise,
  'Order invoice ' || i.invoice_number,
  i.created_by,
  i.created_at
FROM invoices i
WHERE NOT EXISTS (SELECT 1 FROM customer_due_ledger WHERE id = 'cdl-inv-' || i.id);

-- Backfill PAYMENT_RECEIVED entries from paid amounts on existing invoices
INSERT INTO customer_due_ledger (id, customer_id, godown_id, entry_type, ref_type, ref_id, amount_signed_paise, note, created_by, created_at)
SELECT
  'cdl-pay-' || i.id,
  i.customer_id,
  i.godown_id,
  'PAYMENT_RECEIVED',
  'PAYMENT',
  i.invoice_number,
  -i.paid_amount_paise,
  'Payment on ' || i.invoice_number,
  i.created_by,
  i.created_at
FROM invoices i
WHERE i.paid_amount_paise > 0
  AND NOT EXISTS (SELECT 1 FROM customer_due_ledger WHERE id = 'cdl-pay-' || i.id);

-- Backfill any remaining pre-existing user.current_due_paise as OPENING_BALANCE
INSERT INTO customer_due_ledger (id, customer_id, godown_id, entry_type, ref_type, ref_id, amount_signed_paise, note, created_at)
SELECT
  'cdl-open-' || u.id,
  u.id,
  COALESCE(c.default_location_id, u.location_id, (SELECT id FROM locations LIMIT 1)),
  'OPENING_BALANCE',
  'OFFLINE_BILL',
  'LEGACY-' || substr(u.id, 1, 8),
  u.current_due_paise - COALESCE((SELECT SUM(amount_signed_paise) FROM customer_due_ledger WHERE customer_id = u.id), 0),
  'Legacy migrated opening balance',
  u.created_at
FROM users u
JOIN customers c ON c.user_id = u.id
WHERE u.role = 'CUSTOMER'
  AND (u.current_due_paise - COALESCE((SELECT SUM(amount_signed_paise) FROM customer_due_ledger WHERE customer_id = u.id), 0)) != 0
  AND NOT EXISTS (SELECT 1 FROM customer_due_ledger WHERE id = 'cdl-open-' || u.id);
