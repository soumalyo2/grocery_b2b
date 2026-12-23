import { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Lock,
  Minus,
  Plus,
  Printer,
  Search,
  ShoppingCart,
  Truck,
  UserCheck,
  X,
} from 'lucide-react';
import {
  formatPaise,
  paiseToInputString,
  rupeesInputToPaise,
  staffPosApi,
  type InvoiceRecord,
  type PosContextResponse,
  type PosProduct,
} from '../services/api';
import type { ItemRate, OrderType, PaymentMode } from '../../../shared/types';
import { printPosInvoice } from '../utils/printBill';
import {
  CategoryIcon,
  ProductPhoto,
  resolveProductPhotoKey,
} from '../components/ProductPhoto';

interface PosBillingPageProps {
  token: string;
  initialOrderType?: OrderType;
  selectedGodownId?: string;
  onChangeGodownId?: (godownId: string) => void;
}

interface BillCartLine {
  key: string;
  productId: string;
  sku: string;
  productName: string;
  categoryName?: string;
  itemRateId: string | null;
  unitType: ItemRate['unitType'];
  isLoose: boolean;
  conversionFactor: number;
  unitPricePaise: number;
  qty: number;
}

export function PosBillingPage({
  token,
  initialOrderType = 'WALK_IN',
  selectedGodownId: controlledGodownId,
  onChangeGodownId,
}: PosBillingPageProps) {
  const [context, setContext] = useState<PosContextResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [localGodownId, setLocalGodownId] = useState('');
  const selectedGodownId = controlledGodownId || localGodownId;

  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState<string>('ALL');
  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // Product picker modal state
  const [activeProduct, setActiveProduct] = useState<PosProduct | null>(null);
  const [selectedRateIdx, setSelectedRateIdx] = useState(0);
  const [qtyInput, setQtyInput] = useState('1');

  // Customer & Order Channel
  const [customerSearch, setCustomerSearch] = useState('');
  const [selectedCustomerId, setSelectedCustomerId] = useState('');
  const [orderType, setOrderType] = useState<OrderType>(initialOrderType);
  const [deliveryFeeInput, setDeliveryFeeInput] = useState('');

  // Bill lines & Split Payments
  const [lines, setLines] = useState<BillCartLine[]>([]);
  const [cashInput, setCashInput] = useState('');
  const [upiInput, setUpiInput] = useState('');
  const [upiRef, setUpiRef] = useState('');
  const [notes, setNotes] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [finalizedInvoice, setFinalizedInvoice] = useState<InvoiceRecord | null>(null);

  useEffect(() => {
    setOrderType(initialOrderType);
  }, [initialOrderType]);

  // '/' shortcut focuses search bar
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== '/') return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      e.preventDefault();
      searchInputRef.current?.focus();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  async function loadContext() {
    setLoading(true);
    setError(null);
    try {
      const res = await staffPosApi.getContext(token);
      setContext(res);
      if (res.godowns.length > 0 && !selectedGodownId) {
        const firstId = res.godowns[0].id;
        setLocalGodownId(firstId);
        onChangeGodownId?.(firstId);
      }
      if (res.customers.length > 0 && !selectedCustomerId) {
        setSelectedCustomerId(res.customers[0].id);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to load POS workspace');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadContext();
  }, [token]);

  const categoryNameById = useMemo(() => {
    const map = new Map<string, string>();
    context?.categories.forEach((c) => map.set(c.id, c.name));
    return map;
  }, [context]);

  const productById = useMemo(() => {
    const map = new Map<string, PosProduct>();
    context?.products.forEach((p) => map.set(p.id, p));
    return map;
  }, [context]);

  const filteredProducts = useMemo(() => {
    if (!context) return [];
    const q = searchQuery.trim().toLowerCase();
    return context.products.filter((p) => {
      if (selectedCategoryId !== 'ALL' && p.categoryId !== selectedCategoryId) return false;
      if (q && !p.name.toLowerCase().includes(q) && !p.sku.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [context, searchQuery, selectedCategoryId]);

  const filteredCustomers = useMemo(() => {
    if (!context) return [];
    const q = customerSearch.trim().toLowerCase();
    if (!q) return context.customers;
    return context.customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.shopName.toLowerCase().includes(q) ||
        c.phone.includes(q)
    );
  }, [context, customerSearch]);

  const selectedCustomer = useMemo(
    () => context?.customers.find((c) => c.id === selectedCustomerId) ?? null,
    [context, selectedCustomerId]
  );

  const subtotalPaise = useMemo(
    () => lines.reduce((sum, l) => sum + Math.round(l.qty * l.unitPricePaise), 0),
    [lines]
  );

  const deliveryFeePaise = orderType === 'DELIVERY' ? rupeesInputToPaise(deliveryFeeInput) : 0;
  const billTotalPaise = subtotalPaise + deliveryFeePaise;

  const cashPaise = rupeesInputToPaise(cashInput);
  const upiPaise = rupeesInputToPaise(upiInput);
  const paidNowPaise = cashPaise + upiPaise;
  const remainingDuePaise = Math.max(0, billTotalPaise - paidNowPaise);
  const previousDuePaise = selectedCustomer?.currentDuePaise ?? 0;
  const updatedTotalDuePaise = previousDuePaise + remainingDuePaise;

  function openProductPicker(prod: PosProduct) {
    setActiveProduct(prod);
    setSelectedRateIdx(0);
    setQtyInput('1');
  }

  function addRateToBill(prod: PosProduct, rate: ItemRate, qtyToAdd: number) {
    const normalizedQty = rate.isLoose
      ? Number(qtyToAdd.toFixed(3))
      : Math.max(1, Math.round(qtyToAdd));
    const key = `${prod.id}:${rate.id || rate.unitType}`;
    const catName = categoryNameById.get(prod.categoryId);

    setLines((prev) => {
      const idx = prev.findIndex((l) => l.key === key);
      if (idx >= 0) {
        const next = [...prev];
        next[idx] = {
          ...next[idx],
          qty: Number((next[idx].qty + normalizedQty).toFixed(3)),
        };
        return next;
      }
      return [
        ...prev,
        {
          key,
          productId: prod.id,
          sku: prod.sku,
          productName: prod.name,
          categoryName: catName,
          itemRateId: rate.id || null,
          unitType: rate.unitType,
          isLoose: rate.isLoose,
          conversionFactor: rate.conversionFactor,
          unitPricePaise: rate.sellingPricePaise,
          qty: normalizedQty,
        },
      ];
    });
  }

  function addActiveProductToBill() {
    if (!activeProduct) return;
    const rate = activeProduct.rates[selectedRateIdx];
    if (!rate) return;
    const parsedQty = Number.parseFloat(qtyInput);
    if (!(parsedQty > 0)) return;
    addRateToBill(activeProduct, rate, parsedQty);
    setActiveProduct(null);
  }

  function updateLineQty(key: string, nextQty: number) {
    if (!(nextQty > 0)) {
      setLines((prev) => prev.filter((l) => l.key !== key));
      return;
    }
    setLines((prev) =>
      prev.map((l) => (l.key === key ? { ...l, qty: Number(nextQty.toFixed(3)) } : l))
    );
  }

  function changeLineUnit(lineKey: string, nextRateKey: string) {
    const current = lines.find((l) => l.key === lineKey);
    if (!current) return;
    const prod = productById.get(current.productId);
    if (!prod) return;
    const targetRate = prod.rates.find((r) => (r.id || r.unitType) === nextRateKey);
    if (!targetRate) return;

    const newKey = `${prod.id}:${targetRate.id || targetRate.unitType}`;
    setLines((prev) => {
      const existingTarget = prev.find((l) => l.key === newKey && l.key !== lineKey);
      if (existingTarget) {
        return prev
          .filter((l) => l.key !== lineKey)
          .map((l) =>
            l.key === newKey
              ? { ...l, qty: Number((l.qty + current.qty).toFixed(3)) }
              : l
          );
      }
      return prev.map((l) =>
        l.key === lineKey
          ? {
              ...l,
              key: newKey,
              itemRateId: targetRate.id || null,
              unitType: targetRate.unitType,
              isLoose: targetRate.isLoose,
              conversionFactor: targetRate.conversionFactor,
              unitPricePaise: targetRate.sellingPricePaise,
            }
          : l
      );
    });
  }

  function applyQuickPayment(mode: 'CASH' | 'UPI' | 'DUE') {
    if (mode === 'CASH') {
      setCashInput(paiseToInputString(billTotalPaise));
      setUpiInput('');
    } else if (mode === 'UPI') {
      setCashInput('');
      setUpiInput(paiseToInputString(billTotalPaise));
    } else {
      setCashInput('');
      setUpiInput('');
    }
  }

  async function handleFinalizeBill() {
    if (!context || !selectedGodownId || !selectedCustomerId) {
      setError('Select both a godown and a customer before generating the bill');
      return;
    }
    if (lines.length === 0) {
      setError('Add at least one product to the bill');
      return;
    }
    if (paidNowPaise > billTotalPaise) {
      setError('Paid Now (Cash + UPI) cannot exceed Current Bill Total');
      return;
    }

    const payments: Array<{ paymentMode: PaymentMode; amountPaise: number; referenceNo?: string | null }> = [];
    if (cashPaise > 0) payments.push({ paymentMode: 'CASH', amountPaise: cashPaise });
    if (upiPaise > 0) {
      payments.push({
        paymentMode: 'UPI',
        amountPaise: upiPaise,
        referenceNo: upiRef.trim() || null,
      });
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await staffPosApi.createInvoice(token, {
        branchId: context.branch.id,
        godownId: selectedGodownId,
        customerId: selectedCustomerId,
        orderType,
        deliveryFeePaise,
        isTaxEnabled: false,
        notes: notes.trim() || null,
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

      setFinalizedInvoice(res.invoice);
      setLines([]);
      setCashInput('');
      setUpiInput('');
      setUpiRef('');
      setDeliveryFeeInput('');
      setNotes('');
      await loadContext();
    } catch (err: any) {
      setError(err.message || 'Failed to finalize bill');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading && !context) {
    return (
      <div className="card" style={{ padding: 28, textAlign: 'center', color: 'var(--pos-muted)' }}>
        Loading Branch POS Terminal...
      </div>
    );
  }

  return (
    <>
      {error && (
        <div
          className="pill-due"
          style={{ padding: '10px 14px', borderRadius: 10, marginBottom: 12, fontWeight: 600 }}
        >
          {error}
        </div>
      )}

      <div className="pos-grid">
        {/* LEFT COLUMN — VISUAL PHOTO-BACKED PRODUCT & UNIT PICKER */}
        <div className="card" style={{ padding: 16 }}>
          <div
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: 10,
              justifyContent: 'space-between',
              alignItems: 'center',
              marginBottom: 12,
            }}
          >
            <div>
              <div style={{ fontWeight: 800, fontSize: 15 }}>Visual SKU & Unit Picker</div>
              <div style={{ fontSize: 11, color: 'var(--pos-muted)' }}>
                Click + Add for quick 1-tap billing or tap card image to pick alternate unit
              </div>
            </div>

            {context && !onChangeGodownId && (
              <select
                className="select"
                style={{ width: 'auto', minWidth: 200 }}
                value={selectedGodownId}
                onChange={(e) => setLocalGodownId(e.target.value)}
              >
                {context.godowns.map((g) => (
                  <option key={g.id} value={g.id}>
                    Godown: {g.name} ({g.code})
                  </option>
                ))}
              </select>
            )}
          </div>

          <div style={{ position: 'relative', marginBottom: 10 }}>
            <Search
              size={14}
              style={{ position: 'absolute', left: 11, top: 11, color: 'var(--pos-muted)' }}
            />
            <input
              ref={searchInputRef}
              className="input"
              style={{ paddingLeft: 32, paddingRight: 44 }}
              placeholder="Search SKU or product name (press / to focus)..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
            />
            <span
              style={{
                position: 'absolute',
                right: 10,
                top: 8,
                fontSize: 10,
                fontWeight: 700,
                padding: '2px 6px',
                borderRadius: 6,
                background: 'var(--pos-surface)',
                border: '1px solid var(--pos-border)',
                color: 'var(--pos-muted)',
              }}
            >
              /
            </span>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginBottom: 14 }}>
            <button
              type="button"
              className={`btn ${selectedCategoryId === 'ALL' ? 'btn-primary' : ''}`}
              style={{ padding: '6px 11px', fontSize: 11 }}
              onClick={() => setSelectedCategoryId('ALL')}
            >
              All ({context?.products.length ?? 0})
            </button>
            {context?.categories.map((cat) => {
              const photoKey = resolveProductPhotoKey(cat.name, cat.slug, cat.name);
              return (
                <button
                  type="button"
                  key={cat.id}
                  className={`btn ${selectedCategoryId === cat.id ? 'btn-primary' : ''}`}
                  style={{ padding: '6px 11px', fontSize: 11 }}
                  onClick={() => setSelectedCategoryId(cat.id)}
                >
                  <CategoryIcon photoKey={photoKey} size={13} />
                  {cat.name}
                </button>
              );
            })}
          </div>

          <div className="product-grid" style={{ maxHeight: '64vh', overflowY: 'auto', paddingRight: 4 }}>
            {filteredProducts.map((prod) => {
              const stock = prod.stockByGodown[selectedGodownId] ?? 0;
              const primaryRate = prod.rates[0];
              const primaryKey = primaryRate ? `${prod.id}:${primaryRate.id || primaryRate.unitType}` : '';
              const activeLine = primaryKey ? lines.find((l) => l.key === primaryKey) : undefined;
              const catName = categoryNameById.get(prod.categoryId);

              return (
                <div
                  key={prod.id}
                  className="sku-card"
                  style={{
                    opacity: prod.rates.length > 0 ? 1 : 0.55,
                  }}
                >
                  {/* Photo Container with Floating Corner Badges */}
                  <div
                    style={{ position: 'relative', cursor: prod.rates.length > 0 ? 'pointer' : 'not-allowed' }}
                    onClick={() => prod.rates.length > 0 && openProductPicker(prod)}
                    title="Click to select unit & quantity"
                  >
                    <ProductPhoto
                      name={prod.name}
                      sku={prod.sku}
                      categoryName={catName}
                      height={88}
                      borderRadius={10}
                    />
                    <span
                      className="tabular"
                      style={{
                        position: 'absolute',
                        top: 6,
                        left: 6,
                        background: 'rgba(26, 46, 64, 0.85)',
                        color: '#FFFFFF',
                        fontSize: 10,
                        fontWeight: 700,
                        padding: '2px 7px',
                        borderRadius: 6,
                        backdropFilter: 'blur(4px)',
                      }}
                    >
                      {prod.sku}
                    </span>
                    <span
                      className="tabular"
                      style={{
                        position: 'absolute',
                        top: 6,
                        right: 6,
                        background: stock > 0 ? 'var(--pos-sage)' : 'var(--pos-due)',
                        color: '#FFFFFF',
                        fontSize: 10,
                        fontWeight: 700,
                        padding: '2px 7px',
                        borderRadius: 999,
                      }}
                    >
                      {stock > 0 ? `${stock} ${prod.baseUnit}` : 'Out'}
                    </span>
                  </div>

                  {/* Title & Rate + Inline Morphing Stepper */}
                  <div
                    style={{ cursor: prod.rates.length > 0 ? 'pointer' : 'default' }}
                    onClick={() => prod.rates.length > 0 && openProductPicker(prod)}
                  >
                    <div
                      style={{
                        fontWeight: 800,
                        fontSize: 12.5,
                        color: 'var(--pos-charcoal)',
                        whiteSpace: 'nowrap',
                        overflow: 'hidden',
                        textOverflow: 'ellipsis',
                      }}
                      title={prod.name}
                    >
                      {prod.name}
                    </div>
                    <div
                      className="tabular"
                      style={{
                        fontWeight: 700,
                        fontSize: 12,
                        color: 'var(--pos-navy)',
                        marginTop: 3,
                      }}
                    >
                      {primaryRate
                        ? `${formatPaise(primaryRate.sellingPricePaise)} / ${primaryRate.unitType}`
                        : 'No rate'}
                    </div>
                  </div>

                  {primaryRate && (
                    activeLine ? (
                      <div
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          justifyContent: 'space-between',
                          background: 'var(--pos-navy)',
                          color: '#FFFFFF',
                          borderRadius: 8,
                          padding: '3px 6px',
                        }}
                      >
                        <button
                          type="button"
                          onClick={() =>
                            updateLineQty(
                              activeLine.key,
                              activeLine.qty - (activeLine.isLoose ? 0.5 : 1)
                            )
                          }
                          style={{
                            border: 'none',
                            background: 'rgba(255,255,255,0.16)',
                            color: '#FFFFFF',
                            borderRadius: 6,
                            width: 26,
                            height: 24,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                          }}
                        >
                          <Minus size={12} />
                        </button>
                        <span className="tabular" style={{ fontWeight: 800, fontSize: 12 }}>
                          {activeLine.qty} {activeLine.unitType}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            updateLineQty(
                              activeLine.key,
                              activeLine.qty + (activeLine.isLoose ? 0.5 : 1)
                            )
                          }
                          style={{
                            border: 'none',
                            background: 'rgba(255,255,255,0.16)',
                            color: '#FFFFFF',
                            borderRadius: 6,
                            width: 26,
                            height: 24,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            cursor: 'pointer',
                          }}
                        >
                          <Plus size={12} />
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ width: '100%', padding: '7px 10px', fontSize: 11.5 }}
                        onClick={() => addRateToBill(prod, primaryRate, 1)}
                      >
                        <Plus size={13} />
                        Add
                      </button>
                    )
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* RIGHT COLUMN — STREAMLINED ACTIVE COUNTER BILL PANEL */}
        <div className="card" style={{ padding: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, fontSize: 15 }}>
              <ShoppingCart size={16} color="var(--pos-navy)" />
              Active Counter Bill
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className={`btn ${orderType === 'WALK_IN' ? 'btn-primary' : ''}`}
                style={{ padding: '5px 10px', fontSize: 11 }}
                onClick={() => setOrderType('WALK_IN')}
              >
                WALK_IN
              </button>
              <button
                type="button"
                className={`btn ${orderType === 'DELIVERY' ? 'btn-ochre' : ''}`}
                style={{
                  padding: '5px 10px',
                  fontSize: 11,
                  ...(orderType === 'DELIVERY'
                    ? { background: 'var(--pos-ochre)', color: '#FFFFFF', borderColor: 'var(--pos-ochre)' }
                    : {}),
                }}
                onClick={() => setOrderType('DELIVERY')}
              >
                <Truck size={12} />
                DELIVERY
              </button>
            </div>
          </div>

          {/* Customer Selector + Previous Due */}
          <div
            style={{
              background: 'var(--bg-inset)',
              borderRadius: 12,
              padding: 12,
              marginBottom: 12,
              border: '1px solid var(--pos-border)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11, fontWeight: 700, marginBottom: 6 }}>
              <UserCheck size={13} color="var(--pos-navy)" />
              Customer & Running Credit Ledger
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.3fr', gap: 8, marginBottom: 8 }}>
              <input
                className="input"
                placeholder="Filter name / phone..."
                value={customerSearch}
                onChange={(e) => setCustomerSearch(e.target.value)}
              />
              <select
                className="select"
                value={selectedCustomerId}
                onChange={(e) => setSelectedCustomerId(e.target.value)}
              >
                {filteredCustomers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.shopName} ({c.phone})
                  </option>
                ))}
              </select>
            </div>
            {selectedCustomer && (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <span className="pill pill-accent">
                  Type: {selectedCustomer.customerType}
                </span>
                <span
                  className={`pill tabular ${previousDuePaise > 0 ? 'pill-due' : 'pill-sage'}`}
                  style={{ fontWeight: 700 }}
                >
                  Previous Due: {formatPaise(previousDuePaise)}
                </span>
              </div>
            )}
          </div>

          {/* Cart Line Items with 28x28 Thumbnail & Unit Selector */}
          <div
            style={{
              border: '1px solid var(--pos-border)',
              borderRadius: 12,
              maxHeight: 240,
              overflowY: 'auto',
              marginBottom: 12,
              background: '#FFFFFF',
            }}
          >
            {lines.length === 0 ? (
              <div style={{ padding: 20, textAlign: 'center', color: 'var(--pos-muted)', fontSize: 12 }}>
                No items added yet. Click + Add on any SKU card.
              </div>
            ) : (
              lines.map((line) => {
                const prod = productById.get(line.productId);
                const rates = prod?.rates ?? [];
                return (
                  <div
                    key={line.key}
                    style={{
                      display: 'grid',
                      gridTemplateColumns: '28px minmax(0, 1.3fr) auto auto auto',
                      gap: 8,
                      alignItems: 'center',
                      padding: '8px 10px',
                      borderBottom: '1px solid var(--pos-border)',
                    }}
                  >
                    <ProductPhoto
                      name={line.productName}
                      sku={line.sku}
                      categoryName={line.categoryName}
                      width={28}
                      height={28}
                      borderRadius={6}
                    />
                    <div style={{ minWidth: 0 }}>
                      <div
                        style={{
                          fontWeight: 700,
                          fontSize: 12,
                          whiteSpace: 'nowrap',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                        }}
                      >
                        {line.productName}
                      </div>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginTop: 2 }}>
                        {rates.length > 1 ? (
                          <select
                            className="select"
                            style={{
                              width: 'auto',
                              padding: '2px 6px',
                              fontSize: 10.5,
                              fontWeight: 700,
                            }}
                            value={line.itemRateId || line.unitType}
                            onChange={(e) => changeLineUnit(line.key, e.target.value)}
                          >
                            {rates.map((r) => (
                              <option key={r.id || r.unitType} value={r.id || r.unitType}>
                                {r.unitType} ({formatPaise(r.sellingPricePaise)})
                              </option>
                            ))}
                          </select>
                        ) : (
                          <span style={{ fontSize: 10, color: 'var(--pos-muted)' }} className="tabular">
                            {line.unitType} @ {formatPaise(line.unitPricePaise)}
                          </span>
                        )}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 3 }}>
                      <button
                        type="button"
                        className="btn"
                        style={{ padding: '4px 6px' }}
                        onClick={() => updateLineQty(line.key, line.qty - (line.isLoose ? 0.5 : 1))}
                      >
                        <Minus size={11} />
                      </button>
                      <input
                        className="input tabular"
                        style={{ width: 52, padding: '4px 4px', textAlign: 'center', fontSize: 12 }}
                        type="number"
                        step={line.isLoose ? '0.1' : '1'}
                        value={line.qty}
                        onChange={(e) => updateLineQty(line.key, Number.parseFloat(e.target.value) || 0)}
                      />
                      <button
                        type="button"
                        className="btn"
                        style={{ padding: '4px 6px' }}
                        onClick={() => updateLineQty(line.key, line.qty + (line.isLoose ? 0.5 : 1))}
                      >
                        <Plus size={11} />
                      </button>
                    </div>

                    <div className="tabular" style={{ fontWeight: 700, minWidth: 70, textAlign: 'right' }}>
                      {formatPaise(Math.round(line.qty * line.unitPricePaise))}
                    </div>

                    <button
                      type="button"
                      className="btn"
                      style={{ padding: '4px 6px', color: 'var(--pos-due)' }}
                      onClick={() => setLines((prev) => prev.filter((l) => l.key !== line.key))}
                      title="Remove item"
                    >
                      <X size={13} />
                    </button>
                  </div>
                );
              })
            )}
          </div>

          {/* Totals & Delivery Fee */}
          <div
            style={{
              background: 'var(--bg-inset)',
              borderRadius: 12,
              padding: 12,
              marginBottom: 12,
              display: 'grid',
              gap: 6,
              border: '1px solid var(--pos-border)',
            }}
            className="tabular"
          >
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Subtotal</span>
              <span>{formatPaise(subtotalPaise)}</span>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--pos-muted)' }}>
              <span>GST / Tax</span>
              <span>Not enabled</span>
            </div>
            {orderType === 'DELIVERY' && (
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                <span style={{ color: 'var(--pos-ochre)', fontWeight: 700 }}>Delivery Fee (₹)</span>
                <input
                  className="input tabular"
                  style={{ width: 110, padding: '5px 8px', textAlign: 'right' }}
                  placeholder="0.00"
                  value={deliveryFeeInput}
                  onChange={(e) => setDeliveryFeeInput(e.target.value)}
                />
              </div>
            )}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                fontWeight: 800,
                fontSize: 15,
                borderTop: '1px solid var(--pos-border)',
                paddingTop: 6,
              }}
            >
              <span>Current Bill Total</span>
              <span>{formatPaise(billTotalPaise)}</span>
            </div>
          </div>

          {/* Split Payments (CASH + UPI) */}
          <div style={{ marginBottom: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6, flexWrap: 'wrap', gap: 6 }}>
              <span style={{ fontWeight: 700, fontSize: 12 }}>Split Payment</span>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className="btn btn-sage"
                  style={{ padding: '4px 9px', fontSize: 11 }}
                  onClick={() => applyQuickPayment('CASH')}
                >
                  Full Cash
                </button>
                <button
                  type="button"
                  className="btn btn-ochre"
                  style={{ padding: '4px 9px', fontSize: 11 }}
                  onClick={() => applyQuickPayment('UPI')}
                >
                  Full UPI
                </button>
                <button
                  type="button"
                  className="btn btn-due"
                  style={{ padding: '4px 9px', fontSize: 11 }}
                  onClick={() => applyQuickPayment('DUE')}
                >
                  Mark Full Due
                </button>
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
              <div>
                <label style={{ display: 'block', fontSize: 10, fontWeight: 600, marginBottom: 3 }}>Cash (₹)</label>
                <input
                  className="input tabular"
                  placeholder="0.00"
                  value={cashInput}
                  onChange={(e) => setCashInput(e.target.value)}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 10, fontWeight: 600, marginBottom: 3 }}>UPI (₹)</label>
                <input
                  className="input tabular"
                  placeholder="0.00"
                  value={upiInput}
                  onChange={(e) => setUpiInput(e.target.value)}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 10, fontWeight: 600, marginBottom: 3 }}>UPI Ref (Opt)</label>
                <input
                  className="input"
                  placeholder="Txn ID"
                  value={upiRef}
                  onChange={(e) => setUpiRef(e.target.value)}
                />
              </div>
            </div>
          </div>

          <input
            className="input"
            style={{ marginBottom: 12 }}
            placeholder="Counter note (optional)..."
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />

          {/* Live Due Footer */}
          <div
            style={{
              background: 'var(--bg-inset)',
              borderRadius: 12,
              padding: 12,
              marginBottom: 12,
              display: 'grid',
              gap: 5,
              border: '1px solid var(--pos-border)',
            }}
            className="tabular"
          >
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Paid Now</span>
              <strong style={{ color: 'var(--pos-sage)' }}>{formatPaise(paidNowPaise)}</strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between' }}>
              <span>Remaining Due (This Bill)</span>
              <strong style={{ color: remainingDuePaise > 0 ? 'var(--pos-due)' : 'var(--pos-charcoal)' }}>
                {formatPaise(remainingDuePaise)}
              </strong>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', borderTop: '1px solid var(--pos-border)', paddingTop: 5 }}>
              <span>Updated Total Customer Due</span>
              <strong style={{ color: updatedTotalDuePaise > 0 ? 'var(--pos-due)' : 'var(--pos-charcoal)' }}>
                {formatPaise(updatedTotalDuePaise)}
              </strong>
            </div>
          </div>

          <button
            type="button"
            className="btn btn-primary"
            style={{ width: '100%', padding: '12px 16px', fontSize: 13 }}
            disabled={submitting || lines.length === 0}
            onClick={() => void handleFinalizeBill()}
          >
            <Lock size={14} />
            {submitting ? 'Finalizing & Locking...' : 'Generate & Lock Bill'}
          </button>
        </div>
      </div>

      {/* UNIT & QUANTITY PICKER MODAL */}
      {activeProduct && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(26, 46, 64, 0.48)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: 16,
          }}
          onClick={() => setActiveProduct(null)}
        >
          <div
            className="card"
            style={{ width: '100%', maxWidth: 420, padding: 20 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginBottom: 12 }}>
              <ProductPhoto
                name={activeProduct.name}
                sku={activeProduct.sku}
                categoryName={categoryNameById.get(activeProduct.categoryId)}
                width={54}
                height={54}
                borderRadius={10}
              />
              <div>
                <div style={{ fontWeight: 800, fontSize: 15 }}>{activeProduct.name}</div>
                <div style={{ fontSize: 11, color: 'var(--pos-muted)' }} className="tabular">
                  {activeProduct.sku} · Available: {activeProduct.stockByGodown[selectedGodownId] ?? 0}{' '}
                  {activeProduct.baseUnit}
                </div>
              </div>
            </div>

            <label style={{ display: 'block', fontSize: 11, fontWeight: 600, marginBottom: 6 }}>
              Select Sales Unit
            </label>
            <div style={{ display: 'grid', gap: 6, marginBottom: 12 }}>
              {activeProduct.rates.map((r, idx) => (
                <button
                  key={r.id || r.unitType}
                  type="button"
                  className={`btn ${selectedRateIdx === idx ? 'btn-primary' : ''}`}
                  style={{ justifyContent: 'space-between' }}
                  onClick={() => setSelectedRateIdx(idx)}
                >
                  <span>
                    {r.unitType} ({r.isLoose ? 'Loose' : 'Pack'} · {r.conversionFactor} {r.baseUnit})
                  </span>
                  <span className="tabular">{formatPaise(r.sellingPricePaise)}</span>
                </button>
              ))}
            </div>

            <label style={{ display: 'block', fontSize: 11, fontWeight: 600, marginBottom: 5 }}>
              Quantity ({activeProduct.rates[selectedRateIdx]?.isLoose ? 'Decimal allowed' : 'Whole units'})
            </label>
            <input
              className="input tabular"
              type="number"
              step={activeProduct.rates[selectedRateIdx]?.isLoose ? '0.1' : '1'}
              value={qtyInput}
              onChange={(e) => setQtyInput(e.target.value)}
              autoFocus
            />

            <div
              style={{
                marginTop: 12,
                padding: 10,
                borderRadius: 8,
                background: 'var(--bg-inset)',
                display: 'flex',
                justifyContent: 'space-between',
                fontWeight: 700,
              }}
              className="tabular"
            >
              <span>Line Preview</span>
              <span>
                {formatPaise(
                  Math.round(
                    (Number.parseFloat(qtyInput) || 0) *
                      (activeProduct.rates[selectedRateIdx]?.sellingPricePaise ?? 0)
                  )
                )}
              </span>
            </div>

            <div style={{ display: 'flex', gap: 8, marginTop: 14 }}>
              <button type="button" className="btn btn-primary" style={{ flex: 1 }} onClick={addActiveProductToBill}>
                Add to Bill
              </button>
              <button type="button" className="btn" onClick={() => setActiveProduct(null)}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}

      {/* FINALIZED BILL CONFIRMATION MODAL */}
      {finalizedInvoice && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(26, 46, 64, 0.52)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 1000,
            padding: 16,
          }}
          onClick={() => setFinalizedInvoice(null)}
        >
          <div
            className="card"
            style={{ width: '100%', maxWidth: 440, padding: 22 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10 }}>
              <CheckCircle2 size={20} color="var(--pos-sage)" />
              <div style={{ fontWeight: 800, fontSize: 16 }} className="tabular">
                {finalizedInvoice.invoice_number}
              </div>
            </div>
            <span className="pill pill-sage" style={{ marginBottom: 14 }}>
              <Lock size={11} />
              Finalized — Cannot be edited
            </span>

            <div
              style={{
                background: 'var(--bg-inset)',
                padding: 12,
                borderRadius: 10,
                display: 'grid',
                gap: 6,
                marginBottom: 16,
              }}
              className="tabular"
            >
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Bill Total</span>
                <strong>{formatPaise(finalizedInvoice.total_amount_paise)}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Paid Now</span>
                <strong style={{ color: 'var(--pos-sage)' }}>{formatPaise(finalizedInvoice.paid_amount_paise)}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--pos-due)' }}>
                <span>Remaining Due (This Bill)</span>
                <strong>{formatPaise(finalizedInvoice.due_amount_paise)}</strong>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="btn btn-primary"
                style={{ flex: 1 }}
                onClick={() => printPosInvoice(finalizedInvoice)}
              >
                <Printer size={14} />
                Print Bill / Receipt
              </button>
              <button type="button" className="btn" onClick={() => setFinalizedInvoice(null)}>
                New Bill
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
