PRAGMA foreign_keys = ON;

-- Seller / Hub profile fields on locations (godowns)
ALTER TABLE locations ADD COLUMN legal_name TEXT NULL;
ALTER TABLE locations ADD COLUMN gstin TEXT NULL;
ALTER TABLE locations ADD COLUMN state TEXT NULL DEFAULT 'West Bengal';
ALTER TABLE locations ADD COLUMN city TEXT NULL;
ALTER TABLE locations ADD COLUMN phone TEXT NULL;
ALTER TABLE locations ADD COLUMN mobile TEXT NULL;
ALTER TABLE locations ADD COLUMN pincode TEXT NULL;

UPDATE locations SET city = 'Kolkata', pincode = '700001' WHERE id = 'loc_kolkata' AND city IS NULL;
UPDATE locations SET city = 'Howrah', pincode = '711101' WHERE id = 'loc_howrah' AND city IS NULL;
UPDATE locations SET city = 'Barasat', pincode = '700124' WHERE id = 'loc_n24p' AND city IS NULL;

-- Dispatch / e-Way Bill metadata on invoices
ALTER TABLE invoices ADD COLUMN eway_bill_no TEXT NULL;
ALTER TABLE invoices ADD COLUMN transport_mode TEXT NULL DEFAULT '1 - Road';
ALTER TABLE invoices ADD COLUMN supply_type TEXT NULL DEFAULT 'Outward-Supply';
ALTER TABLE invoices ADD COLUMN transaction_type TEXT NULL DEFAULT 'Regular';
ALTER TABLE invoices ADD COLUMN approx_distance_km INTEGER NULL;
ALTER TABLE invoices ADD COLUMN eway_generated_at TEXT NULL;
ALTER TABLE invoices ADD COLUMN eway_valid_upto TEXT NULL;
ALTER TABLE invoices ADD COLUMN transporter_id TEXT NULL;
ALTER TABLE invoices ADD COLUMN transporter_name TEXT NULL;
ALTER TABLE invoices ADD COLUMN transport_doc_no TEXT NULL;
ALTER TABLE invoices ADD COLUMN transport_doc_date TEXT NULL;
ALTER TABLE invoices ADD COLUMN vehicle_no TEXT NULL;
ALTER TABLE invoices ADD COLUMN cewb_no TEXT NULL;
ALTER TABLE invoices ADD COLUMN round_off_paise INTEGER NOT NULL DEFAULT 0;

-- Snapshot HSN code on invoice_items
ALTER TABLE invoice_items ADD COLUMN hsn_code TEXT NULL;

-- Dispatch / e-Way Bill metadata on bookings
ALTER TABLE bookings ADD COLUMN eway_bill_no TEXT NULL;
ALTER TABLE bookings ADD COLUMN transport_mode TEXT NULL DEFAULT '1 - Road';
ALTER TABLE bookings ADD COLUMN supply_type TEXT NULL DEFAULT 'Outward-Supply';
ALTER TABLE bookings ADD COLUMN transaction_type TEXT NULL DEFAULT 'Regular';
ALTER TABLE bookings ADD COLUMN approx_distance_km INTEGER NULL;
ALTER TABLE bookings ADD COLUMN eway_generated_at TEXT NULL;
ALTER TABLE bookings ADD COLUMN eway_valid_upto TEXT NULL;
ALTER TABLE bookings ADD COLUMN transporter_id TEXT NULL;
ALTER TABLE bookings ADD COLUMN transporter_name TEXT NULL;
ALTER TABLE bookings ADD COLUMN transport_doc_no TEXT NULL;
ALTER TABLE bookings ADD COLUMN transport_doc_date TEXT NULL;
ALTER TABLE bookings ADD COLUMN vehicle_no TEXT NULL;
ALTER TABLE bookings ADD COLUMN cewb_no TEXT NULL;
ALTER TABLE bookings ADD COLUMN round_off_paise INTEGER NOT NULL DEFAULT 0;
