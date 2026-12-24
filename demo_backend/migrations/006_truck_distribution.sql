PRAGMA foreign_keys = ON;

INSERT OR IGNORE INTO roles (code, description)
VALUES ('GODOWN_STAFF', 'Godown warehouse unloading and receiving staff');

ALTER TABLE users ADD COLUMN staff_code TEXT NULL;
ALTER TABLE users ADD COLUMN last_active_at TEXT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS idx_users_staff_code ON users(staff_code);

ALTER TABLE inventory ADD COLUMN damaged_quarantine_qty INTEGER NOT NULL DEFAULT 0 CHECK(damaged_quarantine_qty >= 0);

ALTER TABLE inventory_batches ADD COLUMN grn_ref_id TEXT NULL;

CREATE TABLE IF NOT EXISTS stock_movements_v2 (
  id TEXT PRIMARY KEY,
  godown_id TEXT NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  sku TEXT NOT NULL,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  godown_product_id TEXT NOT NULL REFERENCES godown_products(id) ON DELETE CASCADE,
  ref_type TEXT NOT NULL CHECK(ref_type IN (
    'MANUAL_ADJUST',
    'GRN',
    'DIRECT_GRN',
    'TRUCK_GRN',
    'TRUCK_EXCESS_APPROVED',
    'TRUCK_DAMAGED_LOG',
    'QUARANTINE_OUT',
    'IMPORT_BATCH',
    'CLEAR_STOCK',
    'BULK_CLEAR',
    'ORDER_RESERVE',
    'ORDER_DISPATCH',
    'ORDER_CANCEL',
    'RETURN',
    'RATE_CHANGE',
    'PRODUCT_EDIT'
  )),
  ref_id TEXT NULL,
  change_qty INTEGER NOT NULL,
  before_qty INTEGER NOT NULL,
  after_qty INTEGER NOT NULL,
  reason TEXT NOT NULL,
  note TEXT NULL,
  batch_no TEXT NULL,
  expiry_date TEXT NULL,
  metadata_json TEXT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO stock_movements_v2 (
  id, godown_id, sku, product_id, godown_product_id, ref_type, ref_id,
  change_qty, before_qty, after_qty, reason, note, batch_no, expiry_date, created_by, created_at
)
SELECT
  id, godown_id, sku, product_id, godown_product_id, ref_type, ref_id,
  change_qty, before_qty, after_qty, reason, note, batch_no, expiry_date, created_by, created_at
FROM stock_movements;

DROP TABLE stock_movements;
ALTER TABLE stock_movements_v2 RENAME TO stock_movements;

CREATE INDEX IF NOT EXISTS idx_sm_godown_time ON stock_movements(godown_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sm_sku ON stock_movements(sku);
CREATE INDEX IF NOT EXISTS idx_sm_ref ON stock_movements(ref_id);

CREATE TABLE IF NOT EXISTS document_sequences (
  seq_key TEXT PRIMARY KEY,
  current_val INTEGER NOT NULL DEFAULT 0 CHECK(current_val >= 0),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS truck_loads (
  id TEXT PRIMARY KEY,
  truck_load_id TEXT NOT NULL UNIQUE,
  vehicle_no TEXT NOT NULL,
  driver_name TEXT NOT NULL,
  driver_phone TEXT NULL,
  supplier_id TEXT NULL,
  supplier_name TEXT NOT NULL,
  supplier_gstin TEXT NULL,
  supplier_invoice_no TEXT NULL,
  eway_bill_no TEXT NULL,
  invoice_photo_url TEXT NULL,
  expected_arrival_date TEXT NOT NULL,
  is_blind_count INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL CHECK(status IN (
    'DRAFT',
    'IN_TRANSIT',
    'PARTIALLY_RECEIVED',
    'DISCREPANCY',
    'REFUSED',
    'COMPLETED',
    'CANCELLED'
  )) DEFAULT 'DRAFT',
  notes TEXT NULL,
  dispatched_at TEXT NULL,
  completed_at TEXT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_truck_loads_status ON truck_loads(status, expected_arrival_date);

CREATE TABLE IF NOT EXISTS truck_load_items (
  id TEXT PRIMARY KEY,
  truck_load_id TEXT NOT NULL REFERENCES truck_loads(id) ON DELETE CASCADE,
  sku TEXT NOT NULL,
  product_name TEXT NOT NULL,
  hsn_code TEXT NULL,
  gst_rate REAL NULL,
  sales_unit TEXT NOT NULL,
  unit_weight_kg REAL NOT NULL DEFAULT 1,
  batch_no TEXT NOT NULL DEFAULT '',
  expiry_date TEXT NULL,
  expected_total_weight_kg REAL NULL,
  total_loaded_qty INTEGER NOT NULL CHECK(total_loaded_qty > 0),
  unit_cost REAL NULL,
  UNIQUE(truck_load_id, sku, batch_no)
);

CREATE INDEX IF NOT EXISTS idx_tli_truck ON truck_load_items(truck_load_id);

CREATE TABLE IF NOT EXISTS truck_allocations (
  id TEXT PRIMARY KEY,
  truck_load_id TEXT NOT NULL REFERENCES truck_loads(id) ON DELETE CASCADE,
  truck_load_item_id TEXT NOT NULL REFERENCES truck_load_items(id) ON DELETE CASCADE,
  godown_id TEXT NOT NULL REFERENCES locations(id),
  sku TEXT NOT NULL,
  stop_order INTEGER NOT NULL DEFAULT 1,
  planned_qty INTEGER NOT NULL CHECK(planned_qty >= 0),
  lead_staff_id TEXT NULL REFERENCES users(id),
  staff_good_qty INTEGER NULL,
  staff_damaged_qty INTEGER NULL,
  staff_note TEXT NULL,
  counted_by TEXT NULL REFERENCES users(id),
  counted_at TEXT NULL,
  approved_good_qty INTEGER NULL,
  approved_damaged_qty INTEGER NULL,
  admin_override_reason TEXT NULL,
  admin_note TEXT NULL,
  approved_by TEXT NULL REFERENCES users(id),
  received_at TEXT NULL,
  credited_good_qty INTEGER NOT NULL DEFAULT 0,
  shortage_qty INTEGER NOT NULL DEFAULT 0,
  excess_qty INTEGER NOT NULL DEFAULT 0,
  arrived_at TEXT NULL,
  arrived_by TEXT NULL REFERENCES users(id),
  unloading_started_at TEXT NULL,
  unloading_completed_at TEXT NULL,
  weighbridge_weight_kg REAL NULL,
  weight_variance_pct REAL NULL,
  status TEXT NOT NULL CHECK(status IN (
    'PLANNED',
    'IN_TRANSIT',
    'ARRIVED',
    'UNLOADING',
    'COUNTED_BY_STAFF',
    'RECOUNT_REQUESTED',
    'RECEIVED',
    'DISCREPANCY',
    'REFUSED',
    'CANCELLED'
  )) DEFAULT 'PLANNED',
  refusal_reason TEXT NULL,
  refused_by TEXT NULL REFERENCES users(id),
  refused_at TEXT NULL,
  return_doc_url TEXT NULL,
  stock_resolution_status TEXT NOT NULL CHECK(stock_resolution_status IN ('NONE', 'PENDING', 'STOCK_CLOSED')) DEFAULT 'NONE',
  stock_resolution_action TEXT NULL CHECK(stock_resolution_action IN (
    'REALLOCATED_FROM_STOP',
    'REVISED_MANIFEST',
    'QUARANTINE_RETAINED',
    'WRITE_OFF',
    'RETURNED_TO_SUPPLIER'
  )),
  financial_claim_status TEXT NOT NULL CHECK(financial_claim_status IN (
    'NOT_APPLICABLE',
    'CLAIM_OPEN',
    'PARTIALLY_SETTLED',
    'SETTLED',
    'WRITTEN_OFF'
  )) DEFAULT 'NOT_APPLICABLE',
  claim_type TEXT NULL CHECK(claim_type IN (
    'SUPPLIER_CREDIT_NOTE',
    'TRANSPORTER_CLAIM',
    'WRITE_OFF',
    'REJECTED_RETURN',
    'NONE'
  )),
  credit_note_no TEXT NULL,
  credit_amount REAL NULL,
  claim_ref_no TEXT NULL,
  claim_outcome TEXT NULL,
  claim_doc_url TEXT NULL,
  resolution_note TEXT NULL,
  resolved_by TEXT NULL REFERENCES users(id),
  resolved_at TEXT NULL,
  UNIQUE(truck_load_item_id, godown_id)
);

CREATE INDEX IF NOT EXISTS idx_ta_godown_status ON truck_allocations(godown_id, status);
CREATE INDEX IF NOT EXISTS idx_ta_staff_status ON truck_allocations(lead_staff_id, status);
CREATE INDEX IF NOT EXISTS idx_ta_sku_status ON truck_allocations(sku, status);

CREATE TABLE IF NOT EXISTS allocation_assignees (
  id TEXT PRIMARY KEY,
  allocation_id TEXT NOT NULL REFERENCES truck_allocations(id) ON DELETE CASCADE,
  user_id TEXT NOT NULL REFERENCES users(id),
  role_in_task TEXT NOT NULL CHECK(role_in_task IN ('LEAD', 'HELPER')),
  assigned_by TEXT NOT NULL REFERENCES users(id),
  assigned_at TEXT NOT NULL DEFAULT (datetime('now')),
  unassigned_at TEXT NULL,
  reassign_reason TEXT NULL
);

CREATE INDEX IF NOT EXISTS idx_aa_alloc ON allocation_assignees(allocation_id, unassigned_at);

CREATE TABLE IF NOT EXISTS count_revisions (
  id TEXT PRIMARY KEY,
  allocation_id TEXT NOT NULL REFERENCES truck_allocations(id) ON DELETE CASCADE,
  revision_no INTEGER NOT NULL,
  action TEXT NOT NULL CHECK(action IN ('SUBMITTED', 'RECOUNT_REQUESTED', 'VOIDED_FOR_REALLOCATION', 'ADMIN_EDITED')),
  good_qty INTEGER NOT NULL,
  damaged_qty INTEGER NOT NULL,
  weighbridge_weight_kg REAL NULL,
  note TEXT NULL,
  reason TEXT NULL,
  performed_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_cr_alloc ON count_revisions(allocation_id, revision_no);

CREATE TABLE IF NOT EXISTS grn_records (
  id TEXT PRIMARY KEY,
  grn_ref_id TEXT NOT NULL UNIQUE,
  allocation_id TEXT NOT NULL UNIQUE REFERENCES truck_allocations(id) ON DELETE CASCADE,
  approve_idempotency_key TEXT NOT NULL UNIQUE,
  truck_load_id TEXT NOT NULL REFERENCES truck_loads(id),
  godown_id TEXT NOT NULL REFERENCES locations(id),
  sku TEXT NOT NULL,
  batch_no TEXT NOT NULL DEFAULT '',
  expiry_date TEXT NULL,
  planned_qty INTEGER NOT NULL,
  approved_good_qty INTEGER NOT NULL,
  credited_good_qty INTEGER NOT NULL,
  damaged_qty INTEGER NOT NULL,
  shortage_qty INTEGER NOT NULL,
  excess_qty INTEGER NOT NULL,
  weighbridge_weight_kg REAL NULL,
  weight_variance_pct REAL NULL,
  approved_by TEXT NOT NULL REFERENCES users(id),
  approved_at TEXT NOT NULL DEFAULT (datetime('now')),
  pdf_url TEXT NULL
);

CREATE INDEX IF NOT EXISTS idx_grn_godown ON grn_records(godown_id, approved_at DESC);

CREATE TABLE IF NOT EXISTS media_attachments (
  id TEXT PRIMARY KEY,
  entity_type TEXT NOT NULL CHECK(entity_type IN (
    'TRUCK_INVOICE',
    'COUNT_EVIDENCE',
    'GRN_EVIDENCE',
    'REFUSAL_DOC',
    'CLAIM_DOC',
    'QUARANTINE_OUT_DOC'
  )),
  entity_id TEXT NOT NULL,
  godown_id TEXT NULL REFERENCES locations(id),
  storage_key TEXT NOT NULL,
  url TEXT NOT NULL,
  mime_type TEXT NOT NULL,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  uploaded_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_media_entity ON media_attachments(entity_type, entity_id);

CREATE TABLE IF NOT EXISTS truck_reallocation_logs (
  id TEXT PRIMARY KEY,
  truck_load_id TEXT NOT NULL REFERENCES truck_loads(id),
  truck_load_item_id TEXT NOT NULL REFERENCES truck_load_items(id),
  sku TEXT NOT NULL,
  from_godown_id TEXT NOT NULL REFERENCES locations(id),
  to_godown_id TEXT NOT NULL REFERENCES locations(id),
  moved_qty INTEGER NOT NULL CHECK(moved_qty > 0),
  reason TEXT NOT NULL,
  performed_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Seed dedicated Godown Staff users across hubs (never reusing Anirban Roy)
INSERT OR IGNORE INTO users (id, name, phone, password_hash, role, location_id, staff_code, is_active)
SELECT 'usr_gstaff_n24_1', 'Suman Das', '9100000001', '$2a$10$IbX3YX8R6KLczpkvIFM/auSpn1VhE/iMuDmer28qB8Vi0y5/wJ5tW', 'GODOWN_STAFF', id, 'STF-N24-001', 1
FROM locations WHERE code = 'N24';

INSERT OR IGNORE INTO users (id, name, phone, password_hash, role, location_id, staff_code, is_active)
SELECT 'usr_gstaff_kol_1', 'Raju Mondal', '9100000002', '$2a$10$IbX3YX8R6KLczpkvIFM/auSpn1VhE/iMuDmer28qB8Vi0y5/wJ5tW', 'GODOWN_STAFF', id, 'STF-KOL-001', 1
FROM locations WHERE code = 'KOL';

INSERT OR IGNORE INTO users (id, name, phone, password_hash, role, location_id, staff_code, is_active)
SELECT 'usr_gstaff_hwh_1', 'Bikash Saha', '9100000003', '$2a$10$IbX3YX8R6KLczpkvIFM/auSpn1VhE/iMuDmer28qB8Vi0y5/wJ5tW', 'GODOWN_STAFF', id, 'STF-HWH-001', 1
FROM locations WHERE code = 'HWH';
