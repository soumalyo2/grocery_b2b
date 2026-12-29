PRAGMA foreign_keys = ON;

ALTER TABLE users ADD COLUMN session_version INTEGER NOT NULL DEFAULT 1;
ALTER TABLE users ADD COLUMN last_login_at TEXT NULL;
ALTER TABLE users ADD COLUMN email TEXT NULL;

CREATE UNIQUE INDEX IF NOT EXISTS idx_users_staff_code_unique
  ON users(staff_code) WHERE staff_code IS NOT NULL;

-- Ensure GODOWN_STAFF can operate all staff_pos modules (POS Billing, Due Collection, Truck Receiving)
UPDATE users
SET can_bill_pos = 1, can_collect_due = 1, can_receive_trucks = 1
WHERE role = 'GODOWN_STAFF';

-- Backfill staff_code for any legacy STAFF user without one
UPDATE users
SET staff_code = 'STF-KOL-002', role = 'GODOWN_STAFF', can_bill_pos = 1, can_collect_due = 1, can_receive_trucks = 1
WHERE role = 'STAFF' AND staff_code IS NULL AND location_id = 'loc_kolkata';

-- Seed document_sequences for STF-{HUB} so new atomic codes start after existing seeded codes
INSERT INTO document_sequences (seq_key, current_val) VALUES ('STF-N24', 1) ON CONFLICT(seq_key) DO UPDATE SET current_val = MAX(current_val, 1);
INSERT INTO document_sequences (seq_key, current_val) VALUES ('STF-KOL', 2) ON CONFLICT(seq_key) DO UPDATE SET current_val = MAX(current_val, 2);
INSERT INTO document_sequences (seq_key, current_val) VALUES ('STF-HWH', 1) ON CONFLICT(seq_key) DO UPDATE SET current_val = MAX(current_val, 1);

-- Attribution columns for walk-in/POS invoices and customer due ledger
ALTER TABLE invoices ADD COLUMN created_by_user_id TEXT NULL;
ALTER TABLE invoices ADD COLUMN created_by_name TEXT NULL;
ALTER TABLE invoices ADD COLUMN created_by_code TEXT NULL;

ALTER TABLE customer_due_ledger ADD COLUMN created_by_user_id TEXT NULL;
ALTER TABLE customer_due_ledger ADD COLUMN created_by_name TEXT NULL;
ALTER TABLE customer_due_ledger ADD COLUMN created_by_code TEXT NULL;

-- Backfill attribution on existing invoices and ledger entries from users
UPDATE invoices
SET created_by_user_id = created_by,
    created_by_name = (SELECT name FROM users WHERE users.id = invoices.created_by),
    created_by_code = (SELECT staff_code FROM users WHERE users.id = invoices.created_by)
WHERE created_by_user_id IS NULL AND created_by IS NOT NULL;

UPDATE customer_due_ledger
SET created_by_user_id = created_by,
    created_by_name = (SELECT name FROM users WHERE users.id = customer_due_ledger.created_by),
    created_by_code = (SELECT staff_code FROM users WHERE users.id = customer_due_ledger.created_by)
WHERE created_by_user_id IS NULL AND created_by IS NOT NULL;
