import { useEffect, useState } from 'react';
import { CheckCircle2, Eye, Lock, Printer, RefreshCw, RotateCcw, X } from 'lucide-react';
import { formatPaise, staffPosApi, type InvoiceRecord } from '../services/api';
import { printPosInvoice } from '../utils/printBill';
import { ProcessReturnDrawer } from '../components/ProcessReturnDrawer';
import type { UserRole } from '../../../shared/types';

interface InvoicesPageProps {
  token: string;
  userRole: UserRole;
}

export function InvoicesPage({ token, userRole }: InvoicesPageProps) {
  const [invoices, setInvoices] = useState<InvoiceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [selected, setSelected] = useState<InvoiceRecord | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [showReturnDrawer, setShowReturnDrawer] = useState(false);

  async function loadInvoices() {
    setLoading(true);
    setError(null);
    try {
      const res = await staffPosApi.listInvoices(token);
      setInvoices(res.invoices);
    } catch (err: any) {
      setError(err.message || 'Failed to load branch invoices');
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    void loadInvoices();
  }, [token]);

  async function openDetail(inv: InvoiceRecord) {
    setDetailLoading(true);
    try {
      const res = await staffPosApi.getInvoice(token, inv.id);
      setSelected(res.invoice);
    } catch {
      setSelected(inv);
    } finally {
      setDetailLoading(false);
    }
  }

  return (
    <div className="card" style={{ padding: 18 }}>
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 14,
        }}
      >
        <div>
          <div style={{ fontSize: 16, fontWeight: 700 }}>Recent Branch Bills</div>
          <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
            Read-only ledger · Finalized bills are locked and cannot be edited or deleted by staff
          </div>
        </div>
        <button className="btn" onClick={() => void loadInvoices()} disabled={loading}>
          <RefreshCw size={14} />
          Refresh
        </button>
      </div>

      {toast && (
        <div className="pill-accent" style={{ padding: '8px 12px', borderRadius: 8, marginBottom: 12 }}>
          <CheckCircle2 size={14} /> {toast}
        </div>
      )}
      {error && (
        <div className="pill-due" style={{ padding: '8px 12px', borderRadius: 8, marginBottom: 12 }}>
          {error}
        </div>
      )}

      <div className="table-wrap">
        <table>
          <thead>
            <tr>
              <th>Invoice #</th>
              <th>Order Type</th>
              <th>Customer</th>
              <th className="tabular">Total</th>
              <th className="tabular">Paid</th>
              <th className="tabular">Due</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={8} style={{ textAlign: 'center', padding: 24, color: 'var(--ink-muted)' }}>
                  Loading branch bills...
                </td>
              </tr>
            ) : invoices.length === 0 ? (
              <tr>
                <td colSpan={8} style={{ textAlign: 'center', padding: 24, color: 'var(--ink-muted)' }}>
                  No invoices recorded for this branch yet.
                </td>
              </tr>
            ) : (
              invoices.map((inv) => (
                <tr key={inv.id} style={{ cursor: 'pointer' }} onClick={() => void openDetail(inv)}>
                  <td className="tabular" style={{ fontWeight: 700 }}>
                    {inv.invoice_number}
                  </td>
                  <td>
                    <span className="pill pill-accent">{inv.order_type}</span>
                  </td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{inv.customer_name || inv.customer_id}</div>
                    <div style={{ fontSize: 11, color: 'var(--ink-muted)' }} className="tabular">
                      {inv.customer_phone || ''}
                    </div>
                  </td>
                  <td className="tabular" style={{ fontWeight: 700 }}>
                    {formatPaise(inv.total_amount_paise)}
                  </td>
                  <td className="tabular">{formatPaise(inv.paid_amount_paise)}</td>
                  <td
                    className="tabular"
                    style={{
                      fontWeight: 700,
                      color: inv.due_amount_paise > 0 ? 'var(--due)' : 'var(--accent)',
                    }}
                  >
                    {formatPaise(inv.due_amount_paise)}
                  </td>
                  <td>
                    <span className="pill pill-accent" title="Finalized — Locked">
                      <Lock size={11} />
                      {inv.is_locked ? 'Locked' : 'Open'}
                    </span>
                  </td>
                  <td>
                    <button
                      className="btn btn-soft"
                      onClick={(e) => {
                        e.stopPropagation();
                        void openDetail(inv);
                      }}
                    >
                      <Eye size={13} />
                      View
                    </button>
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {selected && (
        <div
          style={{
            position: 'fixed',
            inset: 0,
            background: 'rgba(27, 43, 33, 0.42)',
            display: 'flex',
            justifyContent: 'flex-end',
            zIndex: 1000,
          }}
          onClick={() => setSelected(null)}
        >
          <div
            className="card"
            style={{
              width: '100%',
              maxWidth: 480,
              height: '100%',
              borderRadius: 0,
              padding: 20,
              overflowY: 'auto',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <div>
                <div style={{ fontWeight: 700, fontSize: 16 }} className="tabular">
                  {selected.invoice_number}
                </div>
                <span className="pill pill-accent" style={{ marginTop: 4 }}>
                  <Lock size={11} />
                  Finalized — Read Only
                </span>
              </div>
              <button className="btn" onClick={() => setSelected(null)}>
                <X size={15} />
              </button>
            </div>

            {detailLoading ? (
              <div style={{ padding: 20, color: 'var(--ink-muted)' }}>Loading bill details...</div>
            ) : (
              <>
                <div
                  style={{
                    background: 'var(--bg-inset)',
                    padding: 12,
                    borderRadius: 10,
                    marginBottom: 14,
                  }}
                >
                  <div style={{ fontWeight: 700 }}>{selected.customer_name}</div>
                  <div style={{ fontSize: 11, color: 'var(--ink-muted)' }} className="tabular">
                    {selected.customer_phone} · {selected.order_type} · {selected.godown_name}
                  </div>
                </div>

                <div style={{ fontWeight: 700, fontSize: 12, marginBottom: 8 }}>Line Items</div>
                <div style={{ border: '1px solid var(--border)', borderRadius: 10, marginBottom: 14 }}>
                  {(selected.items ?? []).map((it: any) => (
                    <div
                      key={it.id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        padding: '8px 12px',
                        borderBottom: '1px solid var(--border)',
                      }}
                    >
                      <div>
                        <div style={{ fontWeight: 600 }}>{it.product_name}</div>
                        <div style={{ fontSize: 11, color: 'var(--ink-muted)' }} className="tabular">
                          {it.qty} × {it.unit_type} ({it.qty_in_base_unit} base) @ {formatPaise(it.unit_price_paise)}
                        </div>
                      </div>
                      <div className="tabular" style={{ fontWeight: 700 }}>
                        {formatPaise(it.line_total_paise)}
                      </div>
                    </div>
                  ))}
                </div>

                <div
                  style={{
                    background: 'var(--bg-inset)',
                    padding: 12,
                    borderRadius: 10,
                    marginBottom: 16,
                    display: 'grid',
                    gap: 6,
                  }}
                  className="tabular"
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Previous Due</span>
                    <span>{formatPaise(selected.previous_due_paise)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                    <span>Bill Total</span>
                    <span>{formatPaise(selected.total_amount_paise)}</span>
                  </div>
                  <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                    <span>Paid Now</span>
                    <span>{formatPaise(selected.paid_amount_paise)}</span>
                  </div>
                  <div
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      fontWeight: 700,
                      color: selected.due_amount_paise > 0 ? 'var(--due)' : 'var(--accent)',
                    }}
                  >
                    <span>Remaining Due (This Bill)</span>
                    <span>{formatPaise(selected.due_amount_paise)}</span>
                  </div>
                </div>

                <div style={{ fontWeight: 700, fontSize: 12, marginBottom: 8 }}>Returns History</div>
                {(selected.returns ?? []).length === 0 ? (
                  <div style={{ fontSize: 11, color: 'var(--ink-muted)', marginBottom: 16 }}>
                    No returns processed on this bill.
                  </div>
                ) : (
                  <div style={{ border: '1px solid var(--border)', borderRadius: 10, marginBottom: 16 }}>
                    {(selected.returns ?? []).map((r: any) => (
                      <div
                        key={r.id}
                        style={{
                          padding: '8px 12px',
                          borderBottom: '1px solid var(--border)',
                          fontSize: 11,
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }} className="tabular">
                          <span>Returned Qty: {r.return_qty}</span>
                          <span>Due Deducted: {formatPaise(r.due_deducted_paise)} · Refund: {formatPaise(r.refund_paise)}</span>
                        </div>
                        <div style={{ color: 'var(--ink-muted)' }}>
                          {r.reason} {r.refund_mode ? `· Mode: ${r.refund_mode}` : ''} · {r.created_at}
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                <div style={{ display: 'grid', gap: 8 }}>
                  <button
                    className="btn btn-primary"
                    style={{ width: '100%' }}
                    onClick={() => printPosInvoice(selected)}
                  >
                    <Printer size={14} />
                    Print Bill / Receipt
                  </button>

                  {userRole === 'LOCATION_ADMIN' || userRole === 'SUPER_ADMIN' ? (
                    <button
                      className="btn btn-soft"
                      style={{ width: '100%' }}
                      onClick={() => setShowReturnDrawer(true)}
                    >
                      <RotateCcw size={14} />
                      Process Item Return
                    </button>
                  ) : (
                    <div
                      className="pill-partial"
                      style={{ padding: '8px 12px', borderRadius: 8, fontSize: 11, textAlign: 'center' }}
                    >
                      Item returns require Branch Manager (LOCATION_ADMIN) approval
                    </div>
                  )}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {selected && showReturnDrawer && (
        <ProcessReturnDrawer
          token={token}
          invoice={selected}
          onClose={() => setShowReturnDrawer(false)}
          onSuccess={(updated, msg) => {
            setShowReturnDrawer(false);
            setSelected(updated);
            setToast(msg);
            void loadInvoices();
          }}
        />
      )}
    </div>
  );
}
