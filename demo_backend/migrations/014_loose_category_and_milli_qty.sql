-- 014_loose_category_and_milli_qty.sql
-- Additive migration for Dynamic Loose Category, Pack-to-Loose Pools & Milli-Unit Precision (SCALE = 1000)

-- 1. Seed the Loose category (idempotent)
INSERT OR IGNORE INTO categories (id, name, slug, sort_order)
VALUES ('cat_loose', 'Loose', 'loose', 6);

-- 2. Extend products with loose metadata & optional linked packaged SKU
ALTER TABLE products ADD COLUMN is_loose INTEGER NOT NULL DEFAULT 0;
ALTER TABLE products ADD COLUMN pack_label TEXT NULL;
ALTER TABLE products ADD COLUMN pack_size_milli INTEGER NULL;
ALTER TABLE products ADD COLUMN min_qty_milli INTEGER NOT NULL DEFAULT 250;
ALTER TABLE products ADD COLUMN qty_step_milli INTEGER NOT NULL DEFAULT 1;
ALTER TABLE products ADD COLUMN allow_custom_qty INTEGER NOT NULL DEFAULT 1;
ALTER TABLE products ADD COLUMN source_product_id TEXT NULL REFERENCES products(id);

-- 3. Extend inventory with milli-unit pool columns (authoritative when product.is_loose = 1)
-- Non-loose SKUs continue using integer available_qty / reserved_qty unchanged,
-- while *_qty_milli is backfilled to qty * 1000 for unified reporting.
ALTER TABLE inventory ADD COLUMN available_qty_milli INTEGER NOT NULL DEFAULT 0;
ALTER TABLE inventory ADD COLUMN reserved_qty_milli INTEGER NOT NULL DEFAULT 0;

UPDATE inventory
SET available_qty_milli = COALESCE(available_qty, 0) * 1000,
    reserved_qty_milli = COALESCE(reserved_qty, 0) * 1000
WHERE available_qty_milli = 0
  AND reserved_qty_milli = 0
  AND (available_qty != 0 OR reserved_qty != 0);

-- 4. Extend stock_ledger for milli-unit deltas and pack-break subtypes
ALTER TABLE stock_ledger ADD COLUMN qty_delta_milli INTEGER NULL;
ALTER TABLE stock_ledger ADD COLUMN after_available_qty_milli INTEGER NULL;
ALTER TABLE stock_ledger ADD COLUMN after_reserved_qty_milli INTEGER NULL;
ALTER TABLE stock_ledger ADD COLUMN ledger_subtype TEXT NULL;

-- 5. Extend booking_items, invoice_items & invoice_returns with milli-unit & price snapshots
ALTER TABLE booking_items ADD COLUMN qty_milli INTEGER NULL;
ALTER TABLE booking_items ADD COLUMN display_unit TEXT NULL;
ALTER TABLE booking_items ADD COLUMN is_loose_line INTEGER NOT NULL DEFAULT 0;
ALTER TABLE booking_items ADD COLUMN rate_per_base_unit_paise INTEGER NULL;

ALTER TABLE invoice_items ADD COLUMN qty_milli INTEGER NULL;
ALTER TABLE invoice_items ADD COLUMN display_unit TEXT NULL;
ALTER TABLE invoice_items ADD COLUMN is_loose_line INTEGER NOT NULL DEFAULT 0;
ALTER TABLE invoice_items ADD COLUMN rate_per_base_unit_paise INTEGER NULL;

ALTER TABLE invoice_returns ADD COLUMN return_qty_milli INTEGER NULL;
ALTER TABLE invoice_returns ADD COLUMN display_unit TEXT NULL;
