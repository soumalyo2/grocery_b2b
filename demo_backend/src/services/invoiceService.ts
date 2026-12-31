import crypto from 'crypto';
import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../database/db';
import { AppError } from './authService';
import { recordAudit } from './auditService';
import { syncWarehouseStockFromHubEvent } from './warehouseMapService';
import {
  computeLineTotalPaise,
  fromQtyMilli,
  toQtyMilli,
  validateLooseQty,
} from '../../../shared/utils/looseQty';
import type { AuthenticatedUser } from '../middleware/auth';
import type {
  CollectDueInstallmentPayload,
  CreateInvoicePayload,
  ProcessReturnPayload,
} from '../../../shared/types';

function formatInrFromPaise(paise: number): string {
  return `₹${(paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function generateInvoiceNumber(): string {
  const now = new Date();
  const ymd = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, '0')}${String(
    now.getDate()
  ).padStart(2, '0')}`;
  const rand = Math.floor(1000 + Math.random() * 9000);
  return `INV-${ymd}-${rand}`;
}

function assertActorInvoiceAccess(
  actor: AuthenticatedUser,
  invoice: { branch_id: string; godown_id: string; customer_id: string }
) {
  if (actor.role === 'STAFF' || actor.role === 'GODOWN_STAFF') {
    if (actor.locationId && invoice.godown_id !== actor.locationId) {
      throw new AppError(403, 'Access denied: invoice belongs to another godown');
    }
    if (actor.branchId && invoice.branch_id !== actor.branchId) {
      throw new AppError(403, 'Access denied: invoice belongs to another branch');
    }
  }
  if (actor.role === 'LOCATION_ADMIN' && actor.locationId && invoice.godown_id !== actor.locationId) {
    throw new AppError(403, 'Access denied: invoice belongs to another godown');
  }
  if (actor.role === 'CUSTOMER' && invoice.customer_id !== actor.id) {
    throw new AppError(403, 'Access denied: cannot view another customer invoice');
  }
}

export type CreateInvoiceInput = Omit<CreateInvoicePayload, 'customerId'> & {
  customerId?: string;
  fulfillmentType?: 'WALK_IN' | 'DELIVERY' | 'PICKUP';
  deliveryNote?: string | null;
  idempotencyKey?: string | null;
  confirmCreditOverride?: boolean;
  walkin_customer?: {
    name: string;
    phone: string;
    address?: string;
  };
};

export function createInvoice(payload: CreateInvoiceInput, actor: AuthenticatedUser) {
  const db = getDb();

  if (actor.role === 'STAFF' || actor.role === 'GODOWN_STAFF') {
    if (!actor.locationId) {
      throw new AppError(403, 'Staff user is not assigned to a godown');
    }
    if (actor.branchId && payload.branchId !== actor.branchId) {
      throw new AppError(403, 'Access denied: cannot create invoice for another branch');
    }
    if (payload.godownId !== actor.locationId) {
      throw new AppError(403, 'Access denied: cannot create invoice for another godown');
    }
  } else if (actor.role === 'LOCATION_ADMIN' && actor.locationId && payload.godownId !== actor.locationId) {
    throw new AppError(403, 'Access denied: cannot create invoice for another godown');
  }

  if (payload.idempotencyKey?.trim()) {
    const existingByKey = db
      .prepare('SELECT id FROM invoices WHERE idempotency_key = ?')
      .get(payload.idempotencyKey.trim()) as { id: string } | undefined;
    if (existingByKey) {
      return getInvoiceById(existingByKey.id, actor);
    }
  }

  if (payload.deliveryFeePaise != null && (!Number.isFinite(payload.deliveryFeePaise) || payload.deliveryFeePaise < 0)) {
    throw new AppError(422, 'Delivery charge cannot be negative');
  }

  if (!payload.items || payload.items.length === 0) {
    throw new AppError(400, 'Invoice must include at least one item');
  }

  let createdId = '';

  db.transaction(() => {
    const branch = db.prepare('SELECT id, name FROM branches WHERE id = ?').get(payload.branchId) as
      | { id: string; name: string }
      | undefined;
    if (!branch) throw new AppError(404, 'Branch not found');

    const godown = db.prepare('SELECT id, name FROM locations WHERE id = ?').get(payload.godownId) as
      | { id: string; name: string }
      | undefined;
    if (!godown) throw new AppError(404, 'Godown not found');

    let customer: {
      id: string;
      name: string;
      current_due_paise: number;
      credit_limit_paise: number;
    } | undefined;

    if (payload.customerId) {
      const custRow = db
        .prepare(`
          SELECT u.id, u.name, u.current_due_paise, u.credit_limit_paise,
                 COALESCE(c.default_location_id, u.location_id) as owner_godown_id
          FROM users u
          LEFT JOIN customers c ON c.user_id = u.id
          WHERE u.id = ? AND u.role = 'CUSTOMER'
        `)
        .get(payload.customerId) as
        | {
            id: string;
            name: string;
            current_due_paise: number;
            credit_limit_paise: number;
            owner_godown_id: string | null;
          }
        | undefined;
      if (!custRow) throw new AppError(404, 'Customer not found');
      if (
        (actor.role === 'LOCATION_ADMIN' || actor.role === 'STAFF' || actor.role === 'GODOWN_STAFF') &&
        custRow.owner_godown_id &&
        custRow.owner_godown_id !== payload.godownId
      ) {
        throw new AppError(403, 'Access denied: customer belongs to another godown');
      }
      customer = {
        id: custRow.id,
        name: custRow.name,
        current_due_paise: custRow.current_due_paise ?? 0,
        credit_limit_paise: custRow.credit_limit_paise ?? 0,
      };
    } else if (payload.walkin_customer) {
      const walkinName = payload.walkin_customer.name.trim();
      const normalizedPhone = payload.walkin_customer.phone.replace(/\s+/g, '').trim();

      const existing = db
        .prepare('SELECT id, name, role, is_active, current_due_paise FROM users WHERE phone = ?')
        .get(normalizedPhone) as
        | { id: string; name: string; role: string; is_active: number; current_due_paise: number }
        | undefined;

      if (existing) {
        if (existing.role !== 'CUSTOMER') {
          throw new AppError(400, `Phone ${normalizedPhone} belongs to a non-customer account`);
        }
        if (existing.is_active === 0) {
          db.prepare(`UPDATE users SET is_active = 1, updated_at = datetime('now') WHERE id = ?`).run(
            existing.id
          );
        }
        const custProfile = db
          .prepare('SELECT user_id, shop_name FROM customers WHERE user_id = ?')
          .get(existing.id) as { user_id: string; shop_name: string | null } | undefined;
        if (!custProfile) {
          db.prepare(`
            INSERT INTO customers (user_id, shop_name, owner_name, gstin, default_location_id)
            VALUES (?, ?, ?, NULL, ?)
          `).run(existing.id, walkinName, walkinName, payload.godownId);
        } else if (!custProfile.shop_name) {
          db.prepare('UPDATE customers SET shop_name = ? WHERE user_id = ?').run(walkinName, existing.id);
        }
        customer = {
          id: existing.id,
          name: existing.name || walkinName,
          current_due_paise: existing.current_due_paise ?? 0,
          credit_limit_paise: 0,
        };
      } else {
        const newUserId = uuidv4();
        const unusablePasswordHash = crypto.randomBytes(32).toString('hex');
        db.prepare(`
          INSERT INTO users (
            id, name, phone, password_hash, role, location_id, branch_id,
            customer_type, credit_limit_paise, current_due_paise, is_active
          ) VALUES (?, ?, ?, ?, 'CUSTOMER', ?, ?, 'DAILY', 0, 0, 1)
        `).run(
          newUserId,
          walkinName,
          normalizedPhone,
          unusablePasswordHash,
          payload.godownId,
          payload.branchId
        );

        db.prepare(`
          INSERT INTO customers (user_id, shop_name, owner_name, gstin, default_location_id)
          VALUES (?, ?, ?, NULL, ?)
        `).run(newUserId, walkinName, walkinName, payload.godownId);

        recordAudit({
          actorId: actor.id,
          actorRole: actor.role,
          locationId: payload.godownId,
          action: 'WALKIN_CUSTOMER_CREATED',
          entityType: 'USER',
          entityId: newUserId,
          details: { name: walkinName, phone: normalizedPhone },
        });

        customer = { id: newUserId, name: walkinName, current_due_paise: 0, credit_limit_paise: 0 };
      }
    } else {
      throw new AppError(400, 'Either customerId or walkin_customer is required');
    }

    const resolvedCustomerId = customer.id;

    const previousDuePaise = customer.current_due_paise ?? 0;
    const creditLimitPaise = customer.credit_limit_paise ?? 0;
    const isTaxEnabled = payload.isTaxEnabled ? 1 : 0;
    if (
      payload.fulfillmentType &&
      !['WALK_IN', 'DELIVERY', 'PICKUP'].includes(payload.fulfillmentType)
    ) {
      throw new AppError(400, 'Invalid fulfillmentType');
    }
    const fulfillmentType =
      payload.fulfillmentType === 'WALK_IN' || payload.fulfillmentType === 'PICKUP'
        ? payload.fulfillmentType
        : payload.fulfillmentType === 'DELIVERY'
        ? 'DELIVERY'
        : payload.orderType === 'WALK_IN'
        ? 'WALK_IN'
        : 'DELIVERY';
    const deliveryFeePaise =
      fulfillmentType === 'PICKUP' || fulfillmentType === 'WALK_IN'
        ? 0
        : Math.max(0, Math.round(payload.deliveryFeePaise ?? 0));
    const deliveryNote =
      fulfillmentType === 'PICKUP' || fulfillmentType === 'WALK_IN'
        ? null
        : payload.deliveryNote?.trim() || null;

    let subtotalPaise = 0;
    let totalTaxPaise = 0;

    const preparedItems: Array<{
      id: string;
      productId: string;
      itemRateId: string | null;
      productName: string;
      sku: string;
      unitType: string;
      isLoose: number;
      qty: number;
      qtyInBaseUnit: number;
      qtyMilli: number;
      displayUnit: string;
      isLooseLine: number;
      ratePerBaseUnitPaise: number;
      unitPricePaise: number;
      hsnCode: string | null;
      gstRatePercent: number;
      taxAmountPaise: number;
      lineTotalPaise: number;
    }> = [];

    for (const item of payload.items) {
      if (!(item.qty > 0)) {
        throw new AppError(400, 'Item quantity must be greater than 0');
      }

      const product = db
        .prepare('SELECT id, name, sku, base_unit, is_loose, min_qty_milli, qty_step_milli, allow_custom_qty FROM products WHERE id = ?')
        .get(item.productId) as
        | {
            id: string;
            name: string;
            sku: string;
            base_unit: string;
            is_loose: number;
            min_qty_milli: number;
            qty_step_milli: number;
            allow_custom_qty: number;
          }
        | undefined;
      if (!product) {
        throw new AppError(404, `Product ${item.productId} not found`);
      }

      let rateRow:
        | {
            id: string;
            unit_type: string;
            is_loose: number;
            conversion_factor: number;
            selling_price_paise: number;
            hsn_code: string | null;
            gst_rate_percent: number;
          }
        | undefined;

      if (item.itemRateId) {
        rateRow = db
          .prepare('SELECT * FROM item_rates WHERE id = ? AND product_id = ?')
          .get(item.itemRateId, item.productId) as typeof rateRow;
        if (!rateRow) {
          throw new AppError(404, `Item rate ${item.itemRateId} not found for product ${product.sku}`);
        }
      }

      const isProductLoose = product.is_loose === 1;
      const gpRow = db
        .prepare('SELECT rate_paise FROM godown_products WHERE location_id = ? AND product_id = ?')
        .get(payload.godownId, item.productId) as { rate_paise: number } | undefined;

      const unitType = isProductLoose ? product.base_unit : (rateRow?.unit_type ?? item.unitType ?? 'BAG');
      const isLoose = isProductLoose ? 1 : rateRow ? rateRow.is_loose : item.isLoose ? 1 : 0;
      const conversionFactor = isProductLoose ? 1 : (rateRow?.conversion_factor ?? item.conversionFactor ?? 1);
      if (!(conversionFactor > 0)) {
        throw new AppError(400, `Invalid conversion factor for ${product.sku}`);
      }

      const unitPricePaise = rateRow?.selling_price_paise ?? item.unitPricePaise ?? gpRow?.rate_paise;
      if (unitPricePaise == null || unitPricePaise < 0) {
        throw new AppError(400, `Valid unitPricePaise is required for ${product.sku}`);
      }

      const gstRatePercent = rateRow?.gst_rate_percent ?? item.gstRatePercent ?? 0;
      const qtyMilli = isProductLoose
        ? ((item as any).qtyMilli ?? toQtyMilli(item.qty))
        : Math.round(item.qty * conversionFactor * 1000);
      const qtyInBaseUnit = isProductLoose
        ? fromQtyMilli(qtyMilli)
        : Number((item.qty * conversionFactor).toFixed(4));
      const lineSubtotalPaise = isProductLoose
        ? computeLineTotalPaise(qtyMilli, unitPricePaise)
        : Math.round(item.qty * unitPricePaise);
      const itemTaxPaise = isTaxEnabled
        ? Math.round((lineSubtotalPaise * gstRatePercent) / 100)
        : 0;
      const lineTotalPaise = lineSubtotalPaise + itemTaxPaise;

      subtotalPaise += lineSubtotalPaise;
      totalTaxPaise += itemTaxPaise;

      // Deduct qtyInBaseUnit / qtyMilli from target godown stock
      const inv = db
        .prepare('SELECT id, godown_product_id, available_qty, reserved_qty, available_qty_milli, reserved_qty_milli FROM inventory WHERE location_id = ? AND product_id = ?')
        .get(payload.godownId, item.productId) as
        | {
            id: string;
            godown_product_id: string;
            available_qty: number;
            reserved_qty: number;
            available_qty_milli: number;
            reserved_qty_milli: number;
          }
        | undefined;

      if (!inv) {
        throw new AppError(400, `No inventory record for ${product.sku} at godown ${godown.name}`);
      }

      if (isProductLoose) {
        const availMilli = Number(inv.available_qty_milli ?? inv.available_qty * 1000);
        const check = validateLooseQty(qtyMilli, {
          minQtyMilli: product.min_qty_milli,
          stepMilli: product.qty_step_milli,
          availableMilli: availMilli,
          allowCustomQty: product.allow_custom_qty !== 0,
          baseUnit: product.base_unit,
          hubName: godown.name,
        });
        if (!check.valid) {
          throw new AppError(qtyMilli > availMilli ? 409 : 400, check.error || 'Invalid loose quantity');
        }
        const nextAvailMilli = availMilli - qtyMilli;
        const nextAvailInt = Math.floor(nextAvailMilli / 1000);
        const upd = db
          .prepare(`UPDATE inventory SET available_qty = ?, available_qty_milli = ?, updated_at = datetime('now') WHERE id = ? AND available_qty_milli >= ?`)
          .run(nextAvailInt, nextAvailMilli, inv.id, qtyMilli);
        if (upd.changes === 0) {
          throw new AppError(409, `Concurrent stock conflict for ${product.name}`);
        }
        db.prepare(`
          INSERT INTO stock_ledger (
            id, location_id, godown_product_id, product_id, change_type,
            delta_available_qty, delta_reserved_qty, after_available_qty, after_reserved_qty,
            qty_delta_milli, after_available_qty_milli, after_reserved_qty_milli,
            reference_id, reason, actor_id
          ) VALUES (?, ?, ?, ?, 'ADJUSTMENT', ?, 0, ?, ?, ?, ?, ?, NULL, ?, ?)
        `).run(
          uuidv4(),
          payload.godownId,
          inv.godown_product_id,
          item.productId,
          nextAvailInt - inv.available_qty,
          nextAvailInt,
          inv.reserved_qty,
          -qtyMilli,
          nextAvailMilli,
          Number(inv.reserved_qty_milli ?? inv.reserved_qty * 1000),
          `POS loose invoice sale (${fromQtyMilli(qtyMilli)} ${product.base_unit})`,
          actor.id
        );
      } else {
        if (inv.available_qty < qtyInBaseUnit) {
          throw new AppError(
            409,
            `Insufficient stock for ${product.name} (${product.sku}). Available: ${inv.available_qty}, requested: ${qtyInBaseUnit}`
          );
        }

        const nextAvailable = Number((inv.available_qty - qtyInBaseUnit).toFixed(4));
        const nextAvailMilli = Math.round(nextAvailable * 1000);
        db.prepare(`UPDATE inventory SET available_qty = ?, available_qty_milli = ?, updated_at = datetime('now') WHERE id = ?`).run(
          nextAvailable,
          nextAvailMilli,
          inv.id
        );

        db.prepare(`
          INSERT INTO stock_ledger (
            id, location_id, godown_product_id, product_id, change_type,
            delta_available_qty, delta_reserved_qty, after_available_qty, after_reserved_qty,
            qty_delta_milli, after_available_qty_milli, after_reserved_qty_milli,
            reference_id, reason, actor_id
          ) VALUES (?, ?, ?, ?, 'ADJUSTMENT', ?, 0, ?, ?, ?, ?, ?, NULL, ?, ?)
        `).run(
          uuidv4(),
          payload.godownId,
          inv.godown_product_id,
          item.productId,
          -qtyInBaseUnit,
          nextAvailable,
          inv.reserved_qty,
          -qtyMilli,
          nextAvailMilli,
          Number(inv.reserved_qty_milli ?? inv.reserved_qty * 1000),
          `POS invoice sale (${unitType})`,
          actor.id
        );
      }

      preparedItems.push({
        id: uuidv4(),
        productId: item.productId,
        itemRateId: rateRow?.id ?? null,
        productName: product.name,
        sku: product.sku,
        unitType,
        isLoose,
        qty: isProductLoose ? fromQtyMilli(qtyMilli) : item.qty,
        qtyInBaseUnit,
        qtyMilli,
        displayUnit: (item as any).displayUnit || unitType,
        isLooseLine: isProductLoose ? 1 : 0,
        ratePerBaseUnitPaise: unitPricePaise,
        unitPricePaise,
        hsnCode: rateRow?.hsn_code ?? null,
        gstRatePercent,
        taxAmountPaise: itemTaxPaise,
        lineTotalPaise,
      });
    }

    const totalAmountPaise = subtotalPaise + deliveryFeePaise + totalTaxPaise;
    const payments = payload.payments ?? [];
    let paidAmountPaise = 0;

    for (const p of payments) {
      if (!(p.amountPaise > 0)) {
        throw new AppError(400, 'Each payment amount must be greater than 0');
      }
      paidAmountPaise += Math.round(p.amountPaise);
    }

    if (paidAmountPaise > totalAmountPaise) {
      throw new AppError(400, 'Total paid amount cannot exceed invoice total');
    }

    const dueAmountPaise = totalAmountPaise - paidAmountPaise;
    if (
      dueAmountPaise > 0 &&
      creditLimitPaise > 0 &&
      previousDuePaise + dueAmountPaise > creditLimitPaise &&
      !payload.confirmCreditOverride
    ) {
      throw new AppError(
        409,
        `Order due exceeds customer credit limit (${Math.round(creditLimitPaise / 100).toLocaleString('en-IN')})`,
        'CREDIT_LIMIT_EXCEEDED',
        {
          currentDuePaise: previousDuePaise,
          creditLimitPaise,
          projectedDuePaise: previousDuePaise + dueAmountPaise,
        }
      );
    }

    const invoiceId = uuidv4();
    const invoiceNumber = generateInvoiceNumber();
    const actorRow = db.prepare('SELECT name, staff_code FROM users WHERE id = ?').get(actor.id) as
      | { name: string; staff_code: string | null }
      | undefined;
    const createdByName = actorRow?.name ?? actor.name ?? null;
    const createdByCode = actorRow?.staff_code ?? actor.staffCode ?? null;

    db.prepare(`
      INSERT INTO invoices (
        id, invoice_number, branch_id, godown_id, customer_id, created_by,
        created_by_user_id, created_by_name, created_by_code, booking_id,
        order_type, fulfillment_type, delivery_note, idempotency_key,
        subtotal_paise, delivery_fee_paise, is_tax_enabled, tax_amount_paise,
        total_amount_paise, previous_due_paise, paid_amount_paise, due_amount_paise,
        is_locked, notes
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1, ?)
    `).run(
      invoiceId,
      invoiceNumber,
      payload.branchId,
      payload.godownId,
      resolvedCustomerId,
      actor.id,
      actor.id,
      createdByName,
      createdByCode,
      payload.bookingId ?? null,
      payload.orderType,
      fulfillmentType,
      deliveryNote,
      payload.idempotencyKey?.trim() || null,
      subtotalPaise,
      deliveryFeePaise,
      isTaxEnabled,
      totalTaxPaise,
      totalAmountPaise,
      previousDuePaise,
      paidAmountPaise,
      dueAmountPaise,
      payload.notes ?? null
    );

    const insertItemStmt = db.prepare(`
      INSERT INTO invoice_items (
        id, invoice_id, product_id, item_rate_id, product_name, sku, unit_type,
        is_loose, qty, qty_in_base_unit, qty_milli, display_unit, is_loose_line, rate_per_base_unit_paise,
        unit_price_paise, hsn_code, gst_rate_percent,
        tax_amount_paise, line_total_paise
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    for (const it of preparedItems) {
      insertItemStmt.run(
        it.id,
        invoiceId,
        it.productId,
        it.itemRateId,
        it.productName,
        it.sku,
        it.unitType,
        it.isLoose,
        it.qty,
        it.qtyInBaseUnit,
        it.qtyMilli,
        it.displayUnit,
        it.isLooseLine,
        it.ratePerBaseUnitPaise,
        it.unitPricePaise,
        it.hsnCode,
        it.gstRatePercent,
        it.taxAmountPaise,
        it.lineTotalPaise
      );

      syncWarehouseStockFromHubEvent(db, {
        hubId: payload.godownId,
        productId: it.productId,
        deltaMilli: -it.qtyMilli,
        eventType: 'SALE_OUT',
        refType: 'INVOICE',
        refId: invoiceId,
        note: `POS sale (${it.sku})`,
        actorId: actor.id,
        actorName: actor.name,
        actorCode: actor.staffCode,
      });
    }

    const insertPaymentStmt = db.prepare(`
      INSERT INTO invoice_payments (
        id, invoice_id, customer_id, collected_by, payment_mode, amount_paise,
        is_due_collection, reference_no, notes
      ) VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)
    `);

    for (const p of payments) {
      insertPaymentStmt.run(
        uuidv4(),
        invoiceId,
        resolvedCustomerId,
        actor.id,
        p.paymentMode,
        Math.round(p.amountPaise),
        p.referenceNo ?? null,
        p.notes ?? null
      );
    }

    if (dueAmountPaise > 0) {
      db.prepare(`UPDATE users SET current_due_paise = current_due_paise + ?, updated_at = datetime('now') WHERE id = ?`).run(
        dueAmountPaise,
        resolvedCustomerId
      );
    }

    db.prepare(`
      INSERT INTO customer_due_ledger (
        id, customer_id, godown_id, entry_type, ref_type, ref_id, amount_signed_paise, note, created_by,
        created_by_user_id, created_by_name, created_by_code
      ) VALUES (?, ?, ?, 'ORDER_INVOICE', 'ORDER', ?, ?, ?, ?, ?, ?, ?)
    `).run(uuidv4(), resolvedCustomerId, payload.godownId, invoiceNumber, totalAmountPaise, `Order invoice ${invoiceNumber}`, actor.id, actor.id, createdByName, createdByCode);

    if (paidAmountPaise > 0) {
      db.prepare(`
        INSERT INTO customer_due_ledger (
          id, customer_id, godown_id, entry_type, ref_type, ref_id, amount_signed_paise, note, created_by,
          created_by_user_id, created_by_name, created_by_code
        ) VALUES (?, ?, ?, 'PAYMENT_RECEIVED', 'PAYMENT', ?, ?, ?, ?, ?, ?, ?)
      `).run(uuidv4(), resolvedCustomerId, payload.godownId, invoiceNumber, -paidAmountPaise, `Payment on ${invoiceNumber}`, actor.id, actor.id, createdByName, createdByCode);
    }

    recordAudit({
      actorId: actor.id,
      actorRole: actor.role,
      locationId: payload.godownId,
      action: 'INVOICE_CREATED',
      entityType: 'INVOICE',
      entityId: invoiceId,
      details: `Created ${invoiceNumber} for ${customer.name} · Total ${formatInrFromPaise(
        totalAmountPaise
      )}, Paid ${formatInrFromPaise(paidAmountPaise)}, Due ${formatInrFromPaise(dueAmountPaise)}`,
    });

    createdId = invoiceId;
  })();

  return getInvoiceById(createdId, actor);
}

export function collectDueInstallment(
  payload: CollectDueInstallmentPayload,
  actor: AuthenticatedUser
) {
  const db = getDb();

  if (!(payload.amountPaise > 0)) {
    throw new AppError(400, 'Installment amount must be greater than 0');
  }

  const amountPaise = Math.round(payload.amountPaise);

  db.transaction(() => {
    const invoice = db.prepare('SELECT * FROM invoices WHERE id = ?').get(payload.invoiceId) as
      | {
          id: string;
          invoice_number: string;
          branch_id: string;
          godown_id: string;
          customer_id: string;
          paid_amount_paise: number;
          due_amount_paise: number;
        }
      | undefined;

    if (!invoice) throw new AppError(404, 'Invoice not found');
    assertActorInvoiceAccess(actor, invoice);

    if (payload.customerId && payload.customerId !== invoice.customer_id) {
      throw new AppError(400, 'Customer ID does not match invoice customer');
    }

    if (amountPaise > invoice.due_amount_paise) {
      throw new AppError(
        400,
        `Installment (${formatInrFromPaise(amountPaise)}) exceeds remaining due (${formatInrFromPaise(
          invoice.due_amount_paise
        )})`
      );
    }

    db.prepare(`
      INSERT INTO invoice_payments (
        id, invoice_id, customer_id, collected_by, payment_mode, amount_paise,
        is_due_collection, reference_no, notes
      ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)
    `).run(
      uuidv4(),
      invoice.id,
      invoice.customer_id,
      actor.id,
      payload.paymentMode,
      amountPaise,
      payload.referenceNo ?? null,
      payload.notes ?? null
    );

    db.prepare(`
      UPDATE invoices
      SET paid_amount_paise = paid_amount_paise + ?,
          due_amount_paise = due_amount_paise - ?,
          updated_at = datetime('now')
      WHERE id = ?
    `).run(amountPaise, amountPaise, invoice.id);

    db.prepare(`
      UPDATE users
      SET current_due_paise = MAX(0, current_due_paise - ?),
          updated_at = datetime('now')
      WHERE id = ?
    `).run(amountPaise, invoice.customer_id);

    const payActorRow = db.prepare('SELECT name, staff_code FROM users WHERE id = ?').get(actor.id) as
      | { name: string; staff_code: string | null }
      | undefined;

    db.prepare(`
      INSERT INTO customer_due_ledger (
        id, customer_id, godown_id, entry_type, ref_type, ref_id, amount_signed_paise, note, created_by,
        created_by_user_id, created_by_name, created_by_code
      ) VALUES (?, ?, ?, 'PAYMENT_RECEIVED', 'PAYMENT', ?, ?, ?, ?, ?, ?, ?)
    `).run(uuidv4(), invoice.customer_id, invoice.godown_id, invoice.invoice_number, -amountPaise, payload.notes?.trim() || `Due collection for ${invoice.invoice_number}`, actor.id, actor.id, payActorRow?.name ?? actor.name ?? null, payActorRow?.staff_code ?? actor.staffCode ?? null);

    recordAudit({
      actorId: actor.id,
      actorRole: actor.role,
      locationId: invoice.godown_id,
      action: 'INVOICE_DUE_COLLECTED',
      entityType: 'INVOICE',
      entityId: invoice.id,
      details: `Collected ${formatInrFromPaise(amountPaise)} via ${payload.paymentMode} on ${invoice.invoice_number}`,
    });
  })();

  return getInvoiceById(payload.invoiceId, actor);
}

export function processItemReturn(payload: ProcessReturnPayload, actor: AuthenticatedUser) {
  const db = getDb();

  if (!(payload.returnQty > 0)) {
    throw new AppError(400, 'Return quantity must be greater than 0');
  }
  if (!payload.reason?.trim()) {
    throw new AppError(400, 'Return reason is required');
  }

  let returnRecordId = '';

  db.transaction(() => {
    const invoice = db.prepare('SELECT * FROM invoices WHERE id = ?').get(payload.invoiceId) as
      | {
          id: string;
          invoice_number: string;
          branch_id: string;
          godown_id: string;
          customer_id: string;
          due_amount_paise: number;
        }
      | undefined;

    if (!invoice) throw new AppError(404, 'Invoice not found');
    assertActorInvoiceAccess(actor, invoice);

    const item = db
      .prepare('SELECT * FROM invoice_items WHERE id = ? AND invoice_id = ?')
      .get(payload.invoiceItemId, invoice.id) as
      | {
          id: string;
          product_id: string;
          product_name: string;
          sku: string;
          is_loose: number;
          is_loose_line: number;
          qty: number;
          qty_milli: number | null;
          qty_in_base_unit: number;
          unit_price_paise: number;
          rate_per_base_unit_paise: number | null;
          line_total_paise: number;
        }
      | undefined;

    if (!item) throw new AppError(404, 'Invoice item not found');

    const prevReturns = db
      .prepare('SELECT COALESCE(SUM(return_qty), 0) AS returned_qty, COALESCE(SUM(return_qty_milli), 0) AS returned_milli FROM invoice_returns WHERE invoice_item_id = ?')
      .get(item.id) as { returned_qty: number; returned_milli: number };

    const isLooseItem = item.is_loose_line === 1 || item.is_loose === 1;
    const origMilli = item.qty_milli ?? Math.round(item.qty_in_base_unit * 1000);
    const prevReturnedMilli = prevReturns?.returned_milli || Math.round((prevReturns?.returned_qty ?? 0) * 1000);
    const returnQtyMilli = isLooseItem
      ? ((payload as any).returnQtyMilli ?? toQtyMilli(payload.returnQty))
      : Math.round(payload.returnQty * (item.qty_in_base_unit / item.qty) * 1000);

    const remainingQty = Number((item.qty - (prevReturns?.returned_qty ?? 0)).toFixed(4));
    if (isLooseItem ? returnQtyMilli > origMilli - prevReturnedMilli : payload.returnQty > remainingQty) {
      throw new AppError(
        400,
        `Return qty (${payload.returnQty}) exceeds remaining returnable qty (${remainingQty})`
      );
    }

    const conversionFactor = item.qty_in_base_unit / item.qty;
    const returnQtyBaseUnit = isLooseItem
      ? fromQtyMilli(returnQtyMilli)
      : Number((payload.returnQty * conversionFactor).toFixed(4));
    const snapshotRatePaise = item.rate_per_base_unit_paise ?? item.unit_price_paise;
    const returnValuePaise = isLooseItem
      ? computeLineTotalPaise(returnQtyMilli, snapshotRatePaise)
      : Math.round((payload.returnQty / item.qty) * item.line_total_paise);

    // Due-First Policy: settle outstanding due before issuing cash/UPI/store-credit refund
    const dueDeductedPaise = Math.min(returnValuePaise, invoice.due_amount_paise);
    const refundPaise = returnValuePaise - dueDeductedPaise;
    const effectiveRefundMode = refundPaise > 0 ? payload.refundMode ?? 'CASH' : payload.refundMode ?? null;

    returnRecordId = uuidv4();
    db.prepare(`
      INSERT INTO invoice_returns (
        id, invoice_id, invoice_item_id, godown_id, customer_id, processed_by,
        return_qty, return_qty_base_unit, return_qty_milli, return_value_paise, due_deducted_paise,
        refund_paise, refund_mode, reason
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      returnRecordId,
      invoice.id,
      item.id,
      invoice.godown_id,
      invoice.customer_id,
      actor.id,
      isLooseItem ? fromQtyMilli(returnQtyMilli) : payload.returnQty,
      returnQtyBaseUnit,
      returnQtyMilli,
      returnValuePaise,
      dueDeductedPaise,
      refundPaise,
      effectiveRefundMode,
      payload.reason.trim()
    );

    // Restore returned stock to target godown
    const inv = db
      .prepare('SELECT id, godown_product_id, available_qty, reserved_qty, available_qty_milli, reserved_qty_milli FROM inventory WHERE location_id = ? AND product_id = ?')
      .get(invoice.godown_id, item.product_id) as
      | {
          id: string;
          godown_product_id: string;
          available_qty: number;
          reserved_qty: number;
          available_qty_milli: number;
          reserved_qty_milli: number;
        }
      | undefined;

    if (inv) {
      const currAvailMilli = Number(inv.available_qty_milli ?? inv.available_qty * 1000);
      const nextAvailMilli = currAvailMilli + returnQtyMilli;
      const nextAvailable = isLooseItem
        ? Math.floor(nextAvailMilli / 1000)
        : Number((inv.available_qty + returnQtyBaseUnit).toFixed(4));
      db.prepare(`UPDATE inventory SET available_qty = ?, available_qty_milli = ?, updated_at = datetime('now') WHERE id = ?`).run(
        nextAvailable,
        nextAvailMilli,
        inv.id
      );

      db.prepare(`
        INSERT INTO stock_ledger (
          id, location_id, godown_product_id, product_id, change_type,
          delta_available_qty, delta_reserved_qty, after_available_qty, after_reserved_qty,
          qty_delta_milli, after_available_qty_milli, after_reserved_qty_milli,
          reference_id, reason, actor_id
        ) VALUES (?, ?, ?, ?, 'ADJUSTMENT', ?, 0, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        uuidv4(),
        invoice.godown_id,
        inv.godown_product_id,
        item.product_id,
        isLooseItem ? nextAvailable - inv.available_qty : returnQtyBaseUnit,
        nextAvailable,
        inv.reserved_qty,
        returnQtyMilli,
        nextAvailMilli,
        Number(inv.reserved_qty_milli ?? inv.reserved_qty * 1000),
        returnRecordId,
        `Return on ${invoice.invoice_number}: ${payload.reason.trim()}`,
        actor.id
      );

      syncWarehouseStockFromHubEvent(db, {
        hubId: invoice.godown_id,
        productId: item.product_id,
        deltaMilli: returnQtyMilli,
        eventType: 'RETURN_IN',
        refType: 'INVOICE_RETURN',
        refId: returnRecordId,
        note: `Return on ${invoice.invoice_number}`,
        actorId: actor.id,
        actorName: actor.name,
        actorCode: actor.staffCode,
      });
    }

    if (dueDeductedPaise > 0) {
      db.prepare(`
        UPDATE invoices
        SET due_amount_paise = MAX(0, due_amount_paise - ?),
            updated_at = datetime('now')
        WHERE id = ?
      `).run(dueDeductedPaise, invoice.id);

      db.prepare(`
        UPDATE users
        SET current_due_paise = MAX(0, current_due_paise - ?),
            updated_at = datetime('now')
        WHERE id = ?
      `).run(dueDeductedPaise, invoice.customer_id);
    }

    recordAudit({
      actorId: actor.id,
      actorRole: actor.role,
      locationId: invoice.godown_id,
      action: 'INVOICE_ITEM_RETURNED',
      entityType: 'INVOICE',
      entityId: invoice.id,
      details: `Returned ${payload.returnQty} × ${item.product_name} on ${invoice.invoice_number} · Value ${formatInrFromPaise(
        returnValuePaise
      )}, Due deducted ${formatInrFromPaise(dueDeductedPaise)}, Refund ${formatInrFromPaise(refundPaise)}`,
    });
  })();

  return getInvoiceById(payload.invoiceId, actor);
}

export function listInvoices(
  filters: { branchId?: string; godownId?: string; customerId?: string },
  actor: AuthenticatedUser
) {
  const db = getDb();
  const conditions: string[] = [];
  const params: any[] = [];

  if (actor.role === 'STAFF' || actor.role === 'GODOWN_STAFF') {
    if (!actor.locationId) throw new AppError(403, 'Staff user is not assigned to any godown');
    conditions.push('i.godown_id = ?');
    params.push(actor.locationId);
  } else if (actor.role === 'LOCATION_ADMIN') {
    if (!actor.locationId) throw new AppError(403, 'Admin is not assigned to any location');
    conditions.push('i.godown_id = ?');
    params.push(actor.locationId);
  } else if (actor.role === 'CUSTOMER') {
    conditions.push('i.customer_id = ?');
    params.push(actor.id);
  } else {
    if (filters.branchId) {
      conditions.push('i.branch_id = ?');
      params.push(filters.branchId);
    }
    if (filters.godownId) {
      conditions.push('i.godown_id = ?');
      params.push(filters.godownId);
    }
    if (filters.customerId) {
      conditions.push('i.customer_id = ?');
      params.push(filters.customerId);
    }
  }

  const where = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  return db
    .prepare(`
      SELECT i.*, b.name AS branch_name, l.name AS godown_name,
             l.legal_name AS godown_legal_name, l.gstin AS godown_gstin,
             COALESCE(l.state, 'West Bengal') AS godown_state, l.city AS godown_city,
             l.address AS godown_address, l.phone AS godown_phone, l.mobile AS godown_mobile, l.pincode AS godown_pincode,
             COALESCE(c.shop_name, u.name, 'WALK-IN CASH CUSTOMER') AS customer_name,
             u.phone AS customer_phone, c.gstin AS customer_gstin, c.address AS customer_address, c.pincode AS customer_pincode,
             (SELECT COALESCE(SUM(ip.amount_paise), 0) FROM invoice_payments ip WHERE ip.invoice_id = i.id AND ip.is_due_collection = 0 AND ip.payment_mode = 'CASH') AS cash_at_billing_paise,
             (SELECT COALESCE(SUM(ip.amount_paise), 0) FROM invoice_payments ip WHERE ip.invoice_id = i.id AND ip.is_due_collection = 0 AND ip.payment_mode = 'UPI') AS upi_at_billing_paise,
             (SELECT COUNT(*) FROM invoice_returns ir WHERE ir.invoice_id = i.id) AS returns_count
      FROM invoices i
      JOIN branches b ON b.id = i.branch_id
      JOIN locations l ON l.id = i.godown_id
      LEFT JOIN users u ON u.id = i.customer_id
      LEFT JOIN customers c ON c.user_id = i.customer_id
      ${where}
      ORDER BY i.created_at DESC
    `)
    .all(...params);
}

export function getInvoiceById(invoiceId: string, actor: AuthenticatedUser) {
  const db = getDb();
  const invoice = db
    .prepare(`
      SELECT i.*, b.name AS branch_name, l.name AS godown_name,
             l.legal_name AS godown_legal_name, l.gstin AS godown_gstin,
             COALESCE(l.state, 'West Bengal') AS godown_state, l.city AS godown_city,
             l.address AS godown_address, l.phone AS godown_phone, l.mobile AS godown_mobile, l.pincode AS godown_pincode,
             COALESCE(c.shop_name, u.name, 'WALK-IN CASH CUSTOMER') AS customer_name,
             u.phone AS customer_phone, c.gstin AS customer_gstin, c.address AS customer_address, c.pincode AS customer_pincode,
             (SELECT COALESCE(SUM(ip.amount_paise), 0) FROM invoice_payments ip WHERE ip.invoice_id = i.id AND ip.is_due_collection = 0 AND ip.payment_mode = 'CASH') AS cash_at_billing_paise,
             (SELECT COALESCE(SUM(ip.amount_paise), 0) FROM invoice_payments ip WHERE ip.invoice_id = i.id AND ip.is_due_collection = 0 AND ip.payment_mode = 'UPI') AS upi_at_billing_paise,
             (SELECT COUNT(*) FROM invoice_returns ir WHERE ir.invoice_id = i.id) AS returns_count
      FROM invoices i
      JOIN branches b ON b.id = i.branch_id
      JOIN locations l ON l.id = i.godown_id
      LEFT JOIN users u ON u.id = i.customer_id
      LEFT JOIN customers c ON c.user_id = i.customer_id
      WHERE i.id = ?
    `)
    .get(invoiceId) as any;

  if (!invoice) throw new AppError(404, 'Invoice not found');
  assertActorInvoiceAccess(actor, invoice);

  const items = db
    .prepare(`
      SELECT ii.*, COALESCE(ii.hsn_code, ir.hsn_code) AS hsn_code
      FROM invoice_items ii
      LEFT JOIN item_rates ir ON ir.id = ii.item_rate_id
      WHERE ii.invoice_id = ?
    `)
    .all(invoiceId);
  const payments = db
    .prepare('SELECT * FROM invoice_payments WHERE invoice_id = ? ORDER BY created_at ASC')
    .all(invoiceId);
  const returns = db
    .prepare('SELECT * FROM invoice_returns WHERE invoice_id = ? ORDER BY created_at ASC')
    .all(invoiceId);

  return { ...invoice, items, payments, returns };
}

export function updateInvoiceDispatch(
  invoiceId: string,
  input: {
    ewayBillNo?: string | null;
    transportMode?: string | null;
    supplyType?: string | null;
    transactionType?: string | null;
    approxDistanceKm?: number | null;
    ewayGeneratedAt?: string | null;
    ewayValidUpto?: string | null;
    transporterId?: string | null;
    transporterName?: string | null;
    transportDocNo?: string | null;
    transportDocDate?: string | null;
    vehicleNo?: string | null;
    cewbNo?: string | null;
  },
  actor: AuthenticatedUser
) {
  const db = getDb();
  const existing = db.prepare('SELECT id, invoice_number, branch_id, godown_id, customer_id FROM invoices WHERE id = ?').get(invoiceId) as any;
  if (!existing) throw new AppError(404, 'Invoice not found');
  assertActorInvoiceAccess(actor, existing);

  db.prepare(`
    UPDATE invoices
    SET eway_bill_no = COALESCE(?, eway_bill_no),
        transport_mode = COALESCE(?, transport_mode),
        supply_type = COALESCE(?, supply_type),
        transaction_type = COALESCE(?, transaction_type),
        approx_distance_km = ?,
        eway_generated_at = COALESCE(?, eway_generated_at),
        eway_valid_upto = COALESCE(?, eway_valid_upto),
        transporter_id = COALESCE(?, transporter_id),
        transporter_name = COALESCE(?, transporter_name),
        transport_doc_no = COALESCE(?, transport_doc_no),
        transport_doc_date = COALESCE(?, transport_doc_date),
        vehicle_no = COALESCE(?, vehicle_no),
        cewb_no = COALESCE(?, cewb_no),
        updated_at = datetime('now')
    WHERE id = ?
  `).run(
    input.ewayBillNo !== undefined ? input.ewayBillNo : null,
    input.transportMode !== undefined ? input.transportMode : null,
    input.supplyType !== undefined ? input.supplyType : null,
    input.transactionType !== undefined ? input.transactionType : null,
    input.approxDistanceKm !== undefined ? input.approxDistanceKm : null,
    input.ewayGeneratedAt !== undefined ? input.ewayGeneratedAt : null,
    input.ewayValidUpto !== undefined ? input.ewayValidUpto : null,
    input.transporterId !== undefined ? input.transporterId : null,
    input.transporterName !== undefined ? input.transporterName : null,
    input.transportDocNo !== undefined ? input.transportDocNo : null,
    input.transportDocDate !== undefined ? input.transportDocDate : null,
    input.vehicleNo !== undefined ? input.vehicleNo : null,
    input.cewbNo !== undefined ? input.cewbNo : null,
    invoiceId
  );

  recordAudit({
    actorId: actor.id,
    actorRole: actor.role,
    locationId: existing.godown_id,
    action: 'INVOICE_DISPATCH_UPDATED',
    entityType: 'INVOICE',
    entityId: invoiceId,
    details: { invoiceNumber: existing.invoice_number, ...input },
  });

  return getInvoiceById(invoiceId, actor);
}

export function getPosContext(actor: AuthenticatedUser) {
  const db = getDb();

  let branch: any = null;
  if (actor.branchId) {
    branch = db.prepare('SELECT * FROM branches WHERE id = ?').get(actor.branchId);
  }
  if (!branch && actor.locationId) {
    const loc = db.prepare('SELECT branch_id FROM locations WHERE id = ?').get(actor.locationId) as { branch_id: string | null } | undefined;
    if (loc?.branch_id) {
      branch = db.prepare('SELECT * FROM branches WHERE id = ?').get(loc.branch_id);
    }
  }
  if (!branch && actor.role !== 'STAFF' && actor.role !== 'GODOWN_STAFF') {
    branch = db.prepare('SELECT * FROM branches WHERE is_active = 1 ORDER BY created_at ASC LIMIT 1').get();
  }
  if (!branch) {
    if (actor.role === 'STAFF' || actor.role === 'GODOWN_STAFF') {
      throw new AppError(403, 'Staff user is not assigned to any branch');
    }
    branch = {
      id: 'branch_default',
      code: 'BR-MAIN',
      name: 'Main Wholesale Branch',
      address: 'Kolkata',
      city: 'Kolkata',
      pincode: '700001',
      gstin: null,
      is_active: 1,
    };
  }

  const isHubScoped = (actor.role === 'STAFF' || actor.role === 'GODOWN_STAFF' || actor.role === 'LOCATION_ADMIN') && Boolean(actor.locationId);

  let godowns: any[] = [];
  if (isHubScoped && actor.locationId) {
    godowns = db
      .prepare('SELECT * FROM locations WHERE id = ? AND is_active = 1')
      .all(actor.locationId) as any[];
  } else {
    godowns = db
      .prepare('SELECT * FROM locations WHERE branch_id = ? AND is_active = 1 ORDER BY name ASC')
      .all(branch.id) as any[];
    if (godowns.length === 0) {
      godowns = db.prepare('SELECT * FROM locations WHERE is_active = 1 ORDER BY name ASC').all() as any[];
    }
  }

  const categories = db.prepare('SELECT * FROM categories ORDER BY sort_order ASC').all() as any[];

  const products = db
    .prepare('SELECT * FROM products WHERE is_active = 1 ORDER BY name ASC')
    .all() as any[];

  const itemRates = db.prepare('SELECT * FROM item_rates WHERE is_active = 1').all() as any[];
  const ratesByProduct = new Map<string, any[]>();
  for (const r of itemRates) {
    const arr = ratesByProduct.get(r.product_id) ?? [];
    arr.push({
      id: r.id,
      productId: r.product_id,
      unitType: r.unit_type,
      isLoose: r.is_loose === 1,
      baseUnit: r.base_unit,
      conversionFactor: r.conversion_factor,
      sellingPricePaise: r.selling_price_paise,
      hsnCode: r.hsn_code,
      gstRatePercent: r.gst_rate_percent,
      isActive: r.is_active === 1,
      createdAt: r.created_at,
      updatedAt: r.updated_at,
    });
    ratesByProduct.set(r.product_id, arr);
  }

  const gpRows = db
    .prepare('SELECT * FROM godown_products WHERE is_enabled = 1')
    .all() as any[];
  const fallbackRateByProduct = new Map<string, any>();
  for (const gp of gpRows) {
    if (!fallbackRateByProduct.has(gp.product_id)) {
      const unitUpper = String(gp.sales_unit || 'BAG').toUpperCase();
      const unitType = ['BOX', 'BAG', 'KG', 'G', 'LITER', 'ML', 'PIECE'].includes(unitUpper)
        ? unitUpper
        : 'BAG';
      fallbackRateByProduct.set(gp.product_id, {
        id: null,
        productId: gp.product_id,
        unitType,
        isLoose: unitType === 'KG' || unitType === 'G' || unitType === 'LITER' || unitType === 'ML',
        baseUnit: gp.base_unit === 'L' ? 'liter' : 'kg',
        conversionFactor: Number((gp.conversion_factor_millis / 1000).toFixed(4)) || 1,
        sellingPricePaise: gp.rate_paise,
        hsnCode: null,
        gstRatePercent: 0,
        isActive: true,
      });
    }
  }

  const invRows =
    isHubScoped && actor.locationId
      ? (db.prepare('SELECT location_id, product_id, available_qty FROM inventory WHERE location_id = ?').all(actor.locationId) as any[])
      : (db.prepare('SELECT location_id, product_id, available_qty FROM inventory').all() as any[]);
  const stockMap = new Map<string, Record<string, number>>();
  for (const inv of invRows) {
    const rec = stockMap.get(inv.product_id) ?? {};
    rec[inv.location_id] = inv.available_qty;
    stockMap.set(inv.product_id, rec);
  }

  const custSql =
    isHubScoped && actor.locationId
      ? `
      SELECT u.id, u.name, u.phone, u.customer_type, u.credit_limit_paise, u.current_due_paise,
             c.customer_code, c.shop_name, c.owner_name, c.gstin, COALESCE(c.account_type, 'REGULAR_B2B') as account_type,
             COALESCE(c.default_location_id, u.location_id) as default_location_id
      FROM users u
      LEFT JOIN customers c ON c.user_id = u.id
      WHERE u.role = 'CUSTOMER' AND u.is_active = 1 AND COALESCE(c.is_archived, 0) = 0
        AND COALESCE(c.default_location_id, u.location_id) = ?
      ORDER BY u.name ASC
    `
      : `
      SELECT u.id, u.name, u.phone, u.customer_type, u.credit_limit_paise, u.current_due_paise,
             c.customer_code, c.shop_name, c.owner_name, c.gstin, COALESCE(c.account_type, 'REGULAR_B2B') as account_type,
             COALESCE(c.default_location_id, u.location_id) as default_location_id
      FROM users u
      LEFT JOIN customers c ON c.user_id = u.id
      WHERE u.role = 'CUSTOMER' AND u.is_active = 1 AND COALESCE(c.is_archived, 0) = 0
      ORDER BY u.name ASC
    `;
  const customers = (
    isHubScoped && actor.locationId
      ? db.prepare(custSql).all(actor.locationId)
      : db.prepare(custSql).all()
  ) as any[];

  return {
    branch: {
      id: branch.id,
      code: branch.code,
      name: branch.name,
      address: branch.address,
      city: branch.city,
      pincode: branch.pincode,
      gstin: branch.gstin ?? null,
      isActive: branch.is_active === 1,
      createdAt: branch.created_at ?? new Date().toISOString(),
    },
    godowns: godowns.map((g) => ({
      id: g.id,
      name: g.name,
      code: g.code,
      address: g.address,
      branchId: g.branch_id ?? branch.id,
    })),
    categories: categories.map((c) => ({
      id: c.id,
      name: c.name,
      slug: c.slug,
      sortOrder: c.sort_order,
    })),
    products: products.map((p) => {
      const configuredRates = ratesByProduct.get(p.id) ?? [];
      const fallback = fallbackRateByProduct.get(p.id);
      return {
        id: p.id,
        sku: p.sku,
        name: p.name,
        categoryId: p.category_id,
        baseUnit: p.base_unit,
        rates: configuredRates.length > 0 ? configuredRates : fallback ? [fallback] : [],
        stockByGodown: stockMap.get(p.id) ?? {},
      };
    }),
    customers: customers.map((c) => ({
      id: c.id,
      name: c.name,
      phone: c.phone,
      customerCode: c.customer_code ?? null,
      shopName: c.shop_name || c.name,
      ownerName: c.owner_name || c.name,
      gstin: c.gstin ?? null,
      accountType: c.account_type || 'REGULAR_B2B',
      customerType: c.customer_type || 'DAILY',
      defaultLocationId: c.default_location_id ?? null,
      creditLimitPaise: c.credit_limit_paise ?? 0,
      currentDuePaise: c.current_due_paise ?? 0,
    })),
  };
}

export function getCustomerDueSummary(actor: AuthenticatedUser) {
  const db = getDb();
  const invConditions = ['i.due_amount_paise > 0'];
  const invParams: any[] = [];

  if (actor.role === 'STAFF' || actor.role === 'GODOWN_STAFF') {
    if (!actor.locationId) throw new AppError(403, 'Staff user is not assigned to any godown');
    invConditions.push('i.godown_id = ?');
    invParams.push(actor.locationId);
  } else if (actor.role === 'LOCATION_ADMIN') {
    if (!actor.locationId) throw new AppError(403, 'Admin is not assigned to any location');
    invConditions.push('i.godown_id = ?');
    invParams.push(actor.locationId);
  }

  const openInvoices = db
    .prepare(`
      SELECT i.id, i.invoice_number, i.customer_id, i.total_amount_paise, i.paid_amount_paise,
             i.due_amount_paise, i.created_at, i.order_type
      FROM invoices i
      WHERE ${invConditions.join(' AND ')}
      ORDER BY i.created_at ASC
    `)
    .all(...invParams) as any[];

  const invoicesByCustomer = new Map<string, any[]>();
  for (const inv of openInvoices) {
    const arr = invoicesByCustomer.get(inv.customer_id) ?? [];
    arr.push({
      id: inv.id,
      invoiceNumber: inv.invoice_number,
      totalAmountPaise: inv.total_amount_paise,
      paidAmountPaise: inv.paid_amount_paise,
      dueAmountPaise: inv.due_amount_paise,
      orderType: inv.order_type,
      createdAt: inv.created_at,
    });
    invoicesByCustomer.set(inv.customer_id, arr);
  }

  const customerRows = db
    .prepare(`
      SELECT u.id, u.name, u.phone, u.customer_type, u.credit_limit_paise, u.current_due_paise,
             c.shop_name, c.owner_name
      FROM users u
      LEFT JOIN customers c ON c.user_id = u.id
      WHERE u.role = 'CUSTOMER' AND u.is_active = 1 AND u.current_due_paise > 0
      ORDER BY u.current_due_paise DESC, u.name ASC
    `)
    .all() as any[];

  return customerRows
    .map((c) => {
      const open = invoicesByCustomer.get(c.id) ?? [];
      return {
        customerId: c.id,
        name: c.name,
        phone: c.phone,
        shopName: c.shop_name || c.name,
        ownerName: c.owner_name || c.name,
        customerType: (c.customer_type || 'DAILY') as 'DAILY' | 'MONTHLY',
        creditLimitPaise: c.credit_limit_paise ?? 0,
        currentDuePaise: c.current_due_paise ?? 0,
        openDueInvoicesCount: open.length,
        openInvoices: open,
      };
    })
    .filter((c) => actor.role === 'SUPER_ADMIN' || c.openDueInvoicesCount > 0 || c.currentDuePaise > 0);
}
