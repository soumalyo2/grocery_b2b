import bcrypt from 'bcryptjs';
import { v4 as uuidv4 } from 'uuid';
import { getDb } from './db';
import { runMigrations } from './migrate';
import { DEMO_LOCATIONS } from '../../../shared/constants/locations';
import { DEMO_CATEGORIES, DEMO_PRODUCTS } from '../../../shared/constants/catalogue';

export function runSeed(): void {
  runMigrations();
  const db = getDb();

  const existing = db.prepare('SELECT COUNT(*) as cnt FROM locations').get() as { cnt: number };
  if (existing.cnt > 0) {
    console.log('[seed] Database already seeded. Skipping.');
    return;
  }

  db.transaction(() => {
    const insertRole = db.prepare('INSERT OR IGNORE INTO roles (code, description) VALUES (?, ?)');
    insertRole.run('CUSTOMER', 'B2B Retail Shop Owner');
    insertRole.run('LOCATION_ADMIN', 'Godown Location Admin');
    insertRole.run('SUPER_ADMIN', 'Global Super Admin');

    const insertLoc = db.prepare(
      'INSERT INTO locations (id, name, code, address, is_active) VALUES (?, ?, ?, ?, ?)'
    );
    for (const loc of DEMO_LOCATIONS) {
      insertLoc.run(loc.id, loc.name, loc.code, loc.address, loc.isActive ? 1 : 0);
    }

    const insertUser = db.prepare(
      'INSERT INTO users (id, name, phone, password_hash, role, location_id, is_active) VALUES (?, ?, ?, ?, ?, ?, 1)'
    );
    const insertAssignment = db.prepare(
      'INSERT INTO admin_assignments (id, admin_user_id, location_id, is_primary, is_active, assigned_by) VALUES (?, ?, ?, 1, 1, ?)'
    );

    const superAdminId = 'usr_super_admin';
    insertUser.run(
      superAdminId,
      'Arjun Chatterjee (Super Admin)',
      '9999900000',
      bcrypt.hashSync('SuperAdmin@123', 10),
      'SUPER_ADMIN',
      null
    );

    const admins = [
      { id: 'usr_admin_kolkata', name: 'Subhajit Sen (Kolkata Admin)', phone: '9000000001', pass: 'AdminKol@123', locationId: 'loc_kolkata' },
      { id: 'usr_admin_howrah', name: 'Ritam Bose (Howrah Admin)', phone: '9000000002', pass: 'AdminHwh@123', locationId: 'loc_howrah' },
      { id: 'usr_admin_n24p', name: 'Anirban Roy (North 24 Parganas Admin)', phone: '9000000003', pass: 'AdminN24@123', locationId: 'loc_n24p' },
    ];
    for (const adm of admins) {
      insertUser.run(adm.id, adm.name, adm.phone, bcrypt.hashSync(adm.pass, 10), 'LOCATION_ADMIN', adm.locationId);
      insertAssignment.run(uuidv4(), adm.id, adm.locationId, superAdminId);
    }

    // Serviceable Pincodes
    const pincodes = [
      { pin: '700001', area: 'Burrabazar / BBD Bagh', loc: 'loc_kolkata', extra: 0 },
      { pin: '700007', area: 'Posta Wholesale Market', loc: 'loc_kolkata', extra: 0 },
      { pin: '700012', area: 'Bowbazar / Central Ave', loc: 'loc_kolkata', extra: 2500 },
      { pin: '711101', area: 'Howrah Maidan / Kadamtala', loc: 'loc_howrah', extra: 0 },
      { pin: '711106', area: 'Salkia / Ghusuri', loc: 'loc_howrah', extra: 0 },
      { pin: '700124', area: 'Barasat Colony More', loc: 'loc_n24p', extra: 0 },
      { pin: '700126', area: 'Madhyamgram Chowmatha', loc: 'loc_n24p', extra: 3000 },
    ];
    const insertPin = db.prepare(
      'INSERT INTO serviceable_pincodes (id, pincode, area_name, location_id, extra_charge_paise, is_active) VALUES (?, ?, ?, ?, ?, 1)'
    );
    for (const p of pincodes) {
      insertPin.run(uuidv4(), p.pin, p.area, p.loc, p.extra);
    }

    // Godown Delivery Rules
    const insertRule = db.prepare(`
      INSERT INTO delivery_rules (
        id, location_id, base_weight_grams, base_charge_paise,
        additional_slab_grams, additional_slab_charge_paise, min_charge_paise, free_delivery_threshold_paise, is_active
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);
    insertRule.run('rule_kol', 'loc_kolkata', 100000, 15000, 50000, 4000, 12000, 5000000);
    insertRule.run('rule_hwh', 'loc_howrah', 100000, 14000, 50000, 3500, 10000, 4500000);
    insertRule.run('rule_n24', 'loc_n24p', 100000, 18000, 50000, 4500, 15000, 6000000);

    // Delivery Slots, Vehicles & Drivers per godown
    const insertSlot = db.prepare('INSERT INTO delivery_slots (id, location_id, label, is_active) VALUES (?, ?, ?, 1)');
    const insertVeh = db.prepare('INSERT INTO vehicles (id, location_id, vehicle_number, capacity_kg, is_active) VALUES (?, ?, ?, ?, 1)');
    const insertDrv = db.prepare('INSERT INTO drivers (id, location_id, name, phone, is_active) VALUES (?, ?, ?, ?, 1)');

    for (const loc of DEMO_LOCATIONS) {
      insertSlot.run(`slot_${loc.code}_am`, loc.id, 'Morning Dispatch (7:00 AM - 11:00 AM)');
      insertSlot.run(`slot_${loc.code}_pm`, loc.id, 'Afternoon Dispatch (2:00 PM - 6:00 PM)');
      insertVeh.run(`veh_${loc.code}_1`, loc.id, `WB-04-${loc.code}-101`, 2500);
      insertVeh.run(`veh_${loc.code}_2`, loc.id, `WB-04-${loc.code}-202`, 4000);
      insertDrv.run(`drv_${loc.code}_1`, loc.id, `Ramesh Mondal (${loc.code})`, '9830100001');
      insertDrv.run(`drv_${loc.code}_2`, loc.id, `Suresh Halder (${loc.code})`, '9830100002');
    }

    // Categories
    const insertCat = db.prepare('INSERT OR IGNORE INTO categories (id, name, slug, sort_order) VALUES (?, ?, ?, ?)');
    for (const cat of DEMO_CATEGORIES) {
      insertCat.run(cat.id, cat.name, cat.slug, cat.sortOrder);
    }

    // Products (61 exact records)
    const insertProd = db.prepare(`
      INSERT INTO products (id, sku, name, variety, category_id, base_unit, description, image_key, is_active)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1)
    `);
    for (const prod of DEMO_PRODUCTS) {
      insertProd.run(
        prod.id,
        prod.sku,
        prod.name,
        prod.variety,
        prod.categoryId,
        prod.baseUnit,
        prod.description,
        prod.imageKey
      );
    }

    // Godown-specific products & inventory
    const insertGp = db.prepare(`
      INSERT INTO godown_products (
        id, location_id, product_id, sales_unit, base_unit, conversion_factor_millis,
        allow_fractional_sales_unit, min_order_qty, max_order_qty, shipping_weight_grams, rate_paise, is_enabled
      ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, 500, ?, ?, ?)
    `);
    const insertInv = db.prepare(`
      INSERT INTO inventory (
        id, godown_product_id, location_id, product_id, available_qty, reserved_qty, low_stock_threshold
      ) VALUES (?, ?, ?, ?, ?, 0, ?)
    `);
    const insertLedger = db.prepare(`
      INSERT INTO stock_ledger (
        id, location_id, godown_product_id, product_id, change_type,
        delta_available_qty, delta_reserved_qty, after_available_qty, after_reserved_qty,
        reference_id, reason, actor_id
      ) VALUES (?, ?, ?, ?, 'SEED', ?, 0, ?, 0, NULL, 'Initial demo godown seed', ?)
    `);

    for (const loc of DEMO_LOCATIONS) {
      DEMO_PRODUCTS.forEach((prod, idx) => {
        const gpId = `gp_${loc.code.toLowerCase()}_${prod.id}`;
        // Slight godown-specific rate variation to demonstrate multi-godown pricing
        const rateDeltaPaise =
          loc.id === 'loc_howrah' ? -200 * (idx % 3) : loc.id === 'loc_n24p' ? 300 * (idx % 3) : 0;
        const ratePaise = Math.max(1000, prod.defaultRatePaise + rateDeltaPaise);

        // Example godown-specific unit difference: Howrah sells Lalbaba Miniket in 10kg Sacks
        const isHowrah10KgRice = loc.id === 'loc_howrah' && prod.id === 'prod_012';
        const factorMillis = isHowrah10KgRice ? 10000 : prod.defaultConversionFactorMillis;
        const finalRatePaise = isHowrah10KgRice ? Math.round((ratePaise * 10000) / prod.defaultConversionFactorMillis) : ratePaise;
        const shipWeight = isHowrah10KgRice ? 10150 : prod.defaultShippingWeightGrams;

        // Disable 1 product at North 24 Parganas to demonstrate godown-specific availability
        const isEnabled = !(loc.id === 'loc_n24p' && prod.id === 'prod_061');

        const isLowStock =
          (loc.id === 'loc_kolkata' && (idx === 5 || idx === 30)) ||
          (loc.id === 'loc_howrah' && (idx === 8 || idx === 55)) ||
          (loc.id === 'loc_n24p' && (idx === 9 || idx === 56));
        const stockQty = isLowStock
          ? Math.max(2, Math.floor(prod.lowStockThreshold * 0.5))
          : prod.defaultStockQty + (loc.id === 'loc_kolkata' ? 30 : 0);

        insertGp.run(
          gpId,
          loc.id,
          prod.id,
          prod.defaultSalesUnit,
          prod.baseUnit,
          factorMillis,
          prod.defaultMinOrderQty,
          shipWeight,
          finalRatePaise,
          isEnabled ? 1 : 0
        );
        insertInv.run(uuidv4(), gpId, loc.id, prod.id, stockQty, prod.lowStockThreshold);
        insertLedger.run(uuidv4(), loc.id, gpId, prod.id, stockQty, stockQty, superAdminId);
      });
    }

    db.prepare(`INSERT INTO app_settings (key, value) VALUES ('demo_otp_mode', 'ENABLED_123456')`).run();
  })();

  ensureDefaultBranchAndStaff();
  console.log(`[seed] Seeded ${DEMO_LOCATIONS.length} godowns, 61 products, godown rates/units, delivery rules & 4 admins.`);
}

function ensureDefaultBranchAndStaff(): void {
  const db = getDb();
  const branchId = 'branch_kol_main';
  db.prepare(`
    INSERT OR IGNORE INTO branches (id, code, name, address, city, pincode, gstin, is_active)
    VALUES (?, 'BR-KOL-01', 'Kolkata Main Branch', '42 Strand Road, Burrabazar', 'Kolkata', '700001', NULL, 1)
  `).run(branchId);

  db.prepare(`UPDATE locations SET branch_id = ? WHERE branch_id IS NULL`).run(branchId);

  const existingStaff = db
    .prepare(`SELECT id FROM users WHERE phone = '9000000010'`)
    .get() as { id: string } | undefined;

  if (!existingStaff) {
    const staffHash = bcrypt.hashSync('Staff@123', 10);
    db.prepare(`
      INSERT INTO users (id, name, phone, password_hash, role, location_id, branch_id, is_active)
      VALUES (?, 'Counter Staff (Kolkata)', '9000000010', ?, 'STAFF', 'loc_kolkata', ?, 1)
    `).run(uuidv4(), staffHash, branchId);
  }
}

if (require.main === module) {
  runSeed();
  ensureDefaultBranchAndStaff();
}
