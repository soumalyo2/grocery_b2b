-- 015_warehouse_map_canvas.sql
-- Additive tables for Interactive Hub & Warehouse Stock Flow Canvas (super_admin_crm)

-- 1. Sub-warehouses / sheds belonging to hubs
CREATE TABLE IF NOT EXISTS warehouses (
  id TEXT PRIMARY KEY,
  code TEXT UNIQUE NOT NULL,
  hub_id TEXT NOT NULL REFERENCES locations(id),
  name TEXT NOT NULL,
  space_tag TEXT NULL,
  space_notes TEXT NULL,
  is_primary INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0, 1)),
  is_active INTEGER NOT NULL DEFAULT 1 CHECK (is_active IN (0, 1)),
  created_by TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_warehouses_hub_active ON warehouses(hub_id, is_active);

-- Safe backfill: 1 primary warehouse per active hub
INSERT OR IGNORE INTO warehouses (id, code, hub_id, name, space_tag, space_notes, is_primary, is_active, created_by)
SELECT
  'wh_' || LOWER(l.code) || '_01',
  'WH-' || UPPER(l.code) || '-01',
  l.id,
  l.name || ' Primary Shed',
  'Primary Shed',
  'Default hub primary storage shed',
  1,
  1,
  'system'
FROM locations l
WHERE l.is_active = 1;

-- 2. Current physical placement per warehouse x SKU (milli-units, SCALE = 1000)
CREATE TABLE IF NOT EXISTS warehouse_stock (
  id TEXT PRIMARY KEY,
  warehouse_id TEXT NOT NULL REFERENCES warehouses(id),
  hub_id TEXT NOT NULL REFERENCES locations(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  qty_milli INTEGER NOT NULL DEFAULT 0 CHECK (qty_milli >= 0),
  updated_by TEXT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(warehouse_id, product_id)
);

CREATE INDEX IF NOT EXISTS idx_warehouse_stock_hub_prod ON warehouse_stock(hub_id, product_id);

-- Safe backfill: copy each hub's available balance into its primary warehouse
INSERT OR IGNORE INTO warehouse_stock (id, warehouse_id, hub_id, product_id, qty_milli, updated_by)
SELECT
  'ws_' || LOWER(l.code) || '_' || i.product_id,
  'wh_' || LOWER(l.code) || '_01',
  i.location_id,
  i.product_id,
  CASE
    WHEN p.is_loose = 1 THEN COALESCE(i.available_qty_milli, i.available_qty * 1000)
    ELSE COALESCE(i.available_qty, 0) * 1000
  END,
  'system_backfill'
FROM inventory i
JOIN godown_products gp ON i.godown_product_id = gp.id
JOIN products p ON i.product_id = p.id
JOIN locations l ON i.location_id = l.id
WHERE l.is_active = 1
  AND gp.is_enabled = 1
  AND COALESCE(gp.is_archived, 0) = 0
  AND (
    CASE
      WHEN p.is_loose = 1 THEN COALESCE(i.available_qty_milli, i.available_qty * 1000)
      ELSE COALESCE(i.available_qty, 0) * 1000
    END
  ) > 0;

-- 3. Immutable per-warehouse dataflow log
CREATE TABLE IF NOT EXISTS warehouse_stock_ledger (
  id TEXT PRIMARY KEY,
  warehouse_id TEXT NOT NULL,
  hub_id TEXT NOT NULL,
  product_id TEXT NOT NULL,
  event_type TEXT NOT NULL CHECK (
    event_type IN (
      'ASSIGN_IN', 'QUICK_IN', 'QUICK_OUT',
      'SPLIT_IN', 'SPLIT_OUT', 'MOVE_IN', 'MOVE_OUT',
      'SALE_OUT', 'RETURN_IN', 'GRN_IN'
    )
  ),
  qty_delta_milli INTEGER NOT NULL,
  balance_after_milli INTEGER NOT NULL,
  ref_type TEXT NULL,
  ref_id TEXT NULL,
  note TEXT NULL,
  actor_id TEXT NULL,
  actor_name TEXT NULL,
  actor_code TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_wh_ledger_wh_created ON warehouse_stock_ledger(warehouse_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_wh_ledger_hub_created ON warehouse_stock_ledger(hub_id, created_at DESC);

-- 4. Persistent world-space canvas node coordinates
CREATE TABLE IF NOT EXISTS canvas_node_layouts (
  node_key TEXT PRIMARY KEY,
  x REAL NOT NULL,
  y REAL NOT NULL,
  updated_by TEXT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- 5. Draggable canvas sticky notes
CREATE TABLE IF NOT EXISTS canvas_notes (
  id TEXT PRIMARY KEY,
  hub_id TEXT NULL,
  text TEXT NOT NULL,
  color_tone TEXT NOT NULL DEFAULT 'ochre' CHECK (color_tone IN ('ochre', 'sage', 'steel', 'sand')),
  created_by TEXT NULL,
  created_by_name TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
