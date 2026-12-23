import { useEffect, useMemo, useState } from 'react';
import { Banknote, CheckCircle2, Eye, Lock, Printer, RefreshCw, RotateCcw, Search, X } from 'lucide-react';
import { adminApi, formatRupees, rupeesInputToPaise } from '../services/api';
import { printDueReceipt, type PrintableDueReceipt } from '../../../shared/utils/posPrint';

export function DueCollectionsPage({
  token,
  refreshSignal,
  onDataChanged,
}: {
  token: string;
  refreshSignal?: number;
  onDataChanged?: () => void;
}) {
  const [customers, setCustomers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'DAILY' | 'MONTHLY'>('ALL');
  const [error, setError] = useState<string | null>(null);

  const [drawerCustomer, setDrawerCustomer] = useState<any | null>(null);
  const [selectedInvoiceId, setSelectedInvoiceId] = useState('');
  const [mode, setMode] = useState<'CASH' | 'UPI' | 'BANK_TRANSFER'>('CASH');
  const [amountText, setAmountText] = useState('');
  const [refNo, setRefNo] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<PrintableDueReceipt | null>(null);
  const [billingSaving, setBillingSaving] = useState(false);
  const [editType, setEditType] = useState<'DAILY' | 'MONTHLY'>('DAILY');
  const [editLimitRupees, setEditLimitRupees] = useState('0');

  async function loadSummary() {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getDueSummary(token);
      setCustomers(res.customers || []);
    } catch (err: any) {
      setError(err.message || 'Failed to load due ledger');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadSummary();
  }, [token, refreshSignal]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter((c) => {
      if (typeFilter !== 'ALL' && c.customerType !== typeFilter) return false;
      if (
        q &&
        !String(c.shopName || '').toLowerCase().includes(q) &&
        !String(c.name || '').toLowerCase().includes(q) &&
        !String(c.phone || '').includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [customers, search, typeFilter]);

  function openCollectDrawer(cust: any) {
    setDrawerCustomer(cust);
    setEditType(cust.customerType === 'MONTHLY' ? 'MONTHLY' : 'DAILY');
    setEditLimitRupees(cust.creditLimitPaise > 0 ? String(Math.round(cust.creditLimitPaise / 100)) : '0');
    setReceipt(null);
    setError(null);
    const first = cust.openInvoices?.[0];
    setSelectedInvoiceId(first?.id ?? '');
    setAmountText(first ? (first.dueAmountPaise / 100).toFixed(2) : '');
    setMode('CASH');
    setRefNo('');
    setNotes('');
  }

  const activeInvoice = useMemo(
    () => drawerCustomer?.openInvoices?.find((i: any) => i.id === selectedInvoiceId) ?? null,
    [drawerCustomer, selectedInvoiceId]
  );

  async function handleSaveCustomerBilling() {
    if (!drawerCustomer) return;
    setBillingSaving(true);
    setError(null);
    try {
      const val = Number.parseFloat(editLimitRupees || '0');
      const creditLimitPaise = Number.isFinite(val) && val > 0 ? Math.round(val * 100) : 0;
      await adminApi.updateCustomerBilling(token, drawerCustomer.customerId, {
        customerType: editType,
        creditLimitPaise,
      });
      setDrawerCustomer((prev: any) =>
        prev ? { ...prev, customerType: editType, creditLimitPaise } : prev
      );
      await loadSummary();
      onDataChanged?.();
    } catch (err: any) {
      setError(err.message || 'Failed to update billing cycle');
    } finally {
      setBillingSaving(false);
    }
  }

  async function handleCollect() {
    if (!drawerCustomer || !activeInvoice) return;
    const amountPaise = rupeesInputToPaise(amountText);
    if (!(amountPaise > 0) || amountPaise > activeInvoice.dueAmountPaise) {
      setError(`Amount must be between ₹0.01 and ${formatRupees(activeInvoice.dueAmountPaise)}`);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const previousDuePaise = activeInvoice.dueAmountPaise;
      const res = await adminApi.collectInstallment(token, activeInvoice.id, {
        customerId: drawerCustomer.customerId,
        paymentMode: mode,
        amountPaise,
        referenceNo: refNo.trim() || null,
        notes: notes.trim() || null,
      });

      setReceipt({
        receiptRef: `RCPT-${Date.now().toString().slice(-6)}`,
        invoiceNumber: res.invoice.invoice_number,
        customerName: drawerCustomer.shopName,
        customerPhone: drawerCustomer.phone,
        previousDuePaise,
        amountPaidPaise: amountPaise,
        paymentMode: mode,
        referenceNo: refNo.trim() || null,
        remainingDuePaise: res.invoice.due_amount_paise,
        collectedAt: new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' }),
      });

      await loadSummary();
      onDataChanged?.();
    } catch (err: any) {
      setError(err.message || 'Installment collection failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="card" style={{ padding: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <div>
          <h2 style={{ margin: 0 }}>Due Collections & Customer Credit Ledger</h2>
          <p style={{ margin: '4px 0 0', fontSize: 12, opacity: 0.7 }}>
            Collect partial or full installments against locked branch invoices
          </p>
        </div>
        <button className="btn btn-secondary" onClick={() => void loadSummary()} disabled={loading}>
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', marginBottom: 14 }}>
        <div style={{ position: 'relative', flex: '1 1 240px' }}>
          <Search size={14} style={{ position: 'absolute', left: 10, top: 11, opacity: 0.55 }} />
          <input
            className="input"
            style={{ paddingLeft: 30, width: '100%' }}
            placeholder="Search customer name or phone..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          {(['ALL', 'DAILY', 'MONTHLY'] as const).map((t) => (
            <button
              key={t}
              className={`btn ${typeFilter === t ? 'btn-primary' : 'btn-secondary'}`}
              onClick={() => setTypeFilter(t)}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="pill pill-rejected" style={{ display: 'block', padding: '8px 12px', marginBottom: 12 }}>
          {error}
        </div>
      )}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Customer</th>
              <th>Phone</th>
              <th>Type</th>
              <th>Open Bills</th>
              <th>Credit Limit</th>
              <th>Total Running Due</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={7} style={{ textAlign: 'center', padding: 24 }}>
                  Loading customer due ledger...
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ textAlign: 'center', padding: 24 }}>
                  No customers with pending dues.
                </td>
              </tr>
            ) : (
              filtered.map((c) => (
                <tr key={c.customerId}>
                  <td style={{ fontWeight: 700 }}>{c.shopName}</td>
                  <td>{c.phone}</td>
                  <td>
                    <span className={`pill ${c.customerType === 'MONTHLY' ? 'pill-accepted' : 'pill-pending'}`}>
                      {c.customerType}
                    </span>
                  </td>
                  <td>{c.openDueInvoicesCount}</td>
                  <td>{c.creditLimitPaise > 0 ? formatRupees(c.creditLimitPaise) : '—'}</td>
                  <td style={{ fontWeight: 700, color: '#B85248' }}>{formatRupees(c.currentDuePaise)}</td>
                  <td>
                    <button
                      className="btn btn-primary"
                      disabled={!c.openInvoices?.length}
                      onClick={() => openCollectDrawer(c)}
                    >
                      <Banknote size={13} /> Collect Payment
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {drawerCustomer && (
        <div className="drawer-backdrop" onClick={() => setDrawerCustomer(null)}>
          <div className="drawer" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <div>
                <h3 style={{ margin: 0 }}>{drawerCustomer.shopName}</h3>
                <div style={{ fontSize: 12, opacity: 0.75 }}>
                  {drawerCustomer.phone} · Running Due: {formatRupees(drawerCustomer.currentDuePaise)}
                </div>
              </div>
              <button className="btn btn-secondary" onClick={() => setDrawerCustomer(null)}>
                <X size={15} />
              </button>
            </div>

            <div
              style={{
                background: 'var(--bg-inset)',
                borderRadius: 10,
                padding: 12,
                marginBottom: 14,
                display: 'grid',
                gap: 8,
              }}
            >
              <div style={{ fontSize: 12, fontWeight: 700 }}>Billing Cycle & Credit Limit</div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 8, alignItems: 'end' }}>
                <div>
                  <label style={{ display: 'block', fontSize: 11, marginBottom: 3 }}>Type</label>
                  <select
                    className="select"
                    value={editType}
                    onChange={(e) => setEditType(e.target.value as 'DAILY' | 'MONTHLY')}
                  >
                    <option value="DAILY">DAILY</option>
                    <option value="MONTHLY">MONTHLY</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 11, marginBottom: 3 }}>Credit Limit (₹)</label>
                  <input
                    className="input"
                    type="number"
                    min={0}
                    value={editLimitRupees}
                    onChange={(e) => setEditLimitRupees(e.target.value)}
                  />
                </div>
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={billingSaving}
                  onClick={() => void handleSaveCustomerBilling()}
                >
                  {billingSaving ? 'Saving...' : 'Save'}
                </button>
              </div>
            </div>

            {receipt ? (
              <div className="card" style={{ padding: 14 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, marginBottom: 10 }}>
                  <CheckCircle2 size={18} color="#4E7A5B" />
                  Installment Recorded ({receipt.receiptRef})
                </div>
                <div style={{ display: 'grid', gap: 6, marginBottom: 14, fontSize: 13 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Invoice</span>
                    <strong>{receipt.invoiceNumber}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Previous Due</span>
                    <span>{formatRupees(receipt.previousDuePaise)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#4E7A5B' }}>
                    <span>Paid Now ({receipt.paymentMode})</span>
                    <strong>{formatRupees(receipt.amountPaidPaise)}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#B85248' }}>
                    <span>Remaining Due</span>
                    <strong>{formatRupees(receipt.remainingDuePaise)}</strong>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="btn btn-primary" style={{ flex: 1 }} onClick={() => printDueReceipt(receipt)}>
                    <Printer size={14} /> Print Receipt
                  </button>
                  <button className="btn btn-secondary" onClick={() => setDrawerCustomer(null)}>
                    Done
                  </button>
                </div>
              </div>
            ) : (
              <>
                <div style={{ marginBottom: 12 }}>
                  <label style={{ display: 'block', fontSize: 11, fontWeight: 600, marginBottom: 4 }}>
                    Select Unpaid Invoice
                  </label>
                  <select
                    className="input"
                    style={{ width: '100%' }}
                    value={selectedInvoiceId}
                    onChange={(e) => {
                      setSelectedInvoiceId(e.target.value);
                      const inv = drawerCustomer.openInvoices.find((i: any) => i.id === e.target.value);
                      if (inv) setAmountText((inv.dueAmountPaise / 100).toFixed(2));
                    }}
                  >
                    {drawerCustomer.openInvoices.map((inv: any) => (
                      <option key={inv.id} value={inv.id}>
                        {inv.invoiceNumber} — Due {formatRupees(inv.dueAmountPaise)}
                      </option>
                    ))}
                  </select>
                </div>

                {activeInvoice && (
                  <>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 12 }}>
                      <div>
                        <label style={{ display: 'block', fontSize: 11, fontWeight: 600, marginBottom: 4 }}>
                          Payment Mode
                        </label>
                        <select
                          className="input"
                          style={{ width: '100%' }}
                          value={mode}
                          onChange={(e) => setMode(e.target.value as any)}
                        >
                          <option value="CASH">CASH</option>
                          <option value="UPI">UPI</option>
                          <option value="BANK_TRANSFER">BANK_TRANSFER</option>
                        </select>
                      </div>
                      <div>
                        <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 4 }}>
                          <label style={{ fontSize: 11, fontWeight: 600 }}>Amount (₹)</label>
                          <button
                            type="button"
                            className="btn btn-secondary"
                            style={{ padding: '2px 6px', fontSize: 10 }}
                            onClick={() => setAmountText((activeInvoice.dueAmountPaise / 100).toFixed(2))}
                          >
                            Pay Full Due
                          </button>
                        </div>
                        <input
                          className="input"
                          style={{ width: '100%' }}
                          value={amountText}
                          onChange={(e) => setAmountText(e.target.value)}
                        />
                      </div>
                    </div>

                    <div style={{ marginBottom: 12 }}>
                      <label style={{ display: 'block', fontSize: 11, fontWeight: 600, marginBottom: 4 }}>
                        Reference No.
                      </label>
                      <input
                        className="input"
                        style={{ width: '100%' }}
                        placeholder="Optional UPI / Bank ref"
                        value={refNo}
                        onChange={(e) => setRefNo(e.target.value)}
                      />
                    </div>

                    <div style={{ marginBottom: 16 }}>
                      <label style={{ display: 'block', fontSize: 11, fontWeight: 600, marginBottom: 4 }}>
                        Notes
                      </label>
                      <input
                        className="input"
                        style={{ width: '100%' }}
                        placeholder="Optional note"
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                      />
                    </div>

                    <button
                      className="btn btn-primary"
                      style={{ width: '100%' }}
                      disabled={submitting}
                      onClick={() => void handleCollect()}
                    >
                      <Banknote size={14} /> {submitting ? 'Recording...' : 'Record Installment'}
                    </button>
                  </>
                )}
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function BranchInvoicesPage({
  token,
  refreshSignal,
  onDataChanged,
}: {
  token: string;
  refreshSignal?: number;
  onDataChanged?: () => void;
}) {
  const [invoices, setInvoices] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [selected, setSelected] = useState<any | null>(null);
  const [showReturn, setShowReturn] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Return modal state
  const [selectedItemId, setSelectedItemId] = useState('');
  const [qtyText, setQtyText] = useState('1');
  const [refundMode, setRefundMode] = useState<'CASH' | 'UPI' | 'STORE_CREDIT'>('CASH');
  const [reason, setReason] = useState('Damaged Goods');
  const [submittingReturn, setSubmittingReturn] = useState(false);

  async function loadInvoices() {
    setLoading(true);
    setError(null);
    try {
      const res = await adminApi.getPosInvoices(token);
      setInvoices(res.invoices || []);
    } catch (err: any) {
      setError(err.message || 'Failed to load branch invoices');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadInvoices();
  }, [token, refreshSignal]);

  async function openInvoice(inv: any) {
    try {
      const res = await adminApi.getPosInvoice(token, inv.id);
      setSelected(res.invoice);
      setShowReturn(false);
    } catch {
      setSelected(inv);
    }
  }

  const returnableItems = useMemo(() => {
    if (!selected) return [];
    const returnedByItem = new Map<string, number>();
    for (const r of selected.returns ?? []) {
      returnedByItem.set(
        r.invoice_item_id,
        (returnedByItem.get(r.invoice_item_id) ?? 0) + Number(r.return_qty || 0)
      );
    }
    return (selected.items ?? []).map((it: any) => {
      const alreadyReturned = Number((returnedByItem.get(it.id) ?? 0).toFixed(4));
      const remaining = Number(Math.max(0, Number(it.qty) - alreadyReturned).toFixed(4));
      return { ...it, alreadyReturned, remaining };
    });
  }, [selected]);

  const activeReturnItem = returnableItems.find((i: any) => i.id === selectedItemId) ?? returnableItems[0] ?? null;
  const parsedReturnQty = Number.parseFloat(qtyText) || 0;
  const returnValuePaise =
    activeReturnItem && activeReturnItem.qty > 0 && parsedReturnQty > 0
      ? Math.round((parsedReturnQty / activeReturnItem.qty) * activeReturnItem.line_total_paise)
      : 0;
  const dueDeductedPaise = selected ? Math.min(returnValuePaise, selected.due_amount_paise) : 0;
  const refundPayablePaise = Math.max(0, returnValuePaise - dueDeductedPaise);

  async function handleProcessReturn() {
    if (!selected || !activeReturnItem) return;
    if (!(parsedReturnQty > 0) || parsedReturnQty > activeReturnItem.remaining) {
      setError(`Return qty must be between 0 and ${activeReturnItem.remaining}`);
      return;
    }
    setSubmittingReturn(true);
    setError(null);
    try {
      const res = await adminApi.processReturn(token, selected.id, {
        invoiceItemId: activeReturnItem.id,
        returnQty: parsedReturnQty,
        refundMode: refundPayablePaise > 0 ? refundMode : null,
        reason: reason.trim() || 'Item Returned',
      });
      setSelected(res.invoice);
      setShowReturn(false);
      setToast(
        `Restocked ${parsedReturnQty} × ${activeReturnItem.product_name} · Due deducted ${formatRupees(
          dueDeductedPaise
        )}, Refund ${formatRupees(refundPayablePaise)}`
      );
      await loadInvoices();
      onDataChanged?.();
    } catch (err: any) {
      setError(err.message || 'Return processing failed');
    } finally {
      setSubmittingReturn(false);
    }
  }

  return (
    <div className="card" style={{ padding: 20 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <div>
          <h2 style={{ margin: 0 }}>Branch Invoices & Item Returns</h2>
          <p style={{ margin: '4px 0 0', fontSize: 12, opacity: 0.7 }}>
            Inspect locked POS bills, view returns history, and process due-first returns
          </p>
        </div>
        <button className="btn btn-secondary" onClick={() => void loadInvoices()} disabled={loading}>
          <RefreshCw size={14} /> Refresh
        </button>
      </div>

      {toast && (
        <div className="pill pill-accepted" style={{ display: 'block', padding: '8px 12px', marginBottom: 12 }}>
          <CheckCircle2 size={14} /> {toast}
        </div>
      )}
      {error && (
        <div className="pill pill-rejected" style={{ display: 'block', padding: '8px 12px', marginBottom: 12 }}>
          {error}
        </div>
      )}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Invoice #</th>
              <th>Type</th>
              <th>Customer</th>
              <th>Total</th>
              <th>Paid</th>
              <th>Due</th>
              <th>Status</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={8} style={{ textAlign: 'center', padding: 24 }}>
                  Loading branch invoices...
                </td>
              </tr>
            ) : invoices.length === 0 ? (
              <tr>
                <td colSpan={8} style={{ textAlign: 'center', padding: 24 }}>
                  No POS invoices found for this godown.
                </td>
              </tr>
            ) : (
              invoices.map((inv) => (
                <tr key={inv.id} style={{ cursor: 'pointer' }} onClick={() => void openInvoice(inv)}>
                  <td style={{ fontWeight: 700 }}>{inv.invoice_number}</td>
                  <td>
                    <span className="pill pill-accepted">{inv.order_type}</span>
                  </td>
                  <td>{inv.customer_name || inv.customer_id}</td>
                  <td style={{ fontWeight: 700 }}>{formatRupees(inv.total_amount_paise)}</td>
                  <td>{formatRupees(inv.paid_amount_paise)}</td>
                  <td style={{ fontWeight: 700, color: inv.due_amount_paise > 0 ? '#B85248' : '#4E7A5B' }}>
                    {formatRupees(inv.due_amount_paise)}
                  </td>
                  <td>
                    <span className="pill pill-accepted">
                      <Lock size={11} /> Locked
                    </span>
                  </td>
                  <td>
                    <button
                      className="btn btn-secondary"
                      onClick={(e) => {
                        e.stopPropagation();
                        void openInvoice(inv);
                      }}
                    >
                      <Eye size={13} /> Inspect
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {selected && (
        <div className="drawer-backdrop" onClick={() => setSelected(null)}>
          <div className="drawer" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <div>
                <h3 style={{ margin: 0 }}>{selected.invoice_number}</h3>
                <span className="pill pill-accepted" style={{ marginTop: 4 }}>
                  <Lock size={11} /> Finalized — Locked
                </span>
              </div>
              <button className="btn btn-secondary" onClick={() => setSelected(null)}>
                <X size={15} />
              </button>
            </div>

            <div style={{ marginBottom: 14, fontSize: 12 }}>
              <strong>{selected.customer_name}</strong> ({selected.customer_phone}) · Total{' '}
              <strong>{formatRupees(selected.total_amount_paise)}</strong> · Due{' '}
              <strong style={{ color: '#B85248' }}>{formatRupees(selected.due_amount_paise)}</strong>
            </div>

            <div style={{ fontWeight: 700, fontSize: 12, marginBottom: 6 }}>Items</div>
            <div style={{ border: '1px solid var(--border)', borderRadius: 10, marginBottom: 14 }}>
              {returnableItems.map((it: any) => (
                <div
                  key={it.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    padding: '8px 10px',
                    borderBottom: '1px solid var(--border)',
                    fontSize: 12,
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 600 }}>{it.product_name}</div>
                    <div style={{ fontSize: 11, opacity: 0.7 }}>
                      Orig: {it.qty} · Returned: {it.alreadyReturned} · Rem: {it.remaining}
                    </div>
                  </div>
                  <strong>{formatRupees(it.line_total_paise)}</strong>
                </div>
              ))}
            </div>

            <div style={{ fontWeight: 700, fontSize: 12, marginBottom: 6 }}>Returns History</div>
            {(selected.returns ?? []).length === 0 ? (
              <div style={{ fontSize: 11, opacity: 0.7, marginBottom: 14 }}>No returns recorded.</div>
            ) : (
              <div style={{ border: '1px solid var(--border)', borderRadius: 10, marginBottom: 14 }}>
                {(selected.returns ?? []).map((r: any) => (
                  <div key={r.id} style={{ padding: '8px 10px', borderBottom: '1px solid var(--border)', fontSize: 11 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                      <span>Qty: {r.return_qty}</span>
                      <span>
                        Due Deducted: {formatRupees(r.due_deducted_paise)} · Refund: {formatRupees(r.refund_paise)}
                      </span>
                    </div>
                    <div style={{ opacity: 0.75 }}>
                      {r.reason} {r.refund_mode ? `· ${r.refund_mode}` : ''} · {r.created_at}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {!showReturn ? (
              <button
                className="btn btn-primary"
                style={{ width: '100%' }}
                onClick={() => {
                  const first = returnableItems.find((i: any) => i.remaining > 0) ?? returnableItems[0];
                  setSelectedItemId(first?.id ?? '');
                  setQtyText(String(Math.min(1, first?.remaining ?? 1)));
                  setShowReturn(true);
                }}
              >
                <RotateCcw size={14} /> Process Item Return
              </button>
            ) : (
              <div className="card" style={{ padding: 14, marginTop: 10 }}>
                <div style={{ fontWeight: 700, marginBottom: 10 }}>Process Return (Due-First Policy)</div>
                <div style={{ marginBottom: 10 }}>
                  <label style={{ display: 'block', fontSize: 11, fontWeight: 600, marginBottom: 4 }}>Item</label>
                  <select
                    className="input"
                    style={{ width: '100%' }}
                    value={activeReturnItem?.id ?? ''}
                    onChange={(e) => setSelectedItemId(e.target.value)}
                  >
                    {returnableItems.map((it: any) => (
                      <option key={it.id} value={it.id} disabled={it.remaining <= 0}>
                        {it.product_name} (Rem: {it.remaining})
                      </option>
                    ))}
                  </select>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginBottom: 10 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 11, fontWeight: 600, marginBottom: 4 }}>
                      Return Qty
                    </label>
                    <input
                      className="input"
                      style={{ width: '100%' }}
                      type="number"
                      step={activeReturnItem?.is_loose ? '0.1' : '1'}
                      value={qtyText}
                      onChange={(e) => setQtyText(e.target.value)}
                    />
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 11, fontWeight: 600, marginBottom: 4 }}>
                      Refund Mode
                    </label>
                    <select
                      className="input"
                      style={{ width: '100%' }}
                      value={refundMode}
                      onChange={(e) => setRefundMode(e.target.value as any)}
                    >
                      <option value="CASH">CASH</option>
                      <option value="UPI">UPI</option>
                      <option value="STORE_CREDIT">STORE_CREDIT</option>
                    </select>
                  </div>
                </div>
                <div style={{ marginBottom: 10 }}>
                  <label style={{ display: 'block', fontSize: 11, fontWeight: 600, marginBottom: 4 }}>Reason</label>
                  <input
                    className="input"
                    style={{ width: '100%' }}
                    value={reason}
                    onChange={(e) => setReason(e.target.value)}
                  />
                </div>
                <div style={{ fontSize: 12, display: 'grid', gap: 4, marginBottom: 12 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Return Value</span>
                    <strong>{formatRupees(returnValuePaise)}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#4E7A5B' }}>
                    <span>Deducted from Due</span>
                    <strong>{formatRupees(dueDeductedPaise)}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: '#B85248' }}>
                    <span>Refund Payable</span>
                    <strong>{formatRupees(refundPayablePaise)}</strong>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button
                    className="btn btn-primary"
                    style={{ flex: 1 }}
                    disabled={submittingReturn}
                    onClick={() => void handleProcessReturn()}
                  >
                    {submittingReturn ? 'Processing...' : 'Confirm Return'}
                  </button>
                  <button className="btn btn-secondary" onClick={() => setShowReturn(false)}>
                    Cancel
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export function AdminAssistedOrderPage({
  token,
  onDataChanged,
}: {
  token: string;
  onDataChanged?: () => void;
}) {
  const [context, setContext] = useState<any | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [customerSearch, setCustomerSearch] = useState('');
  const [customerId, setCustomerId] = useState('');
  const [godownId, setGodownId] = useState('');
  const [productSearch, setProductSearch] = useState('');
  const [selectedProductId, setSelectedProductId] = useState('');
  const [selectedRateIdx, setSelectedRateIdx] = useState(0);
  const [qtyInput, setQtyInput] = useState('1');
  const [deliveryFeeInput, setDeliveryFeeInput] = useState('0');
  const [notes, setNotes] = useState('');
  const [lines, setLines] = useState<any[]>([]);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    setLoading(true);
    adminApi
      .getPosContext(token)
      .then((res) => {
        setContext(res);
        if (res.godowns?.length) setGodownId(res.godowns[0].id);
        if (res.customers?.length) setCustomerId(res.customers[0].id);
        if (res.products?.length) setSelectedProductId(res.products[0].id);
      })
      .catch((e: any) => setError(e.message || 'Failed to load POS context'))
      .finally(() => setLoading(false));
  }, [token]);

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    return (context?.customers || []).filter(
      (c: any) =>
        !q ||
        String(c.shopName || '').toLowerCase().includes(q) ||
        String(c.phone || '').includes(q)
    );
  }, [context, customerSearch]);

  const selectedCustomer = (context?.customers || []).find((c: any) => c.id === customerId);
  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    return (context?.products || []).filter(
      (p: any) =>
        !q || String(p.name || '').toLowerCase().includes(q) || String(p.sku || '').toLowerCase().includes(q)
    );
  }, [context, productSearch]);

  const selectedProduct = (context?.products || []).find((p: any) => p.id === selectedProductId);
  const activeRate = selectedProduct?.rates?.[selectedRateIdx] ?? selectedProduct?.rates?.[0] ?? null;

  const subtotalPaise = lines.reduce((sum, l) => sum + Math.round(l.qty * l.unitPricePaise), 0);
  const deliveryFeePaise = rupeesInputToPaise(deliveryFeeInput);
  const totalPaise = subtotalPaise + deliveryFeePaise;

  function addLine() {
    if (!selectedProduct || !activeRate) return;
    const qty = Number.parseFloat(qtyInput) || 0;
    if (!(qty > 0)) return;
    setLines((prev) => [
      ...prev,
      {
        key: `${selectedProduct.id}-${Date.now()}`,
        productId: selectedProduct.id,
        itemRateId: activeRate.id || null,
        productName: selectedProduct.name,
        sku: selectedProduct.sku,
        unitType: activeRate.unitType,
        isLoose: activeRate.isLoose,
        conversionFactor: activeRate.conversionFactor,
        unitPricePaise: activeRate.sellingPricePaise,
        qty,
      },
    ]);
  }

  async function handleSubmit() {
    if (!context || !customerId || !godownId || lines.length === 0) return;
    setSubmitting(true);
    setError(null);
    setToast(null);
    try {
      const res = await adminApi.createPosInvoice(token, {
        branchId: context.branch.id,
        godownId,
        customerId,
        orderType: 'ADMIN_ASSISTED',
        deliveryFeePaise,
        isTaxEnabled: false,
        notes: notes.trim() || 'Admin-Assisted Order',
        items: lines.map((l) => ({
          productId: l.productId,
          itemRateId: l.itemRateId,
          qty: l.qty,
          unitType: l.unitType,
          isLoose: l.isLoose,
          conversionFactor: l.conversionFactor,
          unitPricePaise: l.unitPricePaise,
        })),
        payments: [],
      });
      setToast(
        `Created Admin-Assisted Invoice ${res.invoice.invoice_number} (${formatRupees(
          res.invoice.total_amount_paise
        )} added to customer due)`
      );
      setLines([]);
      setNotes('');
      onDataChanged?.();
    } catch (err: any) {
      setError(err.message || 'Failed to create order');
    } finally {
      setSubmitting(false);
    }
  }

  if (loading) return <div className="card" style={{ padding: 24 }}>Loading Admin-Assisted Ordering...</div>;

  return (
    <div className="card" style={{ padding: 20 }}>
      <h2 style={{ margin: '0 0 4px' }}>Create Order for Customer (Admin-Assisted)</h2>
      <p style={{ margin: '0 0 16px', fontSize: 12, opacity: 0.7 }}>
        Places a locked ADMIN_ASSISTED invoice, deducts godown stock, and updates the customer due ledger.
      </p>

      {toast && <div className="pill pill-accepted" style={{ display: 'block', padding: '8px 12px', marginBottom: 12 }}>{toast}</div>}
      {error && <div className="pill pill-rejected" style={{ display: 'block', padding: '8px 12px', marginBottom: 12 }}>{error}</div>}

      <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12, marginBottom: 14 }}>
        <div>
          <label style={{ display: 'block', fontSize: 11, fontWeight: 600, marginBottom: 4 }}>Search Customer</label>
          <input className="input" style={{ width: '100%', marginBottom: 6 }} placeholder="Name or phone..." value={customerSearch} onChange={(e) => setCustomerSearch(e.target.value)} />
          <select className="input" style={{ width: '100%' }} value={customerId} onChange={(e) => setCustomerId(e.target.value)}>
            {filteredCustomers.map((c: any) => (
              <option key={c.id} value={c.id}>
                {c.shopName} ({c.phone})
              </option>
            ))}
          </select>
          {selectedCustomer && (
            <div style={{ marginTop: 6, display: 'flex', gap: 8 }}>
              <span className="pill pill-accepted">{selectedCustomer.customerType}</span>
              <span className="pill pill-pending">Due: {formatRupees(selectedCustomer.currentDuePaise)}</span>
            </div>
          )}
        </div>

        <div>
          <label style={{ display: 'block', fontSize: 11, fontWeight: 600, marginBottom: 4 }}>Fulfilling Godown</label>
          <select className="input" style={{ width: '100%', marginBottom: 10 }} value={godownId} onChange={(e) => setGodownId(e.target.value)}>
            {(context?.godowns || []).map((g: any) => (
              <option key={g.id} value={g.id}>{g.name} ({g.code})</option>
            ))}
          </select>
          <label style={{ display: 'block', fontSize: 11, fontWeight: 600, marginBottom: 4 }}>Unit/Weight Delivery Fee (₹)</label>
          <input className="input" style={{ width: '100%' }} value={deliveryFeeInput} onChange={(e) => setDeliveryFeeInput(e.target.value)} />
        </div>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: '1.5fr 1fr 0.7fr auto', gap: 8, alignItems: 'end', marginBottom: 14 }}>
        <div>
          <label style={{ display: 'block', fontSize: 11, fontWeight: 600, marginBottom: 4 }}>Product</label>
          <input className="input" style={{ width: '100%', marginBottom: 4 }} placeholder="Filter SKU/name..." value={productSearch} onChange={(e) => setProductSearch(e.target.value)} />
          <select className="input" style={{ width: '100%' }} value={selectedProductId} onChange={(e) => { setSelectedProductId(e.target.value); setSelectedRateIdx(0); }}>
            {filteredProducts.map((p: any) => (
              <option key={p.id} value={p.id}>{p.sku} — {p.name} (Stock: {p.stockByGodown?.[godownId] ?? 0})</option>
            ))}
          </select>
        </div>
        <div>
          <label style={{ display: 'block', fontSize: 11, fontWeight: 600, marginBottom: 4 }}>Unit Rate</label>
          <select className="input" style={{ width: '100%' }} value={selectedRateIdx} onChange={(e) => setSelectedRateIdx(Number(e.target.value))}>
            {(selectedProduct?.rates || []).map((r: any, idx: number) => (
              <option key={r.id || r.unitType} value={idx}>{r.unitType} ({formatRupees(r.sellingPricePaise)})</option>
            ))}
          </select>
        </div>
        <div>
          <label style={{ display: 'block', fontSize: 11, fontWeight: 600, marginBottom: 4 }}>Qty</label>
          <input className="input" style={{ width: '100%' }} type="number" step={activeRate?.isLoose ? '0.1' : '1'} value={qtyInput} onChange={(e) => setQtyInput(e.target.value)} />
        </div>
        <button type="button" className="btn btn-secondary" onClick={addLine}>+ Add Item</button>
      </div>

      {lines.length > 0 && (
        <div className="table-wrap" style={{ marginBottom: 14 }}>
          <table>
            <thead>
              <tr><th>Product</th><th>Unit</th><th>Qty</th><th>Rate</th><th>Line Total</th><th></th></tr>
            </thead>
            <tbody>
              {lines.map((l) => (
                <tr key={l.key}>
                  <td>{l.productName}</td>
                  <td>{l.unitType}</td>
                  <td>{l.qty}</td>
                  <td>{formatRupees(l.unitPricePaise)}</td>
                  <td style={{ fontWeight: 700 }}>{formatRupees(Math.round(l.qty * l.unitPricePaise))}</td>
                  <td><button className="btn btn-secondary" onClick={() => setLines((p) => p.filter((x) => x.key !== l.key))}>✕</button></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12 }}>
        <div style={{ fontWeight: 700, fontSize: 15 }}>
          Total: {formatRupees(totalPaise)} (Subtotal {formatRupees(subtotalPaise)} + Delivery {formatRupees(deliveryFeePaise)})
        </div>
        <button className="btn btn-primary" disabled={submitting || lines.length === 0} onClick={() => void handleSubmit()}>
          {submitting ? 'Submitting...' : 'Place Admin-Assisted Order'}
        </button>
      </div>
    </div>
  );
}
