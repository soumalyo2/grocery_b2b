PRAGMA foreign_keys = ON;

ALTER TABLE godown_products ADD COLUMN is_archived INTEGER NOT NULL DEFAULT 0;
ALTER TABLE godown_products ADD COLUMN deleted_at TEXT NULL;
ALTER TABLE godown_products ADD COLUMN deleted_by TEXT NULL REFERENCES users(id);

CREATE INDEX IF NOT EXISTS idx_gp_archived ON godown_products(location_id, is_archived);

CREATE TABLE IF NOT EXISTS import_batches (
  id TEXT PRIMARY KEY,
  batch_id TEXT NOT NULL UNIQUE,
  godown_id TEXT NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  mode TEXT NOT NULL CHECK(mode IN ('catalog_upsert', 'bulk_stock_in', 'set_physical_count')),
  filename TEXT NOT NULL,
  file_hash TEXT NOT NULL,
  idempotency_key TEXT UNIQUE,
  total_rows INTEGER NOT NULL DEFAULT 0,
  inserted_count INTEGER NOT NULL DEFAULT 0,
  updated_count INTEGER NOT NULL DEFAULT 0,
  failed_count INTEGER NOT NULL DEFAULT 0,
  uploaded_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_import_batches_godown ON import_batches(godown_id, created_at DESC);

CREATE TABLE IF NOT EXISTS stock_movements (
  id TEXT PRIMARY KEY,
  godown_id TEXT NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  sku TEXT NOT NULL,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  godown_product_id TEXT NOT NULL REFERENCES godown_products(id) ON DELETE CASCADE,
  ref_type TEXT NOT NULL CHECK(ref_type IN (
    'MANUAL_ADJUST',
    'GRN',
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
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_sm_godown_time ON stock_movements(godown_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_sm_sku ON stock_movements(sku);
CREATE INDEX IF NOT EXISTS idx_sm_ref ON stock_movements(ref_id);

CREATE TABLE IF NOT EXISTS inventory_batches (
  id TEXT PRIMARY KEY,
  godown_id TEXT NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  sku TEXT NOT NULL,
  batch_no TEXT NOT NULL,
  expiry_date TEXT NULL,
  qty INTEGER NOT NULL DEFAULT 0 CHECK(qty >= 0),
  note TEXT NULL,
  created_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_inv_batches_lookup ON inventory_batches(godown_id, sku, expiry_date);
