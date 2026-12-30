import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../database/db';
import { AppError } from './authService';
import { recordAudit } from './auditService';
import { sseHub } from './sseHub';
import { computeDeliveryChargePaise } from '../../../shared/validation';
import { computeLineTotalPaise, toQtyMilli } from '../../../shared/utils/looseQty';
import type {
  CustomerAddressDto,
  DeliveryQuoteDto,
  DeliveryRuleDto,
  ServiceablePincodeDto,
} from '../../../shared/types';

export function resolvePincode(pincode: string): ServiceablePincodeDto | null {
  const db = getDb();
  const row = db
    .prepare(`
      SELECT sp.*, l.name as location_name, l.is_active as location_active
      FROM serviceable_pincodes sp
      JOIN locations l ON sp.location_id = l.id
      WHERE sp.pincode = ? AND sp.is_active = 1 AND l.is_active = 1
    `)
    .get(pincode.trim()) as any;

  if (!row) return null;
  return {
    id: row.id,
    pincode: row.pincode,
    areaName: row.area_name,
    locationId: row.location_id,
    locationName: row.location_name,
    extraChargePaise: row.extra_charge_paise,
    isActive: row.is_active === 1,
  };
}

export function listServiceablePincodes(locationId?: string): ServiceablePincodeDto[] {
  const db = getDb();
  const where = locationId ? 'WHERE sp.location_id = ?' : '';
  const params = locationId ? [locationId] : [];
  const rows = db
    .prepare(`
      SELECT sp.*, l.name as location_name
      FROM serviceable_pincodes sp
      JOIN locations l ON sp.location_id = l.id
      ${where}
      ORDER BY sp.pincode ASC
    `)
    .all(...params) as any[];

  return rows.map((r) => ({
    id: r.id,
    pincode: r.pincode,
    areaName: r.area_name,
    locationId: r.location_id,
    locationName: r.location_name,
    extraChargePaise: r.extra_charge_paise,
    isActive: r.is_active === 1,
  }));
}

export function addServiceablePincode(
  input: { pincode: string; areaName: string; locationId: string; extraChargePaise: number },
  actorId: string
): ServiceablePincodeDto {
  const db = getDb();
  const existing = db.prepare('SELECT id FROM serviceable_pincodes WHERE pincode = ?').get(input.pincode);
  if (existing) {
    throw new AppError(409, `Pincode ${input.pincode} is already configured`);
  }
  const id = uuidv4();
  db.transaction(() => {
    db.prepare(`
      INSERT INTO serviceable_pincodes (id, pincode, area_name, location_id, extra_charge_paise, is_active)
      VALUES (?, ?, ?, ?, ?, 1)
    `).run(id, input.pincode, input.areaName, input.locationId, input.extraChargePaise);
    recordAudit({
      actorId,
      actorRole: 'SUPER_ADMIN',
      locationId: input.locationId,
      action: 'PINCODE_ADDED',
      entityType: 'PINCODE',
      entityId: id,
      details: input,
    });
  })();
  return listServiceablePincodes().find((p) => p.id === id)!;
}

export function removeServiceablePincode(pincodeId: string, actorId: string): void {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM serviceable_pincodes WHERE id = ?').get(pincodeId) as any;
  if (!existing) throw new AppError(404, 'Pincode not found');
  db.transaction(() => {
    db.prepare('DELETE FROM serviceable_pincodes WHERE id = ?').run(pincodeId);
    recordAudit({
      actorId,
      actorRole: 'SUPER_ADMIN',
      locationId: existing.location_id,
      action: 'PINCODE_REMOVED',
      entityType: 'PINCODE',
      entityId: pincodeId,
      details: { pincode: existing.pincode, areaName: existing.area_name },
    });
  })();
}

export function listCustomerAddresses(customerId: string): CustomerAddressDto[] {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT ca.*, l.name as resolved_location_name
      FROM customer_addresses ca
      LEFT JOIN locations l ON ca.resolved_location_id = l.id
      WHERE ca.customer_id = ?
      ORDER BY ca.is_default DESC, ca.created_at DESC
    `)
    .all(customerId) as any[];

  return rows.map((r) => ({
    id: r.id,
    customerId: r.customer_id,
    label: r.label,
    addressLine: r.address_line,
    area: r.area,
    pincode: r.pincode,
    resolvedLocationId: r.resolved_location_id,
    resolvedLocationName: r.resolved_location_name ?? null,
    isDefault: r.is_default === 1,
    createdAt: r.created_at,
  }));
}

export function addCustomerAddress(
  customerId: string,
  input: { label: string; addressLine: string; area: string; pincode: string; isDefault: boolean; locationId?: string }
): CustomerAddressDto {
  const db = getDb();
  const resolved = resolvePincode(input.pincode);
  let targetLocationId = resolved?.locationId ?? null;
  let resolvedArea = resolved?.areaName ?? '';

  if (!targetLocationId && input.locationId) {
    const manualLoc = db
      .prepare('SELECT id, name FROM locations WHERE id = ? AND is_active = 1')
      .get(input.locationId) as { id: string; name: string } | undefined;
    if (manualLoc) {
      targetLocationId = manualLoc.id;
      resolvedArea = input.area || manualLoc.name;
    }
  }

  if (!targetLocationId) {
    throw new AppError(
      400,
      `Sorry, pincode ${input.pincode} is currently outside our serviceable godown areas.`
    );
  }

  const id = uuidv4();
  db.transaction(() => {
    if (input.isDefault) {
      db.prepare('UPDATE customer_addresses SET is_default = 0 WHERE customer_id = ?').run(customerId);
    }
    db.prepare(`
      INSERT INTO customer_addresses (id, customer_id, label, address_line, area, pincode, resolved_location_id, is_default)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      id,
      customerId,
      input.label,
      input.addressLine,
      input.area || resolvedArea,
      input.pincode,
      targetLocationId,
      input.isDefault ? 1 : 0
    );
  })();

  return listCustomerAddresses(customerId).find((a) => a.id === id)!;
}

export function listDeliveryRules(): DeliveryRuleDto[] {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT dr.*, l.name as location_name
      FROM delivery_rules dr
      JOIN locations l ON dr.location_id = l.id
      ORDER BY l.name ASC
    `)
    .all() as any[];

  return rows.map((r) => ({
    id: r.id,
    locationId: r.location_id,
    locationName: r.location_name,
    baseWeightGrams: r.base_weight_grams,
    baseChargePaise: r.base_charge_paise,
    additionalSlabGrams: r.additional_slab_grams,
    additionalSlabChargePaise: r.additional_slab_charge_paise,
    minChargePaise: r.min_charge_paise,
    freeDeliveryThresholdPaise: r.free_delivery_threshold_paise,
    isActive: r.is_active === 1,
  }));
}

export function updateDeliveryRule(
  locationId: string,
  input: {
    baseWeightGrams: number;
    baseChargePaise: number;
    additionalSlabGrams: number;
    additionalSlabChargePaise: number;
    minChargePaise: number;
    freeDeliveryThresholdPaise: number | null;
    isActive: boolean;
  },
  actorId: string
): DeliveryRuleDto {
  const db = getDb();
  const existing = db.prepare('SELECT id FROM delivery_rules WHERE location_id = ?').get(locationId) as any;
  if (!existing) {
    throw new AppError(404, 'Delivery rule not found for location');
  }

  db.transaction(() => {
    db.prepare(`
      UPDATE delivery_rules
      SET base_weight_grams = ?,
          base_charge_paise = ?,
          additional_slab_grams = ?,
          additional_slab_charge_paise = ?,
          min_charge_paise = ?,
          free_delivery_threshold_paise = ?,
          is_active = ?,
          updated_at = datetime('now')
      WHERE location_id = ?
    `).run(
      input.baseWeightGrams,
      input.baseChargePaise,
      input.additionalSlabGrams,
      input.additionalSlabChargePaise,
      input.minChargePaise,
      input.freeDeliveryThresholdPaise,
      input.isActive ? 1 : 0,
      locationId
    );

    recordAudit({
      actorId,
      actorRole: 'SUPER_ADMIN',
      locationId,
      action: 'DELIVERY_RULE_UPDATED',
      entityType: 'DELIVERY_RULE',
      entityId: existing.id,
      details: input,
    });
  })();

  sseHub.broadcast({
    type: 'DELIVERY_RULE_UPDATED',
    locationId,
    timestamp: new Date().toISOString(),
  });

  return listDeliveryRules().find((r) => r.locationId === locationId)!;
}

export function calculateDeliveryQuote(input: {
  locationId: string;
  pincode?: string | null;
  items: { godownProductId: string; qty: number; qtyMilli?: number }[];
}): DeliveryQuoteDto {
  const db = getDb();
  let subtotalPaise = 0;
  let totalShippingWeightGrams = 0;
  let totalBaseUnitQtyMillis = 0;

  for (const item of input.items) {
    const gp = db
      .prepare(`
        SELECT gp.*, p.is_loose
        FROM godown_products gp
        JOIN products p ON gp.product_id = p.id
        WHERE gp.id = ? AND gp.location_id = ? AND gp.is_enabled = 1
      `)
      .get(item.godownProductId, input.locationId) as any;
    if (!gp) {
      throw new AppError(400, `Product ${item.godownProductId} is not enabled at this godown`);
    }
    if (gp.is_loose === 1) {
      const qtyMilli = item.qtyMilli ?? toQtyMilli(item.qty);
      subtotalPaise += computeLineTotalPaise(qtyMilli, gp.rate_paise);
      totalShippingWeightGrams += Math.round((gp.shipping_weight_grams * qtyMilli) / 1000);
      totalBaseUnitQtyMillis += qtyMilli;
    } else {
      subtotalPaise += gp.rate_paise * item.qty;
      totalShippingWeightGrams += gp.shipping_weight_grams * item.qty;
      totalBaseUnitQtyMillis += gp.conversion_factor_millis * item.qty;
    }
  }

  const rule = db
    .prepare('SELECT * FROM delivery_rules WHERE location_id = ?')
    .get(input.locationId) as any;

  let pincodeExtraPaise = 0;
  if (input.pincode) {
    const pin = db
      .prepare('SELECT extra_charge_paise FROM serviceable_pincodes WHERE pincode = ? AND location_id = ? AND is_active = 1')
      .get(input.pincode.trim(), input.locationId) as any;
    if (pin) pincodeExtraPaise = pin.extra_charge_paise;
  }

  let deliveryChargePaise = 0;
  let ruleApplied = 'No active delivery rule';
  if (rule && rule.is_active === 1) {
    deliveryChargePaise = computeDeliveryChargePaise(
      totalShippingWeightGrams,
      subtotalPaise,
      {
        baseWeightGrams: rule.base_weight_grams,
        baseChargePaise: rule.base_charge_paise,
        additionalSlabGrams: rule.additional_slab_grams,
        additionalSlabChargePaise: rule.additional_slab_charge_paise,
        minChargePaise: rule.min_charge_paise,
        freeDeliveryThresholdPaise: rule.free_delivery_threshold_paise,
      },
      pincodeExtraPaise
    );
    ruleApplied =
      rule.free_delivery_threshold_paise && subtotalPaise >= rule.free_delivery_threshold_paise
        ? `Free delivery threshold met (>= ₹${(rule.free_delivery_threshold_paise / 100).toFixed(0)})`
        : `Base ₹${(rule.base_charge_paise / 100).toFixed(0)} up to ${rule.base_weight_grams / 1000}kg + ₹${(rule.additional_slab_charge_paise / 100).toFixed(0)}/${rule.additional_slab_grams / 1000}kg`;
  }

  return {
    locationId: input.locationId,
    subtotalPaise,
    deliveryChargePaise,
    totalShippingWeightGrams,
    totalBaseUnitQtyMillis,
    grandTotalPaise: subtotalPaise + deliveryChargePaise,
    ruleApplied,
  };
}
