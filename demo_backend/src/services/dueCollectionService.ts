import { v4 as uuidv4 } from 'uuid';
import { getDb } from '../database/db';
import { AppError } from './authService';
import { recordAudit } from './auditService';
import { sseHub } from './sseHub';
import type { UserRole } from '../../../shared/types';

function nextReceiptNo(hubCode: string): string {
  const db = getDb();
  const ymd = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  const seqKey = `RCP-${hubCode.toUpperCase()}-${ymd}`;
  db.prepare(`
    INSERT INTO document_sequences (seq_key, current_val)
    VALUES (?, 0)
    ON CONFLICT(seq_key) DO NOTHING
  `).run(seqKey);
  db.prepare(`UPDATE document_sequences SET current_val = current_val + 1, updated_at = datetime('now') WHERE seq_key = ?`).run(seqKey);
  const row = db.prepare('SELECT current_val FROM document_sequences WHERE seq_key = ?').get(seqKey) as { current_val: number };
  return `RCP-${hubCode.toUpperCase()}-${ymd}-${String(row.current_val).padStart(4, '0')}`;
}

export function getCustomerOpenDueItems(customerId: string, godownId: string) {
  const db = getDb();
  const cust = db
    .prepare(`
      SELECT u.id, u.name, u.phone, u.credit_limit_paise, u.current_due_paise,
             c.customer_code, c.shop_name, c.owner_name, COALESCE(c.account_type, 'REGULAR_B2B') as account_type,
             COALESCE(c.default_location_id, u.location_id) as owner_godown_id
      FROM users u
      LEFT JOIN customers c ON c.user_id = u.id
      WHERE u.id = ? AND u.role = 'CUSTOMER'
    `)
    .get(customerId) as any;

  if (!cust) throw new AppError(404, 'Customer not found');
  if (cust.owner_godown_id !== godownId) {
    throw new AppError(403, 'Access denied: customer belongs to another godown');
  }

  const openInvoices = db
    .prepare(`
      SELECT id, invoice_number, total_amount_paise, paid_amount_paise, due_amount_paise, order_type, created_at
      FROM invoices
      WHERE customer_id = ? AND godown_id = ? AND due_amount_paise > 0
      ORDER BY created_at ASC
    `)
    .all(customerId, godownId) as any[];

  const ledgerRows = db
    .prepare(`
      SELECT id, entry_type, ref_id, amount_signed_paise, note, created_at
      FROM customer_due_ledger
      WHERE customer_id = ? AND godown_id = ?
      ORDER BY created_at ASC
    `)
    .all(customerId, godownId) as any[];

  const totalLedgerDue = Math.max(
    0,
    ledgerRows.reduce((s, r) => s + (r.amount_signed_paise || 0), 0)
  );
  const openInvSum = openInvoices.reduce((s, i) => s + (i.due_amount_paise || 0), 0);

  // Any remaining due beyond open invoices comes from OPENING_BALANCE / non-invoice entries
  const openingRows = ledgerRows.filter((r) => r.entry_type === 'OPENING_BALANCE' && r.amount_signed_paise > 0);
  const items: any[] = [];

  if (totalLedgerDue > openInvSum && openingRows.length > 0) {
    const unpaidOpening = totalLedgerDue - openInvSum;
    const firstOpen = openingRows[0];
    items.push({
      targetType: 'OPENING_BALANCE',
      id: firstOpen.id,
      refNo: firstOpen.ref_id || 'OPENING-BAL',
      totalAmountPaise: firstOpen.amount_signed_paise,
      paidAmountPaise: Math.max(0, firstOpen.amount_signed_paise - unpaidOpening),
      dueAmountPaise: unpaidOpening,
      createdAt: firstOpen.created_at,
      label: firstOpen.note || 'Opening Balance',
    });
  }

  for (const inv of openInvoices) {
    items.push({
      targetType: 'INVOICE',
      id: inv.id,
      refNo: inv.invoice_number,
      totalAmountPaise: inv.total_amount_paise,
      paidAmountPaise: inv.paid_amount_paise,
      dueAmountPaise: inv.due_amount_paise,
      createdAt: inv.created_at,
      orderType: inv.order_type,
      label: inv.invoice_number,
    });
  }

  items.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));

  return {
    customer: {
      customerId: cust.id,
      customerCode: cust.customer_code,
      shopName: cust.shop_name || cust.name,
      ownerName: cust.owner_name || cust.name,
      phone: cust.phone,
      accountType: cust.account_type,
      creditLimitPaise: cust.credit_limit_paise ?? 0,
      totalPendingDuePaise: totalLedgerDue,
    },
    items,
  };
}

export function listCustomersWithDues(godownId: string) {
  const db = getDb();
  const customers = db
    .prepare(`
      SELECT u.id, u.name, u.phone, u.credit_limit_paise, u.current_due_paise,
             c.customer_code, c.shop_name, c.owner_name, COALESCE(c.account_type, 'REGULAR_B2B') as account_type
      FROM users u
      JOIN customers c ON c.user_id = u.id
      WHERE u.role = 'CUSTOMER' AND u.is_active = 1 AND COALESCE(c.is_archived, 0) = 0
        AND COALESCE(c.default_location_id, u.location_id) = ?
      ORDER BY u.name ASC
    `)
    .all(godownId) as any[];

  const today = new Date().toISOString().slice(0, 10);
  const collectedTodayPaise = (
    db
      .prepare(`
        SELECT COALESCE(SUM(total_amount_paise), 0) as total
        FROM due_receipts
        WHERE godown_id = ? AND substr(created_at, 1, 10) = ?
      `)
      .get(godownId, today) as { total: number }
  ).total;

  const list: any[] = [];
  let totalOpenBills = 0;
  let totalPendingDuesPaise = 0;

  for (const c of customers) {
    const detail = getCustomerOpenDueItems(c.id, godownId);
    const pendingPaise = detail.customer.totalPendingDuePaise;
    if (pendingPaise <= 0) continue;

    const invCount = detail.items.filter((i) => i.targetType === 'INVOICE').length;
    const hasOpening = detail.items.some((i) => i.targetType === 'OPENING_BALANCE');
    totalOpenBills += invCount;
    totalPendingDuesPaise += pendingPaise;

    list.push({
      customerId: c.id,
      customerCode: detail.customer.customerCode,
      shopName: detail.customer.shopName,
      ownerName: detail.customer.ownerName,
      phone: c.phone,
      phoneInvalid: !/^[6-9]\d{9}$/.test(String(c.phone || '').replace(/\D/g, '')),
      accountType: detail.customer.accountType,
      creditLimitPaise: c.credit_limit_paise ?? 0,
      totalPendingDuePaise: pendingPaise,
      openBillsCount: invCount,
      hasOpeningBalance: hasOpening,
      oldestDueDate: detail.items[0]?.createdAt ?? null,
      openItems: detail.items,
    });
  }

  return {
    items: list,
    kpis: {
      customersWithDues: list.length,
      totalOpenBills,
      totalPendingDuesPaise,
      collectedTodayPaise,
    },
  };
}

export interface CollectDueInput {
  godownId: string;
  customerId: string;
  allocationMode: 'SPECIFIC' | 'FIFO';
  targetId?: string;
  idempotencyKey: string;
  payments: {
    paymentMode: 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE';
    amountPaise: number;
    referenceNo?: string;
  }[];
  note?: string;
  actorId: string;
  actorRole: UserRole;
}

export function collectDueTransaction(input: CollectDueInput) {
  const db = getDb();

  if (!input.payments || input.payments.length === 0) {
    throw new AppError(422, 'At least one payment leg is required');
  }

  const totalPaymentPaise = input.payments.reduce((s, p) => s + Math.round(p.amountPaise), 0);
  if (!(totalPaymentPaise > 0)) {
    throw new AppError(422, 'Total payment amount must be greater than ₹0');
  }

  for (const p of input.payments) {
    if (p.paymentMode !== 'CASH' && !p.referenceNo?.trim()) {
      throw new AppError(422, `Reference / UTR No. is required for ${p.paymentMode}`);
    }
  }

  let receiptOut: any = null;

  db.transaction(() => {
    const existing = db
      .prepare('SELECT * FROM due_receipts WHERE idempotency_key = ?')
      .get(input.idempotencyKey) as any;
    if (existing) {
      receiptOut = getReceiptDetail(existing.receipt_no, input.godownId);
      return;
    }

    const loc = db.prepare('SELECT id, code, name FROM locations WHERE id = ?').get(input.godownId) as
      | { id: string; code: string; name: string }
      | undefined;
    if (!loc) throw new AppError(404, 'Godown not found');

    const open = getCustomerOpenDueItems(input.customerId, input.godownId);
    const previousDuePaise = open.customer.totalPendingDuePaise;

    if (previousDuePaise <= 0) {
      throw new AppError(422, 'Customer has no pending due to collect');
    }
    if (totalPaymentPaise > previousDuePaise) {
      throw new AppError(422, `Payment (₹${(totalPaymentPaise / 100).toFixed(2)}) exceeds total pending due (₹${(previousDuePaise / 100).toFixed(2)})`);
    }

    const allocationsToApply: { item: any; applyPaise: number }[] = [];

    if (input.allocationMode === 'SPECIFIC') {
      const target = open.items.find((it) => it.id === input.targetId);
      if (!target) throw new AppError(404, 'Selected unpaid bill or opening balance not found');
      if (totalPaymentPaise > target.dueAmountPaise) {
        throw new AppError(
          422,
          `Payment exceeds selected item due (₹${(target.dueAmountPaise / 100).toFixed(2)})`
        );
      }
      allocationsToApply.push({ item: target, applyPaise: totalPaymentPaise });
    } else {
      // FIFO oldest-first
      let remaining = totalPaymentPaise;
      for (const item of open.items) {
        if (remaining <= 0) break;
        const apply = Math.min(remaining, item.dueAmountPaise);
        if (apply > 0) {
          allocationsToApply.push({ item, applyPaise: apply });
          remaining -= apply;
        }
      }
    }

    const receiptId = uuidv4();
    const receiptNo = nextReceiptNo(loc.code);
    const remainingDuePaise = Math.max(0, previousDuePaise - totalPaymentPaise);

    db.prepare(`
      INSERT INTO due_receipts (
        id, receipt_no, idempotency_key, godown_id, customer_id, allocation_mode,
        total_amount_paise, previous_due_paise, remaining_due_paise, note, collected_by
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      receiptId,
      receiptNo,
      input.idempotencyKey,
      input.godownId,
      input.customerId,
      input.allocationMode,
      totalPaymentPaise,
      previousDuePaise,
      remainingDuePaise,
      input.note?.trim() || null,
      input.actorId
    );

    const primaryMode = input.payments.length > 1 ? 'CASH' : input.payments[0].paymentMode;
    const primaryRef = input.payments.find((p) => p.referenceNo?.trim())?.referenceNo?.trim() || null;

    for (const p of input.payments) {
      db.prepare(`
        INSERT INTO due_receipt_payments (id, receipt_id, payment_mode, amount_paise, reference_no)
        VALUES (?, ?, ?, ?, ?)
      `).run(uuidv4(), receiptId, p.paymentMode, Math.round(p.amountPaise), p.referenceNo?.trim() || null);
    }

    for (const { item, applyPaise } of allocationsToApply) {
      db.prepare(`
        INSERT INTO due_receipt_allocations (
          id, receipt_id, target_type, invoice_id, ledger_entry_id, ref_no, applied_amount_paise
        ) VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(
        uuidv4(),
        receiptId,
        item.targetType,
        item.targetType === 'INVOICE' ? item.id : null,
        item.targetType === 'OPENING_BALANCE' ? item.id : null,
        item.refNo,
        applyPaise
      );

      if (item.targetType === 'INVOICE') {
        const inv = db.prepare('SELECT id, total_amount_paise, paid_amount_paise, due_amount_paise FROM invoices WHERE id = ?').get(item.id) as any;
        const nextPaid = (inv.paid_amount_paise || 0) + applyPaise;
        const nextDue = Math.max(0, inv.total_amount_paise - nextPaid);
        db.prepare(`
          UPDATE invoices
          SET paid_amount_paise = ?, due_amount_paise = ?, updated_at = datetime('now')
          WHERE id = ?
        `).run(nextPaid, nextDue, inv.id);

        const mappedMode = primaryMode === 'CHEQUE' ? 'BANK_TRANSFER' : primaryMode;
        db.prepare(`
          INSERT INTO invoice_payments (
            id, invoice_id, customer_id, payment_mode, amount_paise, reference_no, is_due_collection, notes, collected_by
          ) VALUES (?, ?, ?, ?, ?, ?, 1, ?, ?)
        `).run(
          uuidv4(),
          inv.id,
          input.customerId,
          mappedMode,
          applyPaise,
          primaryRef,
          `${receiptNo}${input.note ? ` · ${input.note.trim()}` : ''}`,
          input.actorId
        );
      }

      const actorRow = db.prepare('SELECT name, staff_code FROM users WHERE id = ?').get(input.actorId) as
        | { name: string; staff_code: string | null }
        | undefined;

      db.prepare(`
        INSERT INTO customer_due_ledger (
          id, customer_id, godown_id, entry_type, ref_type, ref_id, amount_signed_paise, note, created_by,
          created_by_user_id, created_by_name, created_by_code
        ) VALUES (?, ?, ?, 'PAYMENT_RECEIVED', 'PAYMENT', ?, ?, ?, ?, ?, ?, ?)
      `).run(
        uuidv4(),
        input.customerId,
        input.godownId,
        receiptNo,
        -applyPaise,
        `Due receipt ${receiptNo} (${item.refNo})${input.note ? ` · ${input.note.trim()}` : ''}`,
        input.actorId,
        input.actorId,
        actorRow?.name ?? null,
        actorRow?.staff_code ?? null
      );
    }

    db.prepare(`
      UPDATE users
      SET current_due_paise = ?, updated_at = datetime('now')
      WHERE id = ?
    `).run(remainingDuePaise, input.customerId);

    recordAudit({
      actorId: input.actorId,
      actorRole: input.actorRole,
      locationId: input.godownId,
      action: 'DUE_RECEIPT_COLLECTED',
      entityType: 'DUE_RECEIPT',
      entityId: receiptNo,
      details: {
        customerId: input.customerId,
        totalPaymentPaise,
        previousDuePaise,
        remainingDuePaise,
        allocationMode: input.allocationMode,
      },
    });

    receiptOut = getReceiptDetail(receiptNo, input.godownId);
  })();

  sseHub.broadcast({ type: 'STOCK_UPDATED', locationId: input.godownId, timestamp: new Date().toISOString() });
  return { receipt: receiptOut };
}

export function listDueReceipts(filters: {
  godownId: string;
  search?: string;
  mode?: string;
  dateFrom?: string;
  dateTo?: string;
  page?: number;
  limit?: number;
}) {
  const db = getDb();
  const rows = db
    .prepare(`
      SELECT dr.*, u.name as customer_name, u.phone as customer_phone,
             c.shop_name, c.customer_code, cb.name as collected_by_name,
             l.name as godown_name, l.code as godown_code
      FROM due_receipts dr
      JOIN users u ON dr.customer_id = u.id
      LEFT JOIN customers c ON c.user_id = u.id
      JOIN users cb ON dr.collected_by = cb.id
      JOIN locations l ON dr.godown_id = l.id
      WHERE dr.godown_id = ?
      ORDER BY dr.created_at DESC
      LIMIT 300
    `)
    .all(filters.godownId) as any[];

  const enriched = rows.map((r) => {
    const payments = db.prepare('SELECT * FROM due_receipt_payments WHERE receipt_id = ?').all(r.id) as any[];
    const allocations = db.prepare('SELECT * FROM due_receipt_allocations WHERE receipt_id = ?').all(r.id) as any[];
    return {
      ...r,
      shopName: r.shop_name || r.customer_name,
      payments,
      allocations,
    };
  });

  let filtered = enriched;
  if (filters.mode) {
    if (filters.mode === 'SPLIT') filtered = filtered.filter((r) => r.payments.length > 1);
    else filtered = filtered.filter((r) => r.payments.some((p: any) => p.payment_mode === filters.mode));
  }
  if (filters.dateFrom) filtered = filtered.filter((r) => r.created_at.slice(0, 10) >= filters.dateFrom!);
  if (filters.dateTo) filtered = filtered.filter((r) => r.created_at.slice(0, 10) <= filters.dateTo!);
  if (filters.search?.trim()) {
    const q = filters.search.trim().toLowerCase();
    filtered = filtered.filter(
      (r) =>
        r.receipt_no.toLowerCase().includes(q) ||
        r.shopName.toLowerCase().includes(q) ||
        (r.customer_phone || '').toLowerCase().includes(q) ||
        r.payments.some((p: any) => (p.reference_no || '').toLowerCase().includes(q))
    );
  }

  const total = filtered.length;
  const limit = filters.limit && [10, 15, 25, 50].includes(filters.limit) ? filters.limit : 15;
  const total_pages = Math.max(1, Math.ceil(total / limit));
  const page = Math.min(Math.max(1, filters.page || 1), total_pages);
  const items = filtered.slice((page - 1) * limit, page * limit);

  return { items, pagination: { page, limit, total, total_pages } };
}

export function getReceiptDetail(receiptNo: string, godownId: string) {
  const db = getDb();
  const r = db
    .prepare(`
      SELECT dr.*, u.name as customer_name, u.phone as customer_phone,
             c.shop_name, c.customer_code, cb.name as collected_by_name,
             l.name as godown_name, l.code as godown_code, l.address as godown_address
      FROM due_receipts dr
      JOIN users u ON dr.customer_id = u.id
      LEFT JOIN customers c ON c.user_id = u.id
      JOIN users cb ON dr.collected_by = cb.id
      JOIN locations l ON dr.godown_id = l.id
      WHERE dr.receipt_no = ?
    `)
    .get(receiptNo) as any;

  if (!r) throw new AppError(404, 'Receipt not found');
  if (r.godown_id !== godownId) {
    throw new AppError(403, 'Access denied: receipt belongs to another godown');
  }

  const payments = db.prepare('SELECT * FROM due_receipt_payments WHERE receipt_id = ?').all(r.id);
  const allocations = db.prepare('SELECT * FROM due_receipt_allocations WHERE receipt_id = ?').all(r.id);

  return {
    ...r,
    shopName: r.shop_name || r.customer_name,
    payments,
    allocations,
  };
}
