PRAGMA foreign_keys = ON;

ALTER TABLE users ADD COLUMN can_bill_pos INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN can_collect_due INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN can_receive_trucks INTEGER NOT NULL DEFAULT 0;

UPDATE users SET can_bill_pos = 1, can_collect_due = 1, can_receive_trucks = 0 WHERE role = 'STAFF';
UPDATE users SET can_bill_pos = 0, can_collect_due = 0, can_receive_trucks = 1 WHERE role = 'GODOWN_STAFF';
UPDATE users SET can_bill_pos = 1, can_collect_due = 1, can_receive_trucks = 1 WHERE role IN ('LOCATION_ADMIN', 'SUPER_ADMIN');

-- Reconcile INV-20261223-1057 (paid_amount_paise was 0 while due_amount_paise was 0)
UPDATE invoices
SET paid_amount_paise = total_amount_paise - due_amount_paise
WHERE invoice_number = 'INV-20261223-1057' AND paid_amount_paise = 0 AND due_amount_paise = 0;

-- Transactional Due Receipts & Split Payments
CREATE TABLE IF NOT EXISTS due_receipts (
  id TEXT PRIMARY KEY,
  receipt_no TEXT NOT NULL UNIQUE,
  idempotency_key TEXT NOT NULL UNIQUE,
  godown_id TEXT NOT NULL REFERENCES locations(id),
  customer_id TEXT NOT NULL REFERENCES users(id),
  allocation_mode TEXT NOT NULL CHECK(allocation_mode IN ('SPECIFIC', 'FIFO')),
  total_amount_paise INTEGER NOT NULL CHECK(total_amount_paise > 0),
  previous_due_paise INTEGER NOT NULL DEFAULT 0,
  remaining_due_paise INTEGER NOT NULL DEFAULT 0,
  note TEXT NULL,
  collected_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_due_receipts_godown_time ON due_receipts(godown_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_due_receipts_customer ON due_receipts(customer_id);

CREATE TABLE IF NOT EXISTS due_receipt_allocations (
  id TEXT PRIMARY KEY,
  receipt_id TEXT NOT NULL REFERENCES due_receipts(id) ON DELETE CASCADE,
  target_type TEXT NOT NULL CHECK(target_type IN ('INVOICE', 'OPENING_BALANCE')),
  invoice_id TEXT NULL REFERENCES invoices(id),
  ledger_entry_id TEXT NULL,
  ref_no TEXT NOT NULL,
  applied_amount_paise INTEGER NOT NULL CHECK(applied_amount_paise > 0)
);

CREATE INDEX IF NOT EXISTS idx_dra_receipt ON due_receipt_allocations(receipt_id);

CREATE TABLE IF NOT EXISTS due_receipt_payments (
  id TEXT PRIMARY KEY,
  receipt_id TEXT NOT NULL REFERENCES due_receipts(id) ON DELETE CASCADE,
  payment_mode TEXT NOT NULL CHECK(payment_mode IN ('CASH', 'UPI', 'BANK_TRANSFER', 'CHEQUE')),
  amount_paise INTEGER NOT NULL CHECK(amount_paise > 0),
  reference_no TEXT NULL
);

CREATE INDEX IF NOT EXISTS idx_drp_receipt ON due_receipt_payments(receipt_id);
