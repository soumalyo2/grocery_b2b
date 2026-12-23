import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../database/db';
import { AppError } from './authService';
import { recordAudit } from './auditService';
import type { CustomerType, ItemRateBaseUnit, ItemRateUnitType, UserRole } from '../../../shared/types';

export function listBranches() {
  const db = getDb();
  const branches = db.prepare('SELECT * FROM branches ORDER BY created_at ASC').all() as any[];
  const locations = db.prepare('SELECT id, name, code, address, branch_id, is_active FROM locations ORDER BY name ASC').all() as any[];
  const staff = db
    .prepare(`SELECT id, name, phone, role, location_id, branch_id, is_active FROM users WHERE role IN ('STAFF', 'LOCATION_ADMIN') ORDER BY name ASC`)
    .all() as any[];

  return branches.map((b) => ({
    id: b.id,
    code: b.code,
    name: b.name,
    address: b.address,
    city: b.city,
    pincode: b.pincode,
    gstin: b.gstin ?? null,
    isActive: b.is_active === 1,
    createdAt: b.created_at,
    godowns: locations
      .filter((l) => l.branch_id === b.id)
      .map((l) => ({
        id: l.id,
        name: l.name,
        code: l.code,
        address: l.address,
        isActive: l.is_active === 1,
      })),
    staff: staff
      .filter((u) => u.branch_id === b.id)
      .map((u) => ({
        id: u.id,
        name: u.name,
        phone: u.phone,
        role: u.role,
        locationId: u.location_id,
        isActive: u.is_active === 1,
      })),
  }));
}

export function createBranch(
  input: {
    code: string;
    name: string;
    address: string;
    city: string;
    pincode: string;
    gstin?: string | null;
    isActive?: boolean;
  },
  actorId: string
) {
  const db = getDb();
  const code = input.code.trim().toUpperCase();
  const existing = db.prepare('SELECT id FROM branches WHERE code = ?').get(code);
  if (existing) throw new AppError(409, `Branch code ${code} already exists`);

  const id = uuidv4();
  db.prepare(`
    INSERT INTO branches (id, code, name, address, city, pincode, gstin, is_active)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    code,
    input.name.trim(),
    input.address.trim(),
    input.city.trim(),
    input.pincode.trim(),
    input.gstin?.trim() || null,
    input.isActive === false ? 0 : 1
  );

  recordAudit({
    actorId,
    actorRole: 'SUPER_ADMIN',
    action: 'BRANCH_CREATED',
    entityType: 'BRANCH',
    entityId: id,
    details: `Created branch ${input.name.trim()} (${code})`,
  });

  return listBranches().find((b) => b.id === id);
}

export function updateBranch(
  id: string,
  input: {
    code?: string;
    name?: string;
    address?: string;
    city?: string;
    pincode?: string;
    gstin?: string | null;
    isActive?: boolean;
  },
  actorId: string
) {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM branches WHERE id = ?').get(id) as any;
  if (!existing) throw new AppError(404, 'Branch not found');

  const nextCode = input.code ? input.code.trim().toUpperCase() : existing.code;
  db.prepare(`
    UPDATE branches
    SET code = ?, name = ?, address = ?, city = ?, pincode = ?, gstin = ?, is_active = ?
    WHERE id = ?
  `).run(
    nextCode,
    input.name?.trim() ?? existing.name,
    input.address?.trim() ?? existing.address,
    input.city?.trim() ?? existing.city,
    input.pincode?.trim() ?? existing.pincode,
    input.gstin !== undefined ? input.gstin?.trim() || null : existing.gstin,
    input.isActive !== undefined ? (input.isActive ? 1 : 0) : existing.is_active,
    id
  );

  recordAudit({
    actorId,
    actorRole: 'SUPER_ADMIN',
    action: 'BRANCH_UPDATED',
    entityType: 'BRANCH',
    entityId: id,
    details: `Updated branch ${input.name?.trim() ?? existing.name}`,
  });

  return listBranches().find((b) => b.id === id);
}

export function assignLocationToBranch(locationId: string, branchId: string | null, actorId: string) {
  const db = getDb();
  const loc = db.prepare('SELECT id, name FROM locations WHERE id = ?').get(locationId) as any;
  if (!loc) throw new AppError(404, 'Godown not found');

  if (branchId) {
    const br = db.prepare('SELECT id, name FROM branches WHERE id = ?').get(branchId) as any;
    if (!br) throw new AppError(404, 'Branch not found');
  }

  db.prepare(`UPDATE locations SET branch_id = ?, updated_at = datetime('now') WHERE id = ?`).run(
    branchId,
    locationId
  );

  recordAudit({
    actorId,
    actorRole: 'SUPER_ADMIN',
    locationId,
    action: 'GODOWN_BRANCH_ASSIGNED',
    entityType: 'LOCATION',
    entityId: locationId,
    details: branchId ? `Assigned ${loc.name} to branch ${branchId}` : `Unassigned ${loc.name} from branch`,
  });

  return db.prepare('SELECT * FROM locations WHERE id = ?').get(locationId);
}

export function assignUserBranch(userId: string, branchId: string | null, actorId: string) {
  const db = getDb();
  const user = db.prepare('SELECT id, name, role FROM users WHERE id = ?').get(userId) as any;
  if (!user) throw new AppError(404, 'User not found');

  if (branchId) {
    const br = db.prepare('SELECT id FROM branches WHERE id = ?').get(branchId);
    if (!br) throw new AppError(404, 'Branch not found');
  }

  db.prepare(`UPDATE users SET branch_id = ?, updated_at = datetime('now') WHERE id = ?`).run(
    branchId,
    userId
  );

  recordAudit({
    actorId,
    actorRole: 'SUPER_ADMIN',
    action: 'USER_BRANCH_ASSIGNED',
    entityType: 'USER',
    entityId: userId,
    details: `Assigned ${user.name} (${user.role}) to branch ${branchId ?? 'NONE'}`,
  });

  return db.prepare('SELECT id, name, phone, role, location_id, branch_id, is_active FROM users WHERE id = ?').get(userId);
}

function mapItemRate(r: any) {
  return {
    id: r.id,
    productId: r.product_id,
    productName: r.product_name ?? undefined,
    sku: r.sku ?? undefined,
    unitType: r.unit_type as ItemRateUnitType,
    isLoose: r.is_loose === 1,
    baseUnit: r.base_unit as ItemRateBaseUnit,
    conversionFactor: r.conversion_factor,
    sellingPricePaise: r.selling_price_paise,
    hsnCode: r.hsn_code ?? null,
    gstRatePercent: r.gst_rate_percent ?? 0,
    isActive: r.is_active === 1,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  };
}

export function listItemRates(productId?: string) {
  const db = getDb();
  const where = productId ? 'WHERE ir.product_id = ?' : '';
  const rows = db
    .prepare(`
      SELECT ir.*, p.name AS product_name, p.sku
      FROM item_rates ir
      JOIN products p ON p.id = ir.product_id
      ${where}
      ORDER BY p.name ASC, ir.unit_type ASC
    `)
    .all(...(productId ? [productId] : []));
  return rows.map(mapItemRate);
}

export function createItemRate(
  input: {
    productId: string;
    unitType: ItemRateUnitType;
    isLoose: boolean;
    baseUnit: ItemRateBaseUnit;
    conversionFactor: number;
    sellingPricePaise: number;
    hsnCode?: string | null;
    gstRatePercent?: number;
    isActive?: boolean;
  },
  actorId: string
) {
  const db = getDb();
  const prod = db.prepare('SELECT id, name, sku FROM products WHERE id = ?').get(input.productId) as any;
  if (!prod) throw new AppError(404, 'Product not found');

  const existing = db
    .prepare('SELECT id FROM item_rates WHERE product_id = ? AND unit_type = ?')
    .get(input.productId, input.unitType);
  if (existing) {
    throw new AppError(409, `${input.unitType} rate already exists for ${prod.sku}`);
  }

  const id = uuidv4();
  db.prepare(`
    INSERT INTO item_rates (
      id, product_id, unit_type, is_loose, base_unit, conversion_factor,
      selling_price_paise, hsn_code, gst_rate_percent, is_active
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id,
    input.productId,
    input.unitType,
    input.isLoose ? 1 : 0,
    input.baseUnit,
    input.conversionFactor,
    Math.round(input.sellingPricePaise),
    input.hsnCode?.trim() || null,
    input.gstRatePercent ?? 0,
    input.isActive === false ? 0 : 1
  );

  recordAudit({
    actorId,
    actorRole: 'SUPER_ADMIN',
    action: 'ITEM_RATE_CREATED',
    entityType: 'PRODUCT',
    entityId: input.productId,
    details: `Added ${input.unitType} rate for ${prod.sku}: ₹${(input.sellingPricePaise / 100).toFixed(2)}`,
  });

  const row = db
    .prepare(`SELECT ir.*, p.name AS product_name, p.sku FROM item_rates ir JOIN products p ON p.id = ir.product_id WHERE ir.id = ?`)
    .get(id);
  return mapItemRate(row);
}

export function updateItemRate(
  id: string,
  input: {
    unitType?: ItemRateUnitType;
    isLoose?: boolean;
    baseUnit?: ItemRateBaseUnit;
    conversionFactor?: number;
    sellingPricePaise?: number;
    hsnCode?: string | null;
    gstRatePercent?: number;
    isActive?: boolean;
  },
  actorId: string
) {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM item_rates WHERE id = ?').get(id) as any;
  if (!existing) throw new AppError(404, 'Item rate not found');

  db.prepare(`
    UPDATE item_rates
    SET unit_type = ?, is_loose = ?, base_unit = ?, conversion_factor = ?,
        selling_price_paise = ?, hsn_code = ?, gst_rate_percent = ?, is_active = ?,
        updated_at = datetime('now')
    WHERE id = ?
  `).run(
    input.unitType ?? existing.unit_type,
    input.isLoose !== undefined ? (input.isLoose ? 1 : 0) : existing.is_loose,
    input.baseUnit ?? existing.base_unit,
    input.conversionFactor ?? existing.conversion_factor,
    input.sellingPricePaise !== undefined ? Math.round(input.sellingPricePaise) : existing.selling_price_paise,
    input.hsnCode !== undefined ? input.hsnCode?.trim() || null : existing.hsn_code,
    input.gstRatePercent !== undefined ? input.gstRatePercent : existing.gst_rate_percent,
    input.isActive !== undefined ? (input.isActive ? 1 : 0) : existing.is_active,
    id
  );

  recordAudit({
    actorId,
    actorRole: 'SUPER_ADMIN',
    action: 'ITEM_RATE_UPDATED',
    entityType: 'PRODUCT',
    entityId: existing.product_id,
    details: `Updated ${input.unitType ?? existing.unit_type} rate`,
  });

  const row = db
    .prepare(`SELECT ir.*, p.name AS product_name, p.sku FROM item_rates ir JOIN products p ON p.id = ir.product_id WHERE ir.id = ?`)
    .get(id);
  return mapItemRate(row);
}

export function updateCustomerBillingCycle(
  customerId: string,
  input: { customerType?: CustomerType; creditLimitPaise?: number },
  actorId: string,
  actorRole: UserRole
) {
  const db = getDb();
  const user = db
    .prepare(`SELECT id, name, role, customer_type, credit_limit_paise, current_due_paise FROM users WHERE id = ? AND role = 'CUSTOMER'`)
    .get(customerId) as any;
  if (!user) throw new AppError(404, 'Customer not found');

  const nextType = input.customerType ?? user.customer_type;
  const nextLimit =
    input.creditLimitPaise !== undefined ? Math.max(0, Math.round(input.creditLimitPaise)) : user.credit_limit_paise;

  db.prepare(`
    UPDATE users
    SET customer_type = ?, credit_limit_paise = ?, updated_at = datetime('now')
    WHERE id = ?
  `).run(nextType, nextLimit, customerId);

  recordAudit({
    actorId,
    actorRole,
    action: 'CUSTOMER_BILLING_CYCLE_UPDATED',
    entityType: 'USER',
    entityId: customerId,
    details: `Updated ${user.name} billing to ${nextType} (Credit Limit ₹${(nextLimit / 100).toFixed(2)})`,
  });

  return {
    id: user.id,
    customerType: nextType,
    creditLimitPaise: nextLimit,
    currentDuePaise: user.current_due_paise,
  };
}
