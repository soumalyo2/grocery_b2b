PRAGMA foreign_keys = ON;

CREATE TABLE IF NOT EXISTS migrations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL UNIQUE,
  applied_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS roles (
  code TEXT PRIMARY KEY,
  description TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS locations (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  code TEXT NOT NULL UNIQUE,
  address TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS users (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  role TEXT NOT NULL REFERENCES roles(code),
  location_id TEXT NULL REFERENCES locations(id),
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_users_role ON users(role);
CREATE INDEX IF NOT EXISTS idx_users_location ON users(location_id);

CREATE TABLE IF NOT EXISTS otp_challenges (
  id TEXT PRIMARY KEY,
  phone TEXT NOT NULL,
  otp_hash TEXT NOT NULL,
  attempts INTEGER NOT NULL DEFAULT 0,
  max_attempts INTEGER NOT NULL DEFAULT 5,
  is_used INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  last_sent_at TEXT NOT NULL DEFAULT (datetime('now')),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_otp_phone ON otp_challenges(phone, created_at);

CREATE TABLE IF NOT EXISTS admin_assignments (
  id TEXT PRIMARY KEY,
  admin_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  location_id TEXT NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  is_primary INTEGER NOT NULL DEFAULT 1,
  is_active INTEGER NOT NULL DEFAULT 1,
  assigned_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(admin_user_id, location_id)
);

CREATE TABLE IF NOT EXISTS customers (
  user_id TEXT PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  shop_name TEXT NOT NULL DEFAULT '',
  owner_name TEXT NOT NULL DEFAULT '',
  gstin TEXT NULL,
  default_location_id TEXT NULL REFERENCES locations(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS serviceable_pincodes (
  id TEXT PRIMARY KEY,
  pincode TEXT NOT NULL UNIQUE,
  area_name TEXT NOT NULL,
  location_id TEXT NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  extra_charge_paise INTEGER NOT NULL DEFAULT 0 CHECK(extra_charge_paise >= 0),
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS customer_addresses (
  id TEXT PRIMARY KEY,
  customer_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  address_line TEXT NOT NULL,
  area TEXT NOT NULL DEFAULT '',
  pincode TEXT NOT NULL,
  resolved_location_id TEXT NULL REFERENCES locations(id),
  is_default INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_jti TEXT NOT NULL UNIQUE,
  is_revoked INTEGER NOT NULL DEFAULT 0,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS categories (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL UNIQUE,
  slug TEXT NOT NULL UNIQUE,
  sort_order INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS products (
  id TEXT PRIMARY KEY,
  sku TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  variety TEXT NULL,
  category_id TEXT NOT NULL REFERENCES categories(id),
  base_unit TEXT NOT NULL CHECK(base_unit IN ('kg', 'L')),
  description TEXT NOT NULL DEFAULT '',
  image_key TEXT NOT NULL DEFAULT 'staples',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS godown_products (
  id TEXT PRIMARY KEY,
  location_id TEXT NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  sales_unit TEXT NOT NULL,
  base_unit TEXT NOT NULL CHECK(base_unit IN ('kg', 'L')),
  conversion_factor_millis INTEGER NOT NULL CHECK(conversion_factor_millis > 0),
  allow_fractional_sales_unit INTEGER NOT NULL DEFAULT 0,
  min_order_qty INTEGER NOT NULL DEFAULT 1 CHECK(min_order_qty > 0),
  max_order_qty INTEGER NOT NULL DEFAULT 500 CHECK(max_order_qty >= min_order_qty),
  shipping_weight_grams INTEGER NOT NULL CHECK(shipping_weight_grams >= 0),
  rate_paise INTEGER NOT NULL CHECK(rate_paise >= 0),
  is_enabled INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(location_id, product_id)
);

CREATE INDEX IF NOT EXISTS idx_gp_location ON godown_products(location_id);

CREATE TABLE IF NOT EXISTS rate_history (
  id TEXT PRIMARY KEY,
  godown_product_id TEXT NOT NULL REFERENCES godown_products(id) ON DELETE CASCADE,
  location_id TEXT NOT NULL REFERENCES locations(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  previous_rate_paise INTEGER NOT NULL,
  new_rate_paise INTEGER NOT NULL,
  previous_conversion_millis INTEGER NOT NULL,
  new_conversion_millis INTEGER NOT NULL,
  actor_id TEXT NOT NULL REFERENCES users(id),
  reason TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS inventory (
  id TEXT PRIMARY KEY,
  godown_product_id TEXT NOT NULL UNIQUE REFERENCES godown_products(id) ON DELETE CASCADE,
  location_id TEXT NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  product_id TEXT NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  available_qty INTEGER NOT NULL DEFAULT 0 CHECK(available_qty >= 0),
  reserved_qty INTEGER NOT NULL DEFAULT 0 CHECK(reserved_qty >= 0),
  low_stock_threshold INTEGER NOT NULL DEFAULT 15 CHECK(low_stock_threshold >= 0),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(location_id, product_id)
);

CREATE TABLE IF NOT EXISTS delivery_rules (
  id TEXT PRIMARY KEY,
  location_id TEXT NOT NULL UNIQUE REFERENCES locations(id) ON DELETE CASCADE,
  base_weight_grams INTEGER NOT NULL DEFAULT 50000 CHECK(base_weight_grams > 0),
  base_charge_paise INTEGER NOT NULL DEFAULT 15000 CHECK(base_charge_paise >= 0),
  additional_slab_grams INTEGER NOT NULL DEFAULT 25000 CHECK(additional_slab_grams > 0),
  additional_slab_charge_paise INTEGER NOT NULL DEFAULT 5000 CHECK(additional_slab_charge_paise >= 0),
  min_charge_paise INTEGER NOT NULL DEFAULT 10000 CHECK(min_charge_paise >= 0),
  free_delivery_threshold_paise INTEGER NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS delivery_slots (
  id TEXT PRIMARY KEY,
  location_id TEXT NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  label TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS vehicles (
  id TEXT PRIMARY KEY,
  location_id TEXT NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  vehicle_number TEXT NOT NULL UNIQUE,
  capacity_kg INTEGER NOT NULL DEFAULT 2000,
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS drivers (
  id TEXT PRIMARY KEY,
  location_id TEXT NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  phone TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS bookings (
  id TEXT PRIMARY KEY,
  booking_number TEXT NOT NULL UNIQUE,
  customer_id TEXT NOT NULL REFERENCES users(id),
  location_id TEXT NOT NULL REFERENCES locations(id),
  status TEXT NOT NULL CHECK(status IN (
    'PENDING', 'ACCEPTED', 'PREPARING', 'PACKED', 'VEHICLE_ASSIGNED',
    'OUT_FOR_DELIVERY', 'DELIVERED', 'REJECTED', 'CANCELLATION_REQUESTED', 'CANCELLED'
  )) DEFAULT 'PENDING',
  subtotal_paise INTEGER NOT NULL CHECK(subtotal_paise >= 0),
  delivery_charge_paise INTEGER NOT NULL CHECK(delivery_charge_paise >= 0),
  total_shipping_weight_grams INTEGER NOT NULL CHECK(total_shipping_weight_grams >= 0),
  grand_total_paise INTEGER NOT NULL CHECK(grand_total_paise >= 0),
  delivery_address_snapshot TEXT NULL,
  delivery_pincode TEXT NULL,
  customer_notes TEXT NULL,
  idempotency_key TEXT NULL UNIQUE,
  rejection_reason TEXT NULL,
  cancellation_reason TEXT NULL,
  vehicle_id TEXT NULL REFERENCES vehicles(id),
  driver_id TEXT NULL REFERENCES drivers(id),
  delivery_slot_id TEXT NULL REFERENCES delivery_slots(id),
  decided_by TEXT NULL REFERENCES users(id),
  decided_at TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_bookings_loc_status ON bookings(location_id, status);
CREATE INDEX IF NOT EXISTS idx_bookings_customer ON bookings(customer_id);

CREATE TABLE IF NOT EXISTS booking_items (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  godown_product_id TEXT NOT NULL REFERENCES godown_products(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  product_name_snapshot TEXT NOT NULL,
  sku TEXT NOT NULL,
  sales_unit_snapshot TEXT NOT NULL,
  base_unit_snapshot TEXT NOT NULL CHECK(base_unit_snapshot IN ('kg', 'L')),
  conversion_factor_millis_snapshot INTEGER NOT NULL,
  rate_paise_snapshot INTEGER NOT NULL,
  qty INTEGER NOT NULL CHECK(qty > 0),
  base_unit_qty_millis INTEGER NOT NULL CHECK(base_unit_qty_millis > 0),
  shipping_weight_grams INTEGER NOT NULL CHECK(shipping_weight_grams >= 0),
  line_total_paise INTEGER NOT NULL CHECK(line_total_paise >= 0)
);

CREATE TABLE IF NOT EXISTS booking_status_history (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  from_status TEXT NULL,
  to_status TEXT NOT NULL,
  actor_id TEXT NOT NULL REFERENCES users(id),
  actor_role TEXT NOT NULL,
  reason TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS stock_reservations (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  location_id TEXT NOT NULL REFERENCES locations(id),
  godown_product_id TEXT NOT NULL REFERENCES godown_products(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  qty INTEGER NOT NULL CHECK(qty > 0),
  status TEXT NOT NULL CHECK(status IN ('ACTIVE', 'RETAINED', 'RELEASED')) DEFAULT 'ACTIVE',
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now')),
  UNIQUE(booking_id, godown_product_id)
);

CREATE TABLE IF NOT EXISTS stock_ledger (
  id TEXT PRIMARY KEY,
  location_id TEXT NOT NULL REFERENCES locations(id),
  godown_product_id TEXT NOT NULL REFERENCES godown_products(id),
  product_id TEXT NOT NULL REFERENCES products(id),
  change_type TEXT NOT NULL CHECK(change_type IN ('SEED', 'RESERVE', 'RELEASE', 'ADJUSTMENT', 'TRANSFER_IN', 'TRANSFER_OUT')),
  delta_available_qty INTEGER NOT NULL,
  delta_reserved_qty INTEGER NOT NULL,
  after_available_qty INTEGER NOT NULL,
  after_reserved_qty INTEGER NOT NULL,
  reference_id TEXT NULL,
  reason TEXT NULL,
  actor_id TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS complaints (
  id TEXT PRIMARY KEY,
  booking_id TEXT NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  customer_id TEXT NOT NULL REFERENCES users(id),
  location_id TEXT NOT NULL REFERENCES locations(id),
  category TEXT NOT NULL CHECK(category IN ('SHORTAGE', 'DAMAGED_GOODS', 'INCORRECT_ITEMS', 'OTHER')),
  description TEXT NOT NULL,
  affected_quantity TEXT NULL,
  attachment_note TEXT NULL,
  status TEXT NOT NULL CHECK(status IN ('OPEN', 'IN_REVIEW', 'RESOLVED', 'ESCALATED')) DEFAULT 'OPEN',
  resolution_notes TEXT NULL,
  resolved_by TEXT NULL REFERENCES users(id),
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  user_id TEXT NULL REFERENCES users(id) ON DELETE CASCADE,
  location_id TEXT NULL REFERENCES locations(id) ON DELETE CASCADE,
  target_role TEXT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  is_read INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS audit_logs (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL REFERENCES users(id),
  actor_role TEXT NOT NULL,
  location_id TEXT NULL REFERENCES locations(id),
  action TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NULL,
  details TEXT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS app_settings (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);
