import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  FileText,
  MapPin,
  Minus,
  Plus,
  Printer,
  Search,
  ShoppingCart,
  Trash2,
  Truck,
  UserPlus,
  X,
} from 'lucide-react';
import { adminApi, formatRupees, rupeesInputToPaise } from '../services/api';
import { ModalCard } from '../components/ModalCard';
import { CustomerAddDrawer } from '../components/CustomerAddDrawer';
import { ProductPhoto } from '../components/ProductPhoto';
import { formatUnitQty } from '../utils/unitFormat';
import { printAdminA4Invoice, printAdminThermal80mm } from '../utils/printInvoice';

const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  WALKIN_CASH: 'Walk-In Cash',
  REGULAR_B2B: 'Regular B2B',
  CREDIT_B2B: 'Credit B2B',
  HORECA: 'HoReCa',
  DAILY: 'Regular B2B',
  MONTHLY: 'Credit B2B',
};

function shortCategoryLabel(name: string): string {
  const lower = name.toLowerCase();
  if (lower.includes('pulses') || lower.includes('dal')) return 'Pulses';
  if (lower.includes('basmati') || lower.includes('kamini')) return 'Basmati';
  if (lower.includes('miniket') || lower.includes('jeerakati') || lower.includes('ratna')) return 'Rice';
  if (lower.includes('potato') || lower.includes('onion') || lower.includes('atta')) return 'Staples';
  if (lower.includes('oil')) return 'Edible Oils';
  return name.length > 16 ? `${name.slice(0, 14)}…` : name;
}

function formatUnitDisplay(qty: number, unitType: string, conversionFactor?: number, baseUnit?: string): string {
  const cleanUnit = (unitType || 'Unit').trim();
  const titleUnit = cleanUnit.charAt(0).toUpperCase() + cleanUnit.slice(1).toLowerCase();
  const qtyText = formatUnitQty(qty, titleUnit);
  if (conversionFactor && conversionFactor > 1 && baseUnit) {
    return `${qtyText} (${conversionFactor} ${baseUnit})`;
  }
  return qtyText;
}

function formatSingleUnitLabel(unitType: string, conversionFactor?: number, baseUnit?: string): string {
  const cleanUnit = (unitType || 'Unit').trim();
  const titleUnit = cleanUnit.charAt(0).toUpperCase() + cleanUnit.slice(1).toLowerCase();
  if (conversionFactor && conversionFactor > 1 && baseUnit) {
    return `${titleUnit} (${conversionFactor} ${baseUnit})`;
  }
  return titleUnit;
}

function makeIdempotencyKey(): string {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return `adm-ord-${crypto.randomUUID()}`;
  }
  return `adm-ord-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

function fmtDateTimeIn(raw?: string | null): string {
  if (!raw) return '—';
  const norm = raw.includes('T') ? (raw.endsWith('Z') ? raw : `${raw}Z`) : `${raw.replace(' ', 'T')}Z`;
  const d = new Date(norm);
  if (Number.isNaN(d.getTime())) return raw;
  const datePart = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d);
  const timePart = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
  return `${datePart} ${timePart}`;
}

export interface AdminAssistedOrderPageProps {
  token: string;
  locationId?: string | null;
  userRole?: string;
  initialCustomerId?: string;
  onDataChanged?: () => void;
  onNavigateBookings?: () => void;
}

export function AdminAssistedOrderPage({
  token,
  locationId,
  userRole,
  initialCustomerId,
  onDataChanged,
  onNavigateBookings,
}: AdminAssistedOrderPageProps) {
  const isSuperAdmin = userRole === 'SUPER_ADMIN';

  const [context, setContext] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Scoped Hub
  const [godownId, setGodownId] = useState('');
  const [pendingHubSwitchId, setPendingHubSwitchId] = useState<string | null>(null);

  // Customer Searchable Combobox + Modals
  const [customerSearch, setCustomerSearch] = useState('');
  const [comboOpen, setComboOpen] = useState(false);
  const [customerId, setCustomerId] = useState(initialCustomerId || '');
  const comboRef = useRef<HTMLDivElement>(null);
  const [showAddCustomerModal, setShowAddCustomerModal] = useState(false);
  const [dueStatementModalOpen, setDueStatementModalOpen] = useState(false);
  const [dueStatementData, setDueStatementData] = useState<any | null>(null);
  const [loadingDueStatement, setLoadingDueStatement] = useState(false);

  // Product Picker
  const [productSearch, setProductSearch] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState('ALL');
  const [inStockOnly, setInStockOnly] = useState(false);
  const [unitPickerProduct, setUnitPickerProduct] = useState<any | null>(null);
  const [unitPickerRateIdx, setUnitPickerRateIdx] = useState(0);
  const [unitPickerQty, setUnitPickerQty] = useState('1');

  // Cart & Fulfillment
  const [lines, setLines] = useState<any[]>([]);
  const [confirmClearOpen, setConfirmClearOpen] = useState(false);
  const [fulfillmentType, setFulfillmentType] = useState<'DELIVERY' | 'PICKUP'>('DELIVERY');
  const [deliveryFeeInput, setDeliveryFeeInput] = useState('0');
  const [lastDeliveryInput, setLastDeliveryInput] = useState('0');
  const [deliveryNote, setDeliveryNote] = useState('');
  const [orderNote, setOrderNote] = useState('');

  // Payment
  const [paymentMode, setPaymentMode] = useState<'CASH' | 'UPI' | 'BANK_TRANSFER' | 'SPLIT' | 'FULL_DUE'>('CASH');
  const [paymentRef, setPaymentRef] = useState('');
  const [cashPaidInput, setCashPaidInput] = useState('');
  const [upiPaidInput, setUpiPaidInput] = useState('');

  // Submission & Post-Order
  const [idempotencyKey, setIdempotencyKey] = useState(makeIdempotencyKey);
  const [submitting, setSubmitting] = useState(false);
  const [creditBreachInfo, setCreditBreachInfo] = useState<{
    currentDuePaise: number;
    creditLimitPaise: number;
    projectedDuePaise: number;
  } | null>(null);
  const [createdInvoice, setCreatedInvoice] = useState<any | null>(null);
  const [copiedInvNo, setCopiedInvNo] = useState(false);

  const loadContext = useCallback(
    async (selectCustomerId?: string) => {
      setLoading(true);
      setError(null);
      try {
        const res = await adminApi.getPosContext(token);
        setContext(res);
        const resolvedGodown =
          (!isSuperAdmin && locationId
            ? res.godowns?.find((g: any) => g.id === locationId)
            : null) ||
          (godownId ? res.godowns?.find((g: any) => g.id === godownId) : null) ||
          (locationId ? res.godowns?.find((g: any) => g.id === locationId) : null) ||
          res.godowns?.[0];
        if (resolvedGodown) {
          setGodownId(resolvedGodown.id);
        }
        if (selectCustomerId) {
          setCustomerId(selectCustomerId);
        } else if (initialCustomerId && res.customers?.some((c: any) => c.id === initialCustomerId)) {
          setCustomerId(initialCustomerId);
        }
      } catch (e: any) {
        setError(e.message || 'Failed to load Create Order workspace');
      } finally {
        setLoading(false);
      }
    },
    [token, isSuperAdmin, locationId, godownId, initialCustomerId]
  );

  useEffect(() => {
    void loadContext();
  }, [token]);

  useEffect(() => {
    if (initialCustomerId) {
      setCustomerId(initialCustomerId);
    }
  }, [initialCustomerId]);

  useEffect(() => {
    const onDocClick = (e: MouseEvent) => {
      if (comboRef.current && !comboRef.current.contains(e.target as Node)) {
        setComboOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocClick);
    return () => document.removeEventListener('mousedown', onDocClick);
  }, []);

  const activeGodown = useMemo(
    () => (context?.godowns || []).find((g: any) => g.id === godownId) || context?.godowns?.[0] || null,
    [context, godownId]
  );

  // Hub-scoped customers (backend already isolates Hub Admin; for Super Admin also filter by active godown)
  const hubCustomers = useMemo(() => {
    const all = context?.customers || [];
    if (!godownId) return all;
    return all.filter((c: any) => !c.defaultLocationId || c.defaultLocationId === godownId);
  }, [context, godownId]);

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return hubCustomers;
    return hubCustomers.filter(
      (c: any) =>
        String(c.shopName || '').toLowerCase().includes(q) ||
        String(c.ownerName || '').toLowerCase().includes(q) ||
        String(c.phone || '').includes(q) ||
        String(c.customerCode || '').toLowerCase().includes(q)
    );
  }, [hubCustomers, customerSearch]);

  const selectedCustomer = useMemo(
    () => hubCustomers.find((c: any) => c.id === customerId) || null,
    [hubCustomers, customerId]
  );

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    return (context?.products || []).filter((p: any) => {
      if (selectedCategoryId !== 'ALL' && p.categoryId !== selectedCategoryId) return false;
      const avail = Number(p.stockByGodown?.[godownId] ?? 0);
      if (inStockOnly && avail <= 0) return false;
      if (q && !String(p.name || '').toLowerCase().includes(q) && !String(p.sku || '').toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [context, productSearch, selectedCategoryId, inStockOnly, godownId]);

  const subtotalPaise = useMemo(
    () => lines.reduce((sum, l) => sum + Math.round(l.qty * l.unitPricePaise), 0),
    [lines]
  );

  const deliveryFeeInvalid =
    fulfillmentType === 'DELIVERY' &&
    deliveryFeeInput.trim() !== '' &&
    (Number.isNaN(Number(deliveryFeeInput)) || Number(deliveryFeeInput) < 0);

  const deliveryFeePaise =
    fulfillmentType === 'PICKUP'
      ? 0
      : deliveryFeeInvalid
      ? 0
      : rupeesInputToPaise(deliveryFeeInput || '0');

  const grandTotalPaise = subtotalPaise + deliveryFeePaise;

  const cashPaidPaise =
    paymentMode === 'CASH'
      ? grandTotalPaise
      : paymentMode === 'SPLIT'
      ? rupeesInputToPaise(cashPaidInput || '0')
      : 0;
  const upiPaidPaise =
    paymentMode === 'UPI' || paymentMode === 'BANK_TRANSFER'
      ? grandTotalPaise
      : paymentMode === 'SPLIT'
      ? rupeesInputToPaise(upiPaidInput || '0')
      : 0;

  const paidNowPaise = cashPaidPaise + upiPaidPaise;
  const isOverpaid = paymentMode === 'SPLIT' && paidNowPaise > grandTotalPaise;
  const thisOrderDuePaise = Math.max(0, grandTotalPaise - paidNowPaise);
  const previousDuePaise = Number(selectedCustomer?.currentDuePaise ?? 0);
  const totalDueAfterPaise = previousDuePaise + thisOrderDuePaise;

  const requiresRef =
    paymentMode === 'UPI' ||
    paymentMode === 'BANK_TRANSFER' ||
    (paymentMode === 'SPLIT' && upiPaidPaise > 0);
  const missingRef = requiresRef && !paymentRef.trim();

  function handleRequestHubSwitch(nextGodownId: string) {
    if (nextGodownId === godownId) return;
    if (lines.length > 0 || customerId) {
      setPendingHubSwitchId(nextGodownId);
      return;
    }
    setGodownId(nextGodownId);
  }

  function confirmHubSwitch() {
    if (!pendingHubSwitchId) return;
    setGodownId(pendingHubSwitchId);
    setLines([]);
    setCustomerId('');
    setCustomerSearch('');
    setPendingHubSwitchId(null);
  }

  function handleFulfillmentToggle(next: 'DELIVERY' | 'PICKUP') {
    if (next === fulfillmentType) return;
    if (next === 'PICKUP') {
      setLastDeliveryInput(deliveryFeeInput);
      setDeliveryFeeInput('0');
    } else {
      setDeliveryFeeInput(lastDeliveryInput || '0');
    }
    setFulfillmentType(next);
  }

  function addProductWithRate(prod: any, rate: any, addQty: number) {
    const availBase = Number(prod.stockByGodown?.[godownId] ?? 0);
    if (availBase <= 0 || !rate) return;
    const conv = Number(rate.conversionFactor || 1);
    const maxUnits = rate.isLoose ? Number((availBase / conv).toFixed(3)) : Math.floor(availBase / conv);
    if (maxUnits <= 0) {
      setError(`Insufficient stock for ${prod.name} (${rate.unitType})`);
      return;
    }

    const lineKey = `${prod.id}:${rate.id || rate.unitType}`;
    setError(null);
    setLines((prev) => {
      const idx = prev.findIndex((l) => l.key === lineKey);
      if (idx >= 0) {
        const existing = prev[idx];
        const nextQty = Math.min(maxUnits, Number((existing.qty + addQty).toFixed(3)));
        const copy = [...prev];
        copy[idx] = { ...existing, qty: nextQty, maxUnits };
        return copy;
      }
      const initialQty = Math.min(maxUnits, addQty);
      return [
        ...prev,
        {
          key: lineKey,
          productId: prod.id,
          sku: prod.sku,
          productName: prod.name,
          itemRateId: rate.id || null,
          unitType: rate.unitType,
          isLoose: Boolean(rate.isLoose),
          conversionFactor: conv,
          baseUnit: prod.baseUnit || 'kg',
          unitPricePaise: rate.sellingPricePaise,
          qty: initialQty,
          maxUnits,
        },
      ];
    });
  }

  function updateLineQty(lineKey: string, nextRaw: number) {
    if (Number.isNaN(nextRaw)) return;
    setLines((prev) =>
      prev
        .map((l) => {
          if (l.key !== lineKey) return l;
          const clamped = Math.min(l.maxUnits, Math.max(0, Number(nextRaw.toFixed(3))));
          return { ...l, qty: clamped };
        })
        .filter((l) => l.qty > 0)
    );
  }

  function removeLine(lineKey: string) {
    setLines((prev) => prev.filter((l) => l.key !== lineKey));
  }

  async function openDueStatement() {
    if (!selectedCustomer) return;
    setDueStatementModalOpen(true);
    setLoadingDueStatement(true);
    try {
      const dues = await adminApi.getHubCustomerDues(token, selectedCustomer.id, 1, 25);
      setDueStatementData(dues);
    } catch (e: any) {
      setError(e.message || 'Failed to load customer due statement');
    } finally {
      setLoadingDueStatement(false);
    }
  }

  async function submitOrder(confirmCreditOverride = false) {
    if (!context?.branch || !godownId) return;
    if (!selectedCustomer) {
      setError('Please select a customer before placing the order.');
      return;
    }
    if (lines.length === 0) {
      setError('Add at least one in-stock product to the order.');
      return;
    }
    if (deliveryFeeInvalid) {
      setError('Delivery Charge cannot be negative.');
      return;
    }
    if (isOverpaid) {
      setError('Split payment (Cash + UPI) cannot exceed Grand Total.');
      return;
    }
    if (missingRef) {
      setError('Reference / UTR No. is required for UPI or Bank Transfer.');
      return;
    }

    const payments: any[] = [];
    if (cashPaidPaise > 0) {
      payments.push({ paymentMode: 'CASH', amountPaise: cashPaidPaise });
    }
    if (upiPaidPaise > 0) {
      payments.push({
        paymentMode: paymentMode === 'BANK_TRANSFER' ? 'BANK_TRANSFER' : 'UPI',
        amountPaise: upiPaidPaise,
        referenceNo: paymentRef.trim() || null,
      });
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await adminApi.createPosInvoice(token, {
        branchId: context.branch.id,
        godownId,
        customerId: selectedCustomer.id,
        orderType: 'ADMIN_ASSISTED',
        fulfillmentType,
        deliveryFeePaise: fulfillmentType === 'PICKUP' ? 0 : deliveryFeePaise,
        deliveryNote: fulfillmentType === 'DELIVERY' ? deliveryNote.trim() || null : null,
        idempotencyKey,
        confirmCreditOverride,
        isTaxEnabled: false,
        notes: orderNote.trim() || null,
        items: lines.map((l) => ({
          productId: l.productId,
          itemRateId: l.itemRateId,
          qty: l.qty,
          unitType: l.unitType,
          isLoose: l.isLoose,
          conversionFactor: l.conversionFactor,
          unitPricePaise: l.unitPricePaise,
        })),
        payments,
      });

      setCreditBreachInfo(null);
      setCreatedInvoice(res.invoice);
      onDataChanged?.();
      await loadContext(selectedCustomer.id);
    } catch (err: any) {
      if (err?.status === 409 && err?.code === 'CREDIT_LIMIT_EXCEEDED') {
        setCreditBreachInfo({
          currentDuePaise: err.currentDuePaise ?? previousDuePaise,
          creditLimitPaise: err.creditLimitPaise ?? selectedCustomer.creditLimitPaise ?? 0,
          projectedDuePaise: err.projectedDuePaise ?? totalDueAfterPaise,
        });
      } else {
        setError(err.message || 'Failed to place order');
      }
    } finally {
      setSubmitting(false);
    }
  }

  function resetForNewOrder() {
    setCreatedInvoice(null);
    setLines([]);
    setFulfillmentType('DELIVERY');
    setDeliveryFeeInput('0');
    setLastDeliveryInput('0');
    setDeliveryNote('');
    setOrderNote('');
    setPaymentMode('CASH');
    setPaymentRef('');
    setCashPaidInput('');
    setUpiPaidInput('');
    setIdempotencyKey(makeIdempotencyKey());
    setCopiedInvNo(false);
  }

  if (loading && !context) {
    return (
      <div className="card" style={{ padding: 32, textAlign: 'center', color: 'var(--pos-muted)' }}>
        Loading Create Order workspace...
      </div>
    );
  }

  const canSubmit =
    !submitting &&
    Boolean(selectedCustomer) &&
    lines.length > 0 &&
    !deliveryFeeInvalid &&
    !isOverpaid &&
    !missingRef;

  const ctaLabel = submitting
    ? 'Placing Order...'
    : thisOrderDuePaise > 0
    ? `Place Order · ${formatRupees(thisOrderDuePaise)} Due`
    : `Confirm & Place Order · ${formatRupees(grandTotalPaise)}`;

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      {/* Header */}
      <div
        className="card"
        style={{
          padding: '16px 20px',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
        }}
      >
        <div>
          <h2 style={{ margin: 0, fontSize: 19, fontWeight: 800, color: 'var(--pos-navy)' }}>
            Create Order
          </h2>
          <p style={{ margin: '3px 0 0', fontSize: 12.5, color: 'var(--pos-muted)' }}>
            Create an invoice on behalf of a customer in {activeGodown?.name || 'your hub'}, deduct available stock, and update their account due.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--pos-muted)' }}>
            Fulfilling Godown:
          </span>
          {isSuperAdmin ? (
            <select
              className="select"
              style={{ minWidth: 210, fontWeight: 700 }}
              value={godownId}
              onChange={(e) => handleRequestHubSwitch(e.target.value)}
            >
              {(context?.godowns || []).map((g: any) => (
                <option key={g.id} value={g.id}>
                  {g.name} ({g.code})
                </option>
              ))}
            </select>
          ) : (
            <span
              className="pill badge-active"
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontWeight: 700, padding: '6px 12px' }}
            >
              <MapPin size={13} />
              {activeGodown ? `${activeGodown.name} (${activeGodown.code})` : 'Assigned Hub'}
            </span>
          )}
        </div>
      </div>

      {error && (
        <div
          style={{
            background: 'rgba(180, 67, 50, 0.1)',
            border: '1px solid rgba(180, 67, 50, 0.35)',
            color: 'var(--pos-due)',
            borderRadius: 12,
            padding: '10px 14px',
            fontSize: 13,
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 10,
          }}
        >
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer' }}
          >
            <X size={15} />
          </button>
        </div>
      )}

      {/* 2-Column Split Workspace */}
      <div className="create-order-grid">
        {/* LEFT COLUMN (~62%) — Customer Selector + Visual Product Grid */}
        <div style={{ display: 'grid', gap: 16, minWidth: 0 }}>
          {/* A. Compact Customer Selector Card */}
          <div className="card" style={{ padding: '16px 18px', minWidth: 0 }}>
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                flexWrap: 'wrap',
                gap: 10,
                marginBottom: 10,
              }}
            >
              <div style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--pos-navy)' }}>
                1. Customer Selection
              </div>
              <button
                type="button"
                className="btn btn-outline"
                style={{ padding: '5px 11px', fontSize: 12, display: 'inline-flex', alignItems: 'center', gap: 5 }}
                onClick={() => setShowAddCustomerModal(true)}
              >
                <UserPlus size={13} />
                + Walk-in / New
              </button>
            </div>

            {/* Single Searchable Combobox */}
            <div ref={comboRef} style={{ position: 'relative' }}>
              <div style={{ position: 'relative' }}>
                <Search
                  size={14}
                  style={{ position: 'absolute', left: 11, top: 11, color: 'var(--pos-muted)', pointerEvents: 'none' }}
                />
                <input
                  className="input"
                  style={{ paddingLeft: 32, paddingRight: 32 }}
                  placeholder={
                    selectedCustomer
                      ? `${selectedCustomer.shopName} · ${selectedCustomer.phone} (type to switch customer...)`
                      : 'Search customer by shop name, owner, phone, or CUST code...'
                  }
                  value={customerSearch}
                  onFocus={() => setComboOpen(true)}
                  onChange={(e) => {
                    setCustomerSearch(e.target.value);
                    setComboOpen(true);
                  }}
                />
                {customerSearch && (
                  <button
                    type="button"
                    onClick={() => setCustomerSearch('')}
                    style={{
                      position: 'absolute',
                      right: 8,
                      top: 8,
                      background: 'none',
                      border: 'none',
                      color: 'var(--pos-muted)',
                      cursor: 'pointer',
                    }}
                  >
                    <X size={14} />
                  </button>
                )}
              </div>

              {comboOpen && (
                <div
                  style={{
                    position: 'absolute',
                    top: 'calc(100% + 4px)',
                    left: 0,
                    right: 0,
                    zIndex: 40,
                    background: 'var(--pos-surface)',
                    border: '1px solid var(--pos-border)',
                    borderRadius: 12,
                    boxShadow: '0 10px 26px rgba(26, 46, 64, 0.14)',
                    maxHeight: 240,
                    overflowY: 'auto',
                  }}
                >
                  {filteredCustomers.length === 0 ? (
                    <div style={{ padding: '12px 14px', fontSize: 12.5, color: 'var(--pos-muted)' }}>
                      No customers found in {activeGodown?.name || 'this hub'}. Click <strong>+ Walk-in / New</strong> to add one.
                    </div>
                  ) : (
                    filteredCustomers.map((c: any) => {
                      const active = c.id === customerId;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setCustomerId(c.id);
                            setCustomerSearch('');
                            setComboOpen(false);
                          }}
                          style={{
                            width: '100%',
                            textAlign: 'left',
                            padding: '9px 12px',
                            border: 'none',
                            borderBottom: '1px solid var(--pos-border)',
                            background: active ? 'rgba(75, 107, 136, 0.1)' : 'transparent',
                            cursor: 'pointer',
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            gap: 10,
                            color: 'var(--pos-charcoal)',
                          }}
                        >
                          <div style={{ minWidth: 0 }}>
                            <div style={{ fontWeight: 700, fontSize: 13 }}>
                              {c.shopName}
                              {c.customerCode && (
                                <span className="mono-id" style={{ marginLeft: 8, fontSize: 11, color: 'var(--pos-muted)' }}>
                                  {c.customerCode}
                                </span>
                              )}
                            </div>
                            <div style={{ fontSize: 11.5, color: 'var(--pos-muted)' }}>
                              {c.ownerName} · <span className="tabular">{c.phone}</span>
                            </div>
                          </div>
                          <div style={{ display: 'flex', alignItems: 'center', gap: 6, flexShrink: 0 }}>
                            <span
                              className={`pill tabular ${(c.currentDuePaise ?? 0) > 0 ? 'badge-due' : 'badge-active'}`}
                              style={{ fontSize: 11 }}
                            >
                              Due: {formatRupees(c.currentDuePaise ?? 0)}
                            </span>
                          </div>
                        </button>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            {/* Selected Customer Summary Strip */}
            {selectedCustomer && (
              <div
                style={{
                  marginTop: 10,
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: 'var(--pos-bg)',
                  border: '1px solid var(--pos-border)',
                  display: 'flex',
                  flexWrap: 'wrap',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 8,
                }}
              >
                <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8 }}>
                  <span style={{ fontWeight: 800, fontSize: 13.5, color: 'var(--pos-navy)' }}>
                    {selectedCustomer.shopName}
                  </span>
                  <span className="tabular" style={{ fontSize: 12, color: 'var(--pos-muted)' }}>
                    {selectedCustomer.phone}
                  </span>
                  <span className="pill badge-packed" style={{ fontSize: 11 }}>
                    {ACCOUNT_TYPE_LABELS[selectedCustomer.accountType || selectedCustomer.customerType] || 'Regular B2B'}
                  </span>
                  <span className="pill tabular" style={{ fontSize: 11 }}>
                    {selectedCustomer.creditLimitPaise > 0
                      ? `Credit Limit: ${formatRupees(selectedCustomer.creditLimitPaise)}`
                      : 'Cash Only'}
                  </span>
                  {selectedCustomer.creditLimitPaise > 0 &&
                    previousDuePaise >= selectedCustomer.creditLimitPaise && (
                      <span
                        className="pill badge-preparing"
                        style={{ display: 'inline-flex', alignItems: 'center', gap: 4, fontSize: 11, fontWeight: 700 }}
                      >
                        <AlertTriangle size={12} /> Credit Limit Reached
                      </span>
                    )}
                </div>

                <button
                  type="button"
                  onClick={() => void openDueStatement()}
                  className={`pill tabular ${previousDuePaise > 0 ? 'badge-due' : 'badge-active'}`}
                  style={{
                    border: 'none',
                    cursor: 'pointer',
                    fontWeight: 800,
                    fontSize: 12,
                    padding: '5px 10px',
                  }}
                  title="Click to view Due Statement without losing draft order"
                >
                  Due: {formatRupees(previousDuePaise)}
                </button>
              </div>
            )}
          </div>

          {/* B. Visual Product Picker Card */}
          <div className="card" style={{ padding: '16px 18px', minWidth: 0 }}>
            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
                marginBottom: 12,
              }}
            >
              <div style={{ fontSize: 13.5, fontWeight: 800, color: 'var(--pos-navy)' }}>
                2. Select Products ({filteredProducts.length})
              </div>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <div style={{ position: 'relative', width: 230 }}>
                  <Search
                    size={13}
                    style={{ position: 'absolute', left: 10, top: 10, color: 'var(--pos-muted)' }}
                  />
                  <input
                    className="input"
                    style={{ paddingLeft: 29, fontSize: 12.5 }}
                    placeholder="Filter products by SKU or name..."
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                  />
                </div>
                <button
                  type="button"
                  className={`pill ${inStockOnly ? 'badge-active' : ''}`}
                  style={{
                    border: '1px solid var(--pos-border)',
                    cursor: 'pointer',
                    fontWeight: 700,
                    fontSize: 11.5,
                    padding: '6px 11px',
                  }}
                  onClick={() => setInStockOnly((v) => !v)}
                >
                  In Stock Only
                </button>
              </div>
            </div>

            {/* Category Filter Pills */}
            <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
              <button
                type="button"
                className={`pill ${selectedCategoryId === 'ALL' ? 'badge-packed' : ''}`}
                style={{
                  border: '1px solid var(--pos-border)',
                  cursor: 'pointer',
                  fontWeight: 700,
                  fontSize: 11.5,
                  padding: '5px 11px',
                }}
                onClick={() => setSelectedCategoryId('ALL')}
              >
                All
              </button>
              {(context?.categories || []).map((cat: any) => (
                <button
                  key={cat.id}
                  type="button"
                  className={`pill ${selectedCategoryId === cat.id ? 'badge-packed' : ''}`}
                  style={{
                    border: '1px solid var(--pos-border)',
                    cursor: 'pointer',
                    fontWeight: 700,
                    fontSize: 11.5,
                    padding: '5px 11px',
                  }}
                  onClick={() => setSelectedCategoryId(cat.id)}
                >
                  {shortCategoryLabel(cat.name)}
                </button>
              ))}
            </div>

            {/* 3-4 Column Product Cards */}
            <div className="create-order-products">
              {filteredProducts.map((prod: any) => {
                const availBase = Number(prod.stockByGodown?.[godownId] ?? 0);
                const primaryRate = prod.rates?.[0] ?? null;
                const isOos = availBase <= 0 || !primaryRate;
                const isLow = availBase > 0 && availBase <= 15;
                const primaryKey = primaryRate ? `${prod.id}:${primaryRate.id || primaryRate.unitType}` : '';
                const inCartLine = lines.find((l) => l.key === primaryKey);
                const unitLabel = primaryRate
                  ? formatSingleUnitLabel(primaryRate.unitType, primaryRate.conversionFactor, prod.baseUnit)
                  : prod.baseUnit || 'Unit';

                return (
                  <div
                    key={prod.id}
                    className={`co-sku-card ${inCartLine ? 'co-sku-card--active' : ''} ${
                      isOos ? 'co-sku-card--oos' : ''
                    }`}
                  >
                    <div
                      style={{ position: 'relative', cursor: isOos ? 'not-allowed' : 'pointer' }}
                      onClick={() => !isOos && addProductWithRate(prod, primaryRate, 1)}
                    >
                      <ProductPhoto name={prod.name} sku={prod.sku} height={96} borderRadius={8} />
                      <span
                        className={`pill tabular ${
                          isOos ? 'badge-due' : isLow ? 'badge-preparing' : 'badge-active'
                        }`}
                        style={{
                          position: 'absolute',
                          top: 6,
                          right: 6,
                          fontSize: 10,
                          fontWeight: 700,
                          padding: '2px 7px',
                        }}
                      >
                        {isOos ? 'Out of Stock' : isLow ? `Low: ${availBase}` : formatUnitQty(availBase, prod.baseUnit || 'Unit')}
                      </span>
                    </div>

                    <div
                      style={{ cursor: isOos ? 'not-allowed' : 'pointer', minWidth: 0 }}
                      onClick={() => !isOos && addProductWithRate(prod, primaryRate, 1)}
                    >
                      <div className="mono-id" style={{ fontSize: 10.5, color: 'var(--pos-muted)' }}>
                        {prod.sku}
                      </div>
                      <div
                        className="co-line-clamp-2"
                        style={{ fontWeight: 700, fontSize: 12.5, lineHeight: 1.3, minHeight: 32 }}
                      >
                        {prod.name}
                      </div>
                    </div>

                    {primaryRate && (
                      <div className="tabular" style={{ fontSize: 12, fontWeight: 800, color: 'var(--pos-navy)' }}>
                        {formatRupees(primaryRate.sellingPricePaise)}{' '}
                        <span style={{ fontWeight: 500, fontSize: 11, color: 'var(--pos-muted)' }}>
                          / {unitLabel}
                        </span>
                      </div>
                    )}

                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 6, marginTop: 'auto' }}>
                      {inCartLine ? (
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'space-between',
                            flex: 1,
                            border: '1px solid var(--pos-navy)',
                            borderRadius: 8,
                            padding: '2px 4px',
                            background: 'var(--pos-bg)',
                          }}
                        >
                          <button
                            type="button"
                            className="btn-icon"
                            style={{ width: 24, height: 24, border: 'none', background: 'transparent', cursor: 'pointer' }}
                            onClick={() => updateLineQty(inCartLine.key, inCartLine.qty - 1)}
                          >
                            <Minus size={12} />
                          </button>
                          <span className="tabular" style={{ fontWeight: 800, fontSize: 12 }}>
                            {inCartLine.qty}
                          </span>
                          <button
                            type="button"
                            className="btn-icon"
                            disabled={inCartLine.qty >= inCartLine.maxUnits}
                            style={{ width: 24, height: 24, border: 'none', background: 'transparent', cursor: 'pointer' }}
                            onClick={() => updateLineQty(inCartLine.key, inCartLine.qty + 1)}
                          >
                            <Plus size={12} />
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-outline"
                          disabled={isOos}
                          style={{ flex: 1, padding: '5px 8px', fontSize: 11.5, fontWeight: 700 }}
                          onClick={() => !isOos && addProductWithRate(prod, primaryRate, 1)}
                        >
                          + Add
                        </button>
                      )}

                      {prod.rates?.length > 1 && (
                        <button
                          type="button"
                          className="pill"
                          disabled={isOos}
                          style={{
                            border: '1px solid var(--pos-border)',
                            cursor: isOos ? 'not-allowed' : 'pointer',
                            fontSize: 10.5,
                            fontWeight: 700,
                            padding: '4px 7px',
                          }}
                          onClick={() => {
                            setUnitPickerProduct(prod);
                            setUnitPickerRateIdx(0);
                            setUnitPickerQty('1');
                          }}
                        >
                          Units
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* RIGHT COLUMN (~38%) — Sticky Order Summary & Checkout */}
        <aside className="create-order-sticky">
          {/* Header */}
          <div
            style={{
              padding: '13px 16px',
              borderBottom: '1px solid var(--pos-border)',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              flexShrink: 0,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: 14, color: 'var(--pos-navy)' }}>
              <ShoppingCart size={16} />
              Active Order ({lines.length} {lines.length === 1 ? 'item' : 'items'})
            </div>
            {lines.length > 0 && (
              <button
                type="button"
                onClick={() => setConfirmClearOpen(true)}
                style={{
                  background: 'none',
                  border: 'none',
                  color: 'var(--pos-due)',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <Trash2 size={13} /> Clear
              </button>
            )}
          </div>

          {/* Scrollable Cart Items */}
          <div style={{ flex: '1 1 auto', minHeight: 110, overflowY: 'auto', padding: '10px 16px' }}>
            {lines.length === 0 ? (
              <div style={{ padding: '26px 10px', textAlign: 'center', fontSize: 12.5, color: 'var(--pos-muted)' }}>
                Click any in-stock product to start the order.
              </div>
            ) : (
              <div style={{ display: 'grid', gap: 8 }}>
                {lines.map((l) => (
                  <div
                    key={l.key}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: 'minmax(0, 1fr) auto auto auto',
                      alignItems: 'center',
                      gap: 8,
                      paddingBottom: 8,
                      borderBottom: '1px solid var(--pos-border)',
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 12.5, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {l.productName}
                      </div>
                      <div className="tabular" style={{ fontSize: 11, color: 'var(--pos-muted)' }}>
                        {formatSingleUnitLabel(l.unitType, l.conversionFactor, l.baseUnit)} · {formatRupees(l.unitPricePaise)}
                      </div>
                      {l.isLoose && (
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4, marginTop: 4 }}>
                          {(l.baseUnit === 'L'
                            ? [
                                { label: '250ml', q: 0.25 },
                                { label: '500ml', q: 0.5 },
                                { label: '1L', q: 1 },
                                { label: '2.5L', q: 2.5 },
                              ]
                            : [
                                { label: '250g', q: 0.25 },
                                { label: '500g', q: 0.5 },
                                { label: '1kg', q: 1 },
                                { label: '2kg', q: 2 },
                              ]
                          ).map((chip) => (
                            <button
                              key={chip.label}
                              type="button"
                              onClick={() => updateLineQty(l.key, chip.q)}
                              style={{
                                padding: '2px 6px',
                                fontSize: 10,
                                fontWeight: 700,
                                borderRadius: 999,
                                border: '1px solid var(--pos-border)',
                                background: Math.abs(l.qty - chip.q) < 0.001 ? 'var(--pos-navy)' : 'var(--pos-surface)',
                                color: Math.abs(l.qty - chip.q) < 0.001 ? '#FFFFFF' : 'var(--pos-charcoal)',
                                cursor: 'pointer',
                              }}
                            >
                              {chip.label}
                            </button>
                          ))}
                        </div>
                      )}
                    </div>

                    <div
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        border: '1px solid var(--pos-border)',
                        borderRadius: 7,
                        background: 'var(--pos-bg)',
                      }}
                    >
                      <button
                        type="button"
                        style={{ padding: '3px 6px', border: 'none', background: 'transparent', cursor: 'pointer' }}
                        onClick={() => updateLineQty(l.key, l.qty - (l.isLoose ? 0.5 : 1))}
                      >
                        <Minus size={11} />
                      </button>
                      <input
                        className="tabular"
                        type="number"
                        step={l.isLoose ? '0.001' : '1'}
                        value={l.qty}
                        onChange={(e) => updateLineQty(l.key, Number.parseFloat(e.target.value) || 0)}
                        style={{
                          width: l.isLoose ? 52 : 38,
                          textAlign: 'center',
                          border: 'none',
                          background: 'transparent',
                          fontWeight: 700,
                          fontSize: 12,
                          outline: 'none',
                        }}
                      />
                      <button
                        type="button"
                        disabled={l.qty >= l.maxUnits}
                        style={{ padding: '3px 6px', border: 'none', background: 'transparent', cursor: 'pointer' }}
                        onClick={() => updateLineQty(l.key, l.qty + (l.isLoose ? 0.5 : 1))}
                      >
                        <Plus size={11} />
                      </button>
                    </div>

                    <div className="tabular" style={{ fontWeight: 800, fontSize: 12.5, textAlign: 'right', minWidth: 68 }}>
                      {formatRupees(Math.round(l.qty * l.unitPricePaise))}
                    </div>

                    <button
                      type="button"
                      onClick={() => removeLine(l.key)}
                      style={{ background: 'none', border: 'none', color: 'var(--pos-muted)', cursor: 'pointer' }}
                      title="Remove item"
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Fulfillment + Delivery Charge + Payment + Totals (Pinned Bottom Section) */}
          <div
            style={{
              flexShrink: 0,
              borderTop: '1px solid var(--pos-border)',
              padding: '12px 16px',
              background: 'var(--pos-bg)',
              display: 'grid',
              gap: 10,
            }}
          >
            {/* Fulfillment Toggle */}
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
              <span style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--pos-muted)' }}>Fulfillment</span>
              <div style={{ display: 'inline-flex', gap: 6 }}>
                <button
                  type="button"
                  className={`pill ${fulfillmentType === 'DELIVERY' ? 'badge-packed' : ''}`}
                  style={{
                    border: '1px solid var(--pos-border)',
                    cursor: 'pointer',
                    fontWeight: 700,
                    fontSize: 11.5,
                    padding: '4px 10px',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                  onClick={() => handleFulfillmentToggle('DELIVERY')}
                >
                  <Truck size={12} /> Delivery
                </button>
                <button
                  type="button"
                  className={`pill ${fulfillmentType === 'PICKUP' ? 'badge-active' : ''}`}
                  style={{
                    border: '1px solid var(--pos-border)',
                    cursor: 'pointer',
                    fontWeight: 700,
                    fontSize: 11.5,
                    padding: '4px 10px',
                  }}
                  onClick={() => handleFulfillmentToggle('PICKUP')}
                >
                  Pickup (₹0)
                </button>
              </div>
            </div>

            {fulfillmentType === 'DELIVERY' && (
              <div style={{ display: 'grid', gap: 6 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <div style={{ flex: 1 }}>
                    <label style={{ display: 'block', fontSize: 11, fontWeight: 700, marginBottom: 3 }}>
                      Delivery Charge (₹)
                    </label>
                    <input
                      className="input tabular"
                      type="number"
                      min="0"
                      step="0.01"
                      value={deliveryFeeInput}
                      onChange={(e) => setDeliveryFeeInput(e.target.value)}
                      placeholder="0.00"
                    />
                  </div>
                  <button
                    type="button"
                    className="pill"
                    style={{
                      marginTop: 18,
                      border: '1px solid var(--pos-border)',
                      cursor: 'pointer',
                      fontSize: 11,
                      fontWeight: 700,
                      padding: '6px 10px',
                    }}
                    onClick={() => setDeliveryFeeInput('0')}
                  >
                    Free (₹0)
                  </button>
                </div>
                {deliveryFeeInvalid && (
                  <div style={{ fontSize: 11, color: 'var(--pos-due)', fontWeight: 600 }}>
                    Delivery Charge must be ₹0.00 or higher.
                  </div>
                )}
                <input
                  className="input"
                  style={{ fontSize: 12 }}
                  placeholder="Delivery note (e.g., Tempo hire, Local auto, Waived)..."
                  value={deliveryNote}
                  onChange={(e) => setDeliveryNote(e.target.value)}
                />
              </div>
            )}

            {/* Payment Mode Pills */}
            <div>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--pos-muted)', marginBottom: 5 }}>
                Payment Mode
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 5 }}>
                {(
                  [
                    { id: 'CASH', label: 'Cash' },
                    { id: 'UPI', label: 'UPI' },
                    { id: 'BANK_TRANSFER', label: 'Bank Transfer' },
                    { id: 'SPLIT', label: 'Split / Partial' },
                    { id: 'FULL_DUE', label: 'Full Due' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className={`pill ${paymentMode === m.id ? 'badge-packed' : ''}`}
                    style={{
                      border: '1px solid var(--pos-border)',
                      cursor: 'pointer',
                      fontSize: 11,
                      fontWeight: 700,
                      padding: '4px 9px',
                    }}
                    onClick={() => setPaymentMode(m.id)}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Conditional Payment Inputs */}
            {paymentMode === 'SPLIT' && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 10.5, fontWeight: 700, marginBottom: 3 }}>
                    Cash Amount (₹)
                  </label>
                  <input
                    className="input tabular"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0.00"
                    value={cashPaidInput}
                    onChange={(e) => setCashPaidInput(e.target.value)}
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 10.5, fontWeight: 700, marginBottom: 3 }}>
                    UPI Amount (₹)
                  </label>
                  <input
                    className="input tabular"
                    type="number"
                    min="0"
                    step="0.01"
                    placeholder="0.00"
                    value={upiPaidInput}
                    onChange={(e) => setUpiPaidInput(e.target.value)}
                  />
                </div>
              </div>
            )}

            {requiresRef && (
              <div>
                <label style={{ display: 'block', fontSize: 10.5, fontWeight: 700, marginBottom: 3 }}>
                  Reference / UTR No. *
                </label>
                <input
                  className="input"
                  placeholder="Enter UPI / Bank UTR reference..."
                  value={paymentRef}
                  onChange={(e) => setPaymentRef(e.target.value)}
                />
              </div>
            )}

            {isOverpaid && (
              <div style={{ fontSize: 11.5, color: 'var(--pos-due)', fontWeight: 700 }}>
                Cash + UPI cannot exceed Grand Total ({formatRupees(grandTotalPaise)}).
              </div>
            )}

            <input
              className="input"
              style={{ fontSize: 12 }}
              placeholder="Order Note / PO Ref (optional)..."
              value={orderNote}
              onChange={(e) => setOrderNote(e.target.value)}
            />

            {/* Totals & Live Account Due Preview */}
            <div
              className="tabular"
              style={{
                borderTop: '1px solid var(--pos-border)',
                paddingTop: 8,
                display: 'grid',
                gap: 4,
                fontSize: 12,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--pos-muted)' }}>Subtotal</span>
                <span>{formatRupees(subtotalPaise)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--pos-muted)' }}>Delivery Charge</span>
                <span>{fulfillmentType === 'PICKUP' || deliveryFeePaise === 0 ? 'Free (₹0.00)' : formatRupees(deliveryFeePaise)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, fontSize: 15, color: 'var(--pos-navy)', paddingTop: 2 }}>
                <span>Grand Total</span>
                <span>{formatRupees(grandTotalPaise)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--pos-sage)' }}>
                <span>Paid Now</span>
                <strong>{formatRupees(paidNowPaise)}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: thisOrderDuePaise > 0 ? 'var(--pos-due)' : 'var(--pos-muted)' }}>
                <span>This Order Due</span>
                <strong>{formatRupees(thisOrderDuePaise)}</strong>
              </div>
              {selectedCustomer && (
                <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700, borderTop: '1px dashed var(--pos-border)', paddingTop: 4 }}>
                  <span>Total Account Due After Order</span>
                  <span style={{ color: totalDueAfterPaise > 0 ? 'var(--pos-due)' : 'var(--pos-sage)' }}>
                    {formatRupees(previousDuePaise)} → {formatRupees(totalDueAfterPaise)}
                  </span>
                </div>
              )}
            </div>

            {/* Single Primary CTA */}
            <button
              type="button"
              className="btn btn-primary"
              disabled={!canSubmit}
              style={{ width: '100%', padding: '11px 16px', fontSize: 13.5, fontWeight: 800 }}
              onClick={() => void submitOrder(false)}
            >
              {ctaLabel}
            </button>
          </div>
        </aside>
      </div>

      {/* Add Walk-in / New Customer ModalCard */}
      {showAddCustomerModal && (
        <CustomerAddDrawer
          token={token}
          location={activeGodown}
          zones={[]}
          onClose={() => setShowAddCustomerModal(false)}
          onCreated={() => {
            void loadContext();
          }}
          onOpenExistingProfile={(existingId) => {
            setCustomerId(existingId);
            setShowAddCustomerModal(false);
          }}
          onCreateFirstOrder={(newId) => {
            setShowAddCustomerModal(false);
            void loadContext(newId);
          }}
        />
      )}

      {/* Alternate Unit Picker ModalCard */}
      <ModalCard
        open={Boolean(unitPickerProduct)}
        onClose={() => setUnitPickerProduct(null)}
        size="sm"
        title={unitPickerProduct?.name || 'Select Unit'}
        codeBadge={unitPickerProduct?.sku}
        subtitle={
          unitPickerProduct
            ? `Available: ${formatUnitQty(unitPickerProduct.stockByGodown?.[godownId] ?? 0, unitPickerProduct.baseUnit || 'Unit')}`
            : undefined
        }
        footerRight={
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-outline" onClick={() => setUnitPickerProduct(null)}>
              Cancel
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                const rate = unitPickerProduct?.rates?.[unitPickerRateIdx];
                const qty = Number.parseFloat(unitPickerQty) || 1;
                if (unitPickerProduct && rate && qty > 0) {
                  addProductWithRate(unitPickerProduct, rate, qty);
                  setUnitPickerProduct(null);
                }
              }}
            >
              Add to Order
            </button>
          </div>
        }
      >
        {unitPickerProduct && (
          <div style={{ display: 'grid', gap: 10 }}>
            {(unitPickerProduct.rates || []).map((r: any, idx: number) => (
              <button
                key={r.id || r.unitType}
                type="button"
                className={`btn ${unitPickerRateIdx === idx ? 'btn-primary' : 'btn-outline'}`}
                style={{ justifyContent: 'space-between', width: '100%' }}
                onClick={() => setUnitPickerRateIdx(idx)}
              >
                <span>{formatSingleUnitLabel(r.unitType, r.conversionFactor, unitPickerProduct.baseUnit)}</span>
                <span className="tabular">{formatRupees(r.sellingPricePaise)}</span>
              </button>
            ))}
            <div>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>
                Quantity
              </label>
              <input
                className="input tabular"
                type="number"
                min="0.1"
                step={unitPickerProduct.rates?.[unitPickerRateIdx]?.isLoose ? '0.1' : '1'}
                value={unitPickerQty}
                onChange={(e) => setUnitPickerQty(e.target.value)}
              />
            </div>
          </div>
        )}
      </ModalCard>

      {/* Clear Cart Confirmation ModalCard */}
      <ModalCard
        open={confirmClearOpen}
        onClose={() => setConfirmClearOpen(false)}
        size="sm"
        title="Clear Active Order?"
        subtitle={`This will remove all ${lines.length} item(s) from the current draft order.`}
        footerRight={
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-outline" onClick={() => setConfirmClearOpen(false)}>
              Keep Items
            </button>
            <button
              type="button"
              className="btn btn-primary"
              style={{ background: 'var(--pos-due)', borderColor: 'var(--pos-due)' }}
              onClick={() => {
                setLines([]);
                setConfirmClearOpen(false);
              }}
            >
              Clear Order
            </button>
          </div>
        }
      >
        <div style={{ fontSize: 13, color: 'var(--pos-muted)' }}>
          You can re-add items at any time from the product grid.
        </div>
      </ModalCard>

      {/* Super Admin Hub Switch Confirmation ModalCard */}
      <ModalCard
        open={Boolean(pendingHubSwitchId)}
        onClose={() => setPendingHubSwitchId(null)}
        size="sm"
        title="Switch Fulfilling Godown?"
        subtitle="Changing hubs clears your current draft cart and customer selection so cross-hub stock and customers never mix."
        footerRight={
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-outline" onClick={() => setPendingHubSwitchId(null)}>
              Cancel
            </button>
            <button type="button" className="btn btn-primary" onClick={confirmHubSwitch}>
              Switch Hub & Clear
            </button>
          </div>
        }
      >
        <div style={{ fontSize: 13, color: 'var(--pos-muted)' }}>
          Proceed to switch fulfilling godown?
        </div>
      </ModalCard>

      {/* Credit Limit Exceeded Override ModalCard */}
      <ModalCard
        open={Boolean(creditBreachInfo)}
        onClose={() => setCreditBreachInfo(null)}
        size="sm"
        title="Credit Limit Exceeded"
        subtitle="This order's due balance exceeds the customer's configured credit limit."
        icon={<AlertTriangle size={20} color="var(--pos-ochre)" />}
        footerRight={
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-outline" onClick={() => setCreditBreachInfo(null)}>
              Adjust Payment
            </button>
            <button
              type="button"
              className="btn btn-primary"
              disabled={submitting}
              onClick={() => void submitOrder(true)}
            >
              Confirm & Override Credit Limit
            </button>
          </div>
        }
      >
        {creditBreachInfo && (
          <div className="tabular" style={{ display: 'grid', gap: 8, fontSize: 13 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Current Account Due</span>
              <strong>{formatRupees(creditBreachInfo.currentDuePaise)}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Credit Limit</span>
              <strong>{formatRupees(creditBreachInfo.creditLimitPaise)}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--pos-due)', fontWeight: 800 }}>
              <span>Projected Account Due</span>
              <span>{formatRupees(creditBreachInfo.projectedDuePaise)}</span>
            </div>
          </div>
        )}
      </ModalCard>

      {/* Customer Due Statement ModalCard */}
      <ModalCard
        open={dueStatementModalOpen}
        onClose={() => setDueStatementModalOpen(false)}
        size="lg"
        title={`Due Statement — ${selectedCustomer?.shopName || 'Customer'}`}
        codeBadge={selectedCustomer?.customerCode || undefined}
        subtitle={`${selectedCustomer?.phone || ''} · Current Due: ${formatRupees(previousDuePaise)}`}
        footerRight={
          <button type="button" className="btn btn-outline" onClick={() => setDueStatementModalOpen(false)}>
            Close
          </button>
        }
      >
        {loadingDueStatement ? (
          <div style={{ padding: 24, textAlign: 'center', color: 'var(--pos-muted)' }}>
            Loading due statement...
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Type</th>
                  <th>Reference</th>
                  <th>Note</th>
                  <th className="num-col">Change</th>
                </tr>
              </thead>
              <tbody>
                {(dueStatementData?.items || []).length === 0 ? (
                  <tr>
                    <td colSpan={5} style={{ textAlign: 'center', color: 'var(--pos-muted)', padding: 18 }}>
                      No due movements recorded yet.
                    </td>
                  </tr>
                ) : (
                  (dueStatementData?.items || []).map((row: any) => (
                    <tr key={row.id}>
                      <td className="tabular">{fmtDateTimeIn(row.created_at)}</td>
                      <td>{row.entry_type}</td>
                      <td className="mono-id">{row.ref_id || '—'}</td>
                      <td>{row.note || '—'}</td>
                      <td
                        className="num-col tabular"
                        style={{
                          fontWeight: 700,
                          color: row.amount_signed_paise > 0 ? 'var(--pos-due)' : 'var(--pos-sage)',
                        }}
                      >
                        {row.amount_signed_paise > 0 ? `+${formatRupees(row.amount_signed_paise)}` : `-${formatRupees(Math.abs(row.amount_signed_paise))}`}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </ModalCard>

      {/* Post-Order Confirmation ModalCard */}
      <ModalCard
        open={Boolean(createdInvoice)}
        onClose={resetForNewOrder}
        size="md"
        title="Order Placed Successfully"
        codeBadge={createdInvoice?.invoice_number}
        subtitle={
          createdInvoice
            ? `${createdInvoice.customer_name || 'Customer'} · ${createdInvoice.godown_name || activeGodown?.name || ''} · ${fmtDateTimeIn(createdInvoice.created_at)}`
            : undefined
        }
        statusPill={<span className="pill badge-active">Finalized — Locked</span>}
        icon={<CheckCircle2 size={22} color="var(--pos-sage)" />}
        footerLeft={
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => createdInvoice && printAdminThermal80mm(createdInvoice)}
            >
              <Printer size={14} /> Print Thermal 80mm
            </button>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => createdInvoice && printAdminA4Invoice(createdInvoice)}
            >
              <FileText size={14} /> Print A4 Invoice
            </button>
          </div>
        }
        footerRight={
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {onNavigateBookings && (
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => {
                  resetForNewOrder();
                  onNavigateBookings();
                }}
              >
                View in Bookings & Dispatch
              </button>
            )}
            <button type="button" className="btn btn-primary" onClick={resetForNewOrder}>
              Create Another Order
            </button>
          </div>
        }
      >
        {createdInvoice && (
          <div style={{ display: 'grid', gap: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '10px 12px', borderRadius: 10, background: 'var(--pos-bg)', border: '1px solid var(--pos-border)' }}>
              <div>
                <div style={{ fontSize: 11, color: 'var(--pos-muted)', fontWeight: 700 }}>INVOICE NUMBER</div>
                <div className="mono-id" style={{ fontSize: 15, fontWeight: 800, color: 'var(--pos-navy)' }}>
                  {createdInvoice.invoice_number}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-outline"
                style={{ padding: '5px 10px', fontSize: 12 }}
                onClick={() => {
                  void navigator.clipboard?.writeText(createdInvoice.invoice_number);
                  setCopiedInvNo(true);
                  setTimeout(() => setCopiedInvNo(false), 1800);
                }}
              >
                {copiedInvNo ? <Check size={13} /> : <Copy size={13} />}
                {copiedInvNo ? 'Copied' : 'Copy'}
              </button>
            </div>

            <div className="card tabular" style={{ padding: '14px 16px', display: 'grid', gap: 7, fontSize: 13 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--pos-muted)' }}>Subtotal</span>
                <strong>{formatRupees(createdInvoice.subtotal_paise)}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--pos-muted)' }}>
                  Delivery Charge{createdInvoice.delivery_note ? ` (${createdInvoice.delivery_note})` : ''}
                </span>
                <strong>
                  {Number(createdInvoice.delivery_fee_paise ?? 0) > 0
                    ? formatRupees(createdInvoice.delivery_fee_paise)
                    : 'Free (₹0.00)'}
                </strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 15, fontWeight: 800, borderTop: '1px solid var(--pos-border)', paddingTop: 6 }}>
                <span>Grand Total</span>
                <span>{formatRupees(createdInvoice.total_amount_paise)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--pos-sage)' }}>
                <span>Paid Now</span>
                <strong>{formatRupees(createdInvoice.paid_amount_paise)}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: Number(createdInvoice.due_amount_paise ?? 0) > 0 ? 'var(--pos-due)' : 'var(--pos-muted)' }}>
                <span>Remaining Due (This Order)</span>
                <strong>{formatRupees(createdInvoice.due_amount_paise)}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px dashed var(--pos-border)', paddingTop: 6, fontWeight: 800 }}>
                <span>Total Account Due</span>
                <span>
                  {formatRupees(
                    Number(createdInvoice.previous_due_paise ?? 0) + Number(createdInvoice.due_amount_paise ?? 0)
                  )}
                </span>
              </div>
            </div>
          </div>
        )}
      </ModalCard>
    </div>
  );
}
