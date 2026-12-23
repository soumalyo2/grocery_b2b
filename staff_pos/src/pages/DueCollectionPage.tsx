import { useEffect, useMemo, useState } from 'react';
import { Banknote, CheckCircle2, Printer, RefreshCw, Search, X } from 'lucide-react';
import {
  formatPaise,
  paiseToInputString,
  rupeesInputToPaise,
  staffPosApi,
  type CustomerDueSummaryItem,
} from '../services/api';
import type { CustomerType, PaymentMode } from '../../../shared/types';
import { printDueReceipt, type PrintableDueReceipt } from '../utils/printBill';

interface DueCollectionPageProps {
  token: string;
}

export function DueCollectionPage({ token }: DueCollectionPageProps) {
  const [customers, setCustomers] = useState<CustomerDueSummaryItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<'ALL' | CustomerType>('ALL');
  const [error, setError] = useState<string | null>(null);

  // Slide-over drawer state
  const [drawerCustomer, setDrawerCustomer] = useState<CustomerDueSummaryItem | null>(null);
  const [selectedInvoiceId, setSelectedInvoiceId] = useState('');
  const [mode, setMode] = useState<PaymentMode>('CASH');
  const [amountText, setAmountText] = useState('');
  const [refNo, setRefNo] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [receipt, setReceipt] = useState<PrintableDueReceipt | null>(null);

  async function loadSummary() {
    setLoading(true);
    setError(null);
    try {
      const res = await staffPosApi.getDueSummary(token);
      setCustomers(res.customers);
    } catch (err: any) {
      setError(err.message || 'Failed to load due ledger');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadSummary();
  }, [token]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return customers.filter((c) => {
      if (typeFilter !== 'ALL' && c.customerType !== typeFilter) return false;
      if (
        q &&
        !c.shopName.toLowerCase().includes(q) &&
        !c.name.toLowerCase().includes(q) &&
        !c.phone.includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [customers, search, typeFilter]);

  function openCollectDrawer(cust: CustomerDueSummaryItem) {
    setDrawerCustomer(cust);
    setReceipt(null);
    setError(null);
    const firstInv = cust.openInvoices[0];
    setSelectedInvoiceId(firstInv?.id ?? '');
    setAmountText(firstInv ? paiseToInputString(firstInv.dueAmountPaise) : '');
    setMode('CASH');
    setRefNo('');
    setNotes('');
  }

  const activeInvoice = useMemo(
    () => drawerCustomer?.openInvoices.find((i) => i.id === selectedInvoiceId) ?? null,
    [drawerCustomer, selectedInvoiceId]
  );

  async function handleCollect() {
    if (!drawerCustomer || !activeInvoice) return;
    const amountPaise = rupeesInputToPaise(amountText);
    if (!(amountPaise > 0) || amountPaise > activeInvoice.dueAmountPaise) {
      setError(`Amount must be between ₹0.01 and ${formatPaise(activeInvoice.dueAmountPaise)}`);
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const previousDuePaise = activeInvoice.dueAmountPaise;
      const res = await staffPosApi.collectInstallment(token, {
        invoiceId: activeInvoice.id,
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
    } catch (err: any) {
      setError(err.message || 'Installment collection failed');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="card" style={{ padding: 18 }}>
      <div
        style={{
          display: 'flex',
          flexWrap: 'wrap',
          justifyContent: 'space-between',
          alignItems: 'center',
          gap: 10,
          marginBottom: 14,
        }}
      >
        <div>
          <div style={{ fontSize: 16, fontWeight: 700 }}>Customer Due Ledger & Installment Collection</div>
          <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
            Track running customer dues and collect partial or full installments with printable receipts
          </div>
        </div>
        <button className="btn" onClick={() => void loadSummary()} disabled={loading}>
          <RefreshCw size={14} />
          Refresh
        </button>
      </div>

      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 10, marginBottom: 14, alignItems: 'center' }}>
        <div style={{ position: 'relative', flex: '1 1 260px' }}>
          <Search size={14} style={{ position: 'absolute', left: 11, top: 11, color: 'var(--ink-muted)' }} />
          <input
            className="input"
            style={{ paddingLeft: 32 }}
            placeholder="Search customer name or phone..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          {(['ALL', 'DAILY', 'MONTHLY'] as const).map((t) => (
            <button
              key={t}
              className={`btn ${typeFilter === t ? 'btn-primary' : ''}`}
              onClick={() => setTypeFilter(t)}
            >
              {t}
            </button>
          ))}
        </div>
      </div>

      {error && (
        <div className="pill-due" style={{ padding: '10px 12px', borderRadius: 8, marginBottom: 12 }}>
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
              <th className="tabular">Open Bills</th>
              <th className="tabular">Credit Limit</th>
              <th className="tabular">Total Running Due</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={7} style={{ textAlign: 'center', padding: 24, color: 'var(--ink-muted)' }}>
                  Loading customer due ledger...
                </td>
              </tr>
            ) : filtered.length === 0 ? (
              <tr>
                <td colSpan={7} style={{ textAlign: 'center', padding: 24, color: 'var(--ink-muted)' }}>
                  No customers with pending dues match your filter.
                </td>
              </tr>
            ) : (
              filtered.map((c) => (
                <tr key={c.customerId}>
                  <td style={{ fontWeight: 700 }}>{c.shopName}</td>
                  <td className="tabular">{c.phone}</td>
                  <td>
                    <span className={`pill ${c.customerType === 'MONTHLY' ? 'pill-accent' : 'pill-partial'}`}>
                      {c.customerType}
                    </span>
                  </td>
                  <td className="tabular">{c.openDueInvoicesCount}</td>
                  <td className="tabular">
                    {c.creditLimitPaise > 0 ? formatPaise(c.creditLimitPaise) : '—'}
                  </td>
                  <td className="tabular" style={{ fontWeight: 700, color: 'var(--due)' }}>
                    {formatPaise(c.currentDuePaise)}
                  </td>
                  <td>
                    <button
                      className="btn btn-primary"
                      disabled={c.openInvoices.length === 0}
                      onClick={() => openCollectDrawer(c)}
                    >
                      <Banknote size={13} />
                      Collect Payment
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* COLLECT INSTALLMENT DRAWER */}
      {drawerCustomer && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(27, 43, 33, 0.45)',
            display: 'flex',
            justifyContent: 'flex-end',
            zIndex: 1000,
          }}
          onClick={() => setDrawerCustomer(null)}
        >
          <div
            className="card"
            style={{ width: '100%', maxWidth: 480, height: '100%', borderRadius: 0, padding: 20, overflowY: 'auto' }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 16 }}>{drawerCustomer.shopName}</div>
                <div style={{ fontSize: 11, color: 'var(--ink-muted)' }} className="tabular">
                  {drawerCustomer.phone} · Running Due: {formatPaise(drawerCustomer.currentDuePaise)}
                </div>
              </div>
              <button className="btn" onClick={() => setDrawerCustomer(null)}>
                <X size={15} />
              </button>
            </div>

            {receipt ? (
              <div style={{ background: 'var(--bg-inset)', padding: 16, borderRadius: 12 }}>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 10, fontWeight: 700 }}>
                  <CheckCircle2 size={18} color="#5B7F67" />
                  Installment Recorded ({receipt.receiptRef})
                </div>
                <div style={{ display: 'grid', gap: 6, marginBottom: 14 }} className="tabular">
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Invoice</span>
                    <strong>{receipt.invoiceNumber}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Previous Due</span>
                    <span>{formatPaise(receipt.previousDuePaise)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--accent)' }}>
                    <span>Paid Now ({receipt.paymentMode})</span>
                    <strong>{formatPaise(receipt.amountPaidPaise)}</strong>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--due)' }}>
                    <span>Remaining Due</span>
                    <strong>{formatPaise(receipt.remainingDuePaise)}</strong>
                  </div>
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button className="btn btn-primary" style={{ flex: 1 }} onClick={() => printDueReceipt(receipt)}>
                    <Printer size={14} />
                    Print Receipt
                  </button>
                  <button className="btn" onClick={() => setDrawerCustomer(null)}>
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
                    className="select tabular"
                    value={selectedInvoiceId}
                    onChange={(e) => {
                      const nextId = e.target.value;
                      setSelectedInvoiceId(nextId);
                      const found = drawerCustomer.openInvoices.find((i) => i.id === nextId);
                      if (found) setAmountText(paiseToInputString(found.dueAmountPaise));
                    }}
                  >
                    {drawerCustomer.openInvoices.map((inv) => (
                      <option key={inv.id} value={inv.id}>
                        {inv.invoiceNumber} — Due {formatPaise(inv.dueAmountPaise)}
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
                          className="select"
                          value={mode}
                          onChange={(e) => setMode(e.target.value as PaymentMode)}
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
                            className="btn btn-soft"
                            style={{ padding: '2px 6px', fontSize: 10 }}
                            onClick={() => setAmountText(paiseToInputString(activeInvoice.dueAmountPaise))}
                          >
                            Pay Full Due
                          </button>
                        </div>
                        <input
                          className="input tabular"
                          value={amountText}
                          onChange={(e) => setAmountText(e.target.value)}
                        />
                      </div>
                    </div>

                    <div style={{ marginBottom: 12 }}>
                      <label style={{ display: 'block', fontSize: 11, fontWeight: 600, marginBottom: 4 }}>
                        Reference No. (UPI / Bank)
                      </label>
                      <input
                        className="input"
                        placeholder="Optional transaction reference"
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
                        placeholder="Optional collection note"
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
                      <Banknote size={14} />
                      {submitting ? 'Recording...' : 'Record Installment'}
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
