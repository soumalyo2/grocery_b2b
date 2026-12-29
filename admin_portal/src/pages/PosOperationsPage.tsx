import { useEffect, useMemo, useState } from 'react';
import { Banknote, CheckCircle2, Eye, FileText, Lock, Minus, Plus, Printer, RefreshCw, RotateCcw, Search } from 'lucide-react';
import { adminApi, formatRupees, rupeesInputToPaise } from '../services/api';
import { printDueReceipt, type PrintableDueReceipt } from '../../../shared/utils/posPrint';
import { DetailModal } from '../components/DetailModal';
import { printAdminA4Invoice, printAdminThermal80mm } from '../utils/printInvoice';

export function DueCollectionsPage({
  token,
  refreshSignal,
  onDataChanged,
  initialCustomerId,
}: {
  token: string;
  refreshSignal?: number;
  onDataChanged?: () => void;
  initialCustomerId?: string;
}) {
  const [customers, setCustomers] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | 'DAILY' | 'MONTHLY'>('ALL');
  const [error, setError] = useState<string | null>(null);

  const [drawerCustomer, setDrawerCustomer] = useState<any | null>(null);

  useEffect(() => {
    if (!initialCustomerId || customers.length === 0) return;
    const hit = customers.find((c) => c.id === initialCustomerId);
    if (hit) setDrawerCustomer(hit);
  }, [initialCustomerId, customers]);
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
        <DetailModal
          open={Boolean(drawerCustomer)}
          onClose={() => setDrawerCustomer(null)}
          title={drawerCustomer.shopName || drawerCustomer.name}
          subtitle={`${drawerCustomer.customerType || 'DAILY'} Customer · ${drawerCustomer.openDueInvoicesCount || 0} open bill(s)`}
          metaLine={`Phone: ${drawerCustomer.phone}`}
          badgeText={drawerCustomer.currentDuePaise > 0 ? 'Due Outstanding' : 'Settled'}
          badgeClassName={drawerCustomer.currentDuePaise > 0 ? 'pill badge-due' : 'pill badge-active'}
          icon={<Banknote size={20} />}
          kpis={[
            {
              label: 'TOTAL DUE',
              value: formatRupees(drawerCustomer.currentDuePaise),
              valueColor: drawerCustomer.currentDuePaise > 0 ? 'var(--pos-due)' : 'var(--pos-sage)',
            },
            {
              label: 'OPEN BILLS',
              value: String(drawerCustomer.openDueInvoicesCount ?? drawerCustomer.openInvoices?.length ?? 0),
            },
            {
              label: 'PHONE',
              value: drawerCustomer.phone || '—',
            },
            {
              label: 'STATUS',
              value: drawerCustomer.currentDuePaise > 0 ? 'Pending Due' : 'Clear',
              valueColor: drawerCustomer.currentDuePaise > 0 ? 'var(--pos-due)' : 'var(--pos-sage)',
            },
          ]}
          footerActions={
            receipt ? (
              <button type="button" className="btn btn-primary" onClick={() => printDueReceipt(receipt)}>
                <Printer size={14} /> Print Receipt
              </button>
            ) : activeInvoice ? (
              <button
                type="button"
                className="btn btn-primary"
                disabled={submitting}
                onClick={() => void handleCollect()}
              >
                <Banknote size={14} /> {submitting ? 'Recording...' : 'Record Payment'}
              </button>
            ) : null
          }
        >
          <div className="card" style={{ padding: '14px 16px', display: 'grid', gap: 8 }}>
            <div style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--pos-navy)' }}>
              Billing Cycle &amp; Credit Limit
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 8, alignItems: 'end' }}>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 600, marginBottom: 3 }}>Type</label>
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
                <label style={{ display: 'block', fontSize: 11, fontWeight: 600, marginBottom: 3 }}>Credit Limit (₹)</label>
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
                className="btn btn-outline"
                disabled={billingSaving}
                onClick={() => void handleSaveCustomerBilling()}
              >
                {billingSaving ? 'Saving...' : 'Save'}
              </button>
            </div>
          </div>

          {receipt ? (
            <div className="card" style={{ padding: '16px 18px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 800, marginBottom: 12 }}>
                <CheckCircle2 size={18} color="var(--pos-sage)" />
                Installment Recorded ({receipt.receiptRef})
              </div>
              <div style={{ display: 'grid', gap: 8, fontSize: 13 }} className="tabular">
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Invoice</span>
                  <strong>{receipt.invoiceNumber}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Previous Due</span>
                  <span>{formatRupees(receipt.previousDuePaise)}</span>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--pos-sage)' }}>
                  <span>Paid Now ({receipt.paymentMode})</span>
                  <strong>{formatRupees(receipt.amountPaidPaise)}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--pos-due)' }}>
                  <span>Remaining Due</span>
                  <strong>{formatRupees(receipt.remainingDuePaise)}</strong>
                </div>
              </div>
            </div>
          ) : (
            <div className="card" style={{ padding: '16px 18px', display: 'grid', gap: 12 }}>
              <div style={{ fontSize: 12.5, fontWeight: 800, color: 'var(--pos-navy)' }}>
                Collect Installment Payment
              </div>
              <div>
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
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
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
                          className="btn btn-outline"
                          style={{ padding: '2px 7px', fontSize: 10 }}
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

                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                    <div>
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
                    <div>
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
                  </div>
                </>
              )}
            </div>
          )}
        </DetailModal>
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
        <DetailModal
          open={Boolean(selected)}
          onClose={() => {
            setSelected(null);
            setShowReturn(false);
          }}
          title={selected.invoice_number}
          subtitle={`${selected.customer_name || 'Walk-in'}${selected.customer_phone ? ` (${selected.customer_phone})` : ''}`}
          metaLine={selected.created_at ? `Created: ${new Date(selected.created_at).toLocaleString('en-IN')}` : undefined}
          badgeText="Finalized — Locked"
          badgeClassName="pill badge-active"
          icon={<FileText size={20} />}
          maxWidth={780}
          kpis={[
            { label: 'TYPE', value: selected.order_type || 'WALK_IN' },
            { label: 'TOTAL AMOUNT', value: formatRupees(selected.total_amount_paise) },
            {
              label: 'PAID AMOUNT',
              value: formatRupees(selected.paid_amount_paise),
              valueColor: 'var(--pos-sage)',
            },
            {
              label: 'PENDING DUE',
              value: formatRupees(selected.due_amount_paise),
              valueColor: (selected.due_amount_paise ?? 0) > 0 ? 'var(--pos-due)' : 'var(--pos-sage)',
            },
          ]}
          footerActions={
            !showReturn ? (
              <>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => printAdminThermal80mm(selected)}
                >
                  <Printer size={14} /> Thermal 80mm
                </button>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => printAdminA4Invoice(selected)}
                >
                  <FileText size={14} /> A4 Invoice
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    const first = returnableItems.find((i: any) => i.remaining > 0) ?? returnableItems[0];
                    setSelectedItemId(first?.id ?? '');
                    setQtyText(String(Math.min(1, first?.remaining ?? 1)));
                    setShowReturn(true);
                  }}
                >
                  <RotateCcw size={14} /> Process Item Return
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setShowReturn(false)}
                >
                  Cancel Return
                </button>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={submittingReturn}
                  onClick={() => void handleProcessReturn()}
                >
                  {submittingReturn ? 'Processing...' : 'Confirm Return'}
                </button>
              </>
            )
          }
        >
          <div className="card" style={{ padding: '16px 18px' }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--pos-navy)', marginBottom: 10 }}>
              Items
            </div>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Orig Qty</th>
                    <th>Returned</th>
                    <th>Remaining</th>
                    <th>Line Total</th>
                  </tr>
                </thead>
                <tbody>
                  {returnableItems.map((it: any) => (
                    <tr key={it.id}>
                      <td style={{ fontWeight: 700 }}>{it.product_name}</td>
                      <td className="num-col">{it.qty}</td>
                      <td className="num-col">{it.alreadyReturned}</td>
                      <td className="num-col">{it.remaining}</td>
                      <td className="num-col">{formatRupees(it.line_total_paise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div
              style={{
                marginTop: 12,
                paddingTop: 10,
                borderTop: '1px solid var(--pos-border)',
                display: 'grid',
                gap: 4,
                fontSize: 12.5,
                maxWidth: 320,
                marginLeft: 'auto',
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--pos-muted)' }}>Subtotal</span>
                <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{formatRupees(selected.subtotal_paise)}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span style={{ color: 'var(--pos-muted)' }}>
                  Delivery Charge{selected.delivery_note ? ` (${selected.delivery_note})` : ''}
                </span>
                <strong style={{ fontVariantNumeric: 'tabular-nums' }}>
                  {Number(selected.delivery_fee_paise ?? 0) > 0
                    ? formatRupees(selected.delivery_fee_paise)
                    : 'Free (₹0.00)'}
                </strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 800, color: 'var(--pos-navy)' }}>
                <span>Grand Total</span>
                <span style={{ fontVariantNumeric: 'tabular-nums' }}>{formatRupees(selected.total_amount_paise)}</span>
              </div>
            </div>
          </div>

          <div className="card" style={{ padding: '16px 18px' }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--pos-navy)', marginBottom: 10 }}>
              Returns History
            </div>
            {(selected.returns ?? []).length === 0 ? (
              <div style={{ fontSize: 12.5, color: 'var(--pos-muted)' }}>No returns recorded.</div>
            ) : (
              <div style={{ display: 'grid', gap: 8 }}>
                {(selected.returns ?? []).map((r: any) => (
                  <div
                    key={r.id}
                    style={{
                      padding: '10px 12px',
                      borderRadius: 10,
                      background: 'var(--pos-bg)',
                      border: '1px solid var(--pos-border)',
                      fontSize: 12,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                      <span>Qty: {r.return_qty}</span>
                      <span>
                        Due Deducted: {formatRupees(r.due_deducted_paise)} · Refund: {formatRupees(r.refund_paise)}
                      </span>
                    </div>
                    <div style={{ color: 'var(--pos-muted)', marginTop: 2 }}>
                      {r.reason} {r.refund_mode ? `· ${r.refund_mode}` : ''} · {r.created_at}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {showReturn && (
            <div className="card" style={{ padding: '16px 18px', display: 'grid', gap: 10 }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--pos-navy)' }}>
                Process Return (Due-First Policy)
              </div>
              <div>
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
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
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
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 600, marginBottom: 4 }}>Reason</label>
                <input
                  className="input"
                  style={{ width: '100%' }}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                />
              </div>
              <div
                className="tabular"
                style={{
                  fontSize: 12.5,
                  display: 'grid',
                  gap: 5,
                  background: 'var(--pos-bg)',
                  padding: 10,
                  borderRadius: 10,
                  border: '1px solid var(--pos-border)',
                }}
              >
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>Return Value</span>
                  <strong>{formatRupees(returnValuePaise)}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--pos-sage)' }}>
                  <span>Deducted from Due</span>
                  <strong>{formatRupees(dueDeductedPaise)}</strong>
                </div>
                <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--pos-due)' }}>
                  <span>Refund Payable</span>
                  <strong>{formatRupees(refundPayablePaise)}</strong>
                </div>
              </div>
            </div>
          )}
        </DetailModal>
      )}
    </div>
  );
}


export { AdminAssistedOrderPage } from './AdminAssistedOrderPage';
