import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Banknote, Lock, MoreHorizontal, Printer, RotateCcw, Search, Undo2 } from 'lucide-react';
import { staffPosApi } from '../services/api';
import { ModalCard } from '../components/ModalCard';
import { fmtDateTwoLine, fmtInrPaise, formatUnitQty, ORDER_TYPE_LABELS } from '../utils/formatters';
import { printPosInvoice } from '../utils/printBill';

export function InvoicesPage({
  token,
  godownName,
  refreshSignal,
  onCollectDueForCustomer,
}: {
  token: string;
  godownName: string;
  refreshSignal?: number;
  onCollectDueForCustomer?: (customerId: string) => void;
}) {
  const [invoices, setInvoices] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [orderTypeFilter, setOrderTypeFilter] = useState('');
  const [payFilter, setPayFilter] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  const [selected, setSelected] = useState<any | null>(null);
  const [rowMenu, setRowMenu] = useState<{ item: any; top: number; left: number } | null>(null);
  const [returnModal, setReturnModal] = useState<any | null>(null);
  const [returnItemId, setReturnItemId] = useState('');
  const [returnQty, setReturnQty] = useState('1');
  const [returnReason, setReturnReason] = useState('');
  const [submittingReturn, setSubmittingReturn] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await staffPosApi.listInvoices(token);
      setInvoices(res.invoices || []);
    } catch {
      // ignore
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      const t = e.target as HTMLElement;
      if (!t.closest('[data-inv-menu="true"]') && !t.closest('[data-inv-menu-btn="true"]')) {
        setRowMenu(null);
      }
    };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setRowMenu(null); };
    const onScroll = () => setRowMenu(null);
    window.addEventListener('mousedown', onClick);
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('mousedown', onClick);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(t);
  }, [toast]);

  const openDetail = async (id: string) => {
    const res = await staffPosApi.getInvoice(token, id);
    setSelected(res.invoice);
  };

  const today = new Date().toISOString().slice(0, 10);
  const kpis = useMemo(() => {
    const todayRows = invoices.filter((i) => String(i.created_at || i.createdAt || '').slice(0, 10) === today);
    return {
      billsToday: todayRows.length,
      salesToday: todayRows.reduce((s, i) => s + (i.total_amount_paise ?? i.totalAmountPaise ?? 0), 0),
      collectedToday: todayRows.reduce((s, i) => s + (i.paid_amount_paise ?? i.paidAmountPaise ?? 0), 0),
      dueAddedToday: todayRows.reduce((s, i) => s + (i.due_amount_paise ?? i.dueAmountPaise ?? 0), 0),
    };
  }, [invoices, today]);

  const filtered = useMemo(() => {
    return invoices.filter((i) => {
      const oType = i.order_type || i.orderType || 'WALK_IN';
      const due = i.due_amount_paise ?? i.dueAmountPaise ?? 0;
      const paid = i.paid_amount_paise ?? i.paidAmountPaise ?? 0;
      const total = i.total_amount_paise ?? i.totalAmountPaise ?? 0;
      const paySt = due <= 0 ? 'PAID' : paid > 0 ? 'PARTIAL' : 'UNPAID';
      if (orderTypeFilter && oType !== orderTypeFilter) return false;
      if (payFilter && paySt !== payFilter) return false;
      const dt = String(i.created_at || i.createdAt || '').slice(0, 10);
      if (dateFrom && dt < dateFrom) return false;
      if (dateTo && dt > dateTo) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const invNo = String(i.invoice_number || i.invoiceNumber || '').toLowerCase();
        const cname = String(i.customer_name || i.customerName || '').toLowerCase();
        const cphone = String(i.customer_phone || i.customerPhone || '').toLowerCase();
        return invNo.includes(q) || cname.includes(q) || cphone.includes(q) || String(total).includes(q);
      }
      return true;
    });
  }, [invoices, orderTypeFilter, payFilter, dateFrom, dateTo, search]);

  useEffect(() => {
    setPage(1);
  }, [search, orderTypeFilter, payFilter, dateFrom, dateTo, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  const openRowMenu = (e: React.MouseEvent<HTMLButtonElement>, item: any) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const menuH = 150;
    const openUp = window.innerHeight - rect.bottom < menuH + 16;
    setRowMenu({
      item,
      top: openUp ? Math.max(12, rect.top - menuH - 6) : rect.bottom + 6,
      left: Math.max(12, rect.right - 190),
    });
  };

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      {toast && (
        <div style={{ position: 'fixed', bottom: 20, right: 20, zIndex: 1200, background: '#1A2E40', color: '#FFFFFF', padding: '10px 16px', borderRadius: 10, fontSize: 13, fontWeight: 600 }}>
          {toast}
        </div>
      )}

      <div>
        <h2 style={{ margin: 0, fontSize: 20, fontWeight: 800 }}>Bills &amp; Returns</h2>
        <div style={{ fontSize: 12.5, color: 'var(--pos-muted)', marginTop: 2 }}>
          Finalized invoices for {godownName}. Finalized bills are locked — returns require Hub Admin approval.
        </div>
      </div>

      {/* 4 KPI Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 12 }}>
        <div className="card" style={{ padding: '14px 16px' }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--pos-muted)' }}>BILLS TODAY</div>
          <div className="tabular" style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>{kpis.billsToday}</div>
        </div>
        <div className="card" style={{ padding: '14px 16px' }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--pos-muted)' }}>SALES TODAY</div>
          <div className="tabular" style={{ fontSize: 22, fontWeight: 800, marginTop: 4 }}>{fmtInrPaise(kpis.salesToday)}</div>
        </div>
        <div className="card" style={{ padding: '14px 16px', borderLeft: '4px solid #5D7260' }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--pos-muted)' }}>COLLECTED TODAY</div>
          <div className="tabular" style={{ fontSize: 22, fontWeight: 800, marginTop: 4, color: '#2D6A3E' }}>{fmtInrPaise(kpis.collectedToday)}</div>
        </div>
        <div className="card" style={{ padding: '14px 16px', borderLeft: '4px solid #B44332' }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--pos-muted)' }}>CREDIT / DUE ADDED</div>
          <div className="tabular" style={{ fontSize: 22, fontWeight: 800, marginTop: 4, color: '#B44332' }}>{fmtInrPaise(kpis.dueAddedToday)}</div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="card" style={{ padding: '10px 14px', display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ position: 'relative', flex: '1 1 220px' }}>
          <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--pos-muted)' }} />
          <input className="input" style={{ width: '100%', paddingLeft: 32 }} placeholder="Search invoice no., customer, or phone..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <select className="select" value={orderTypeFilter} onChange={(e) => setOrderTypeFilter(e.target.value)}>
          <option value="">All Order Types</option>
          <option value="WALK_IN">Walk-In</option>
          <option value="ADMIN_ASSISTED">Admin Assisted</option>
        </select>
        <select className="select" value={payFilter} onChange={(e) => setPayFilter(e.target.value)}>
          <option value="">All Payment Statuses</option>
          <option value="PAID">Paid</option>
          <option value="PARTIAL">Partial</option>
          <option value="UNPAID">Unpaid</option>
        </select>
        <input className="input" type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
        <input className="input" type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
        {(search || orderTypeFilter || payFilter || dateFrom || dateTo) && (
          <button type="button" onClick={() => { setSearch(''); setOrderTypeFilter(''); setPayFilter(''); setDateFrom(''); setDateTo(''); }} style={{ background: 'none', border: 'none', color: '#4B6B88', fontWeight: 700, cursor: 'pointer', display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <RotateCcw size={13} /> Clear
          </button>
        )}
      </div>

      {/* Table */}
      <div className="table-card">
        <div className="table-scroll">
          <table className="inv-table">
            <thead>
              <tr>
                <th>INVOICE NO.</th>
                <th>DATE &amp; TIME</th>
                <th>ORDER TYPE</th>
                <th>CUSTOMER</th>
                <th style={{ textAlign: 'right' }}>TOTAL</th>
                <th style={{ textAlign: 'right' }}>PAID</th>
                <th style={{ textAlign: 'right' }}>DUE</th>
                <th>PAYMENT STATUS</th>
                <th style={{ textAlign: 'right' }}>ACTION</th>
              </tr>
            </thead>
            <tbody>
              {paged.map((inv) => {
                const dt = fmtDateTwoLine(inv.created_at || inv.createdAt);
                const total = inv.total_amount_paise ?? inv.totalAmountPaise ?? 0;
                const paid = inv.paid_amount_paise ?? inv.paidAmountPaise ?? 0;
                const due = inv.due_amount_paise ?? inv.dueAmountPaise ?? 0;
                const payLabel = due <= 0 ? 'Paid' : paid > 0 ? 'Partial' : 'Unpaid';
                const payBg = due <= 0 ? '#EAF0EB' : paid > 0 ? '#FBF2E4' : '#F9E8E5';
                const payCol = due <= 0 ? '#2D6A3E' : paid > 0 ? '#9A5D08' : '#B44332';
                const oType = inv.order_type || inv.orderType || 'WALK_IN';
                return (
                  <tr key={inv.id}>
                    <td>
                      <span className="mono-id" style={{ fontWeight: 700, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                        <Lock size={12} style={{ color: 'var(--pos-muted)' }} />
                        {inv.invoice_number || inv.invoiceNumber}
                      </span>
                    </td>
                    <td style={{ whiteSpace: 'nowrap', fontSize: 12 }}>
                      <div>{dt.date}</div>
                      <div style={{ fontSize: 11, color: 'var(--pos-muted)' }}>{dt.time}</div>
                    </td>
                    <td><span className="pill">{ORDER_TYPE_LABELS[oType] || oType}</span></td>
                    <td>
                      <div style={{ fontWeight: 700 }}>{inv.customer_name || inv.customerName}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--pos-muted)' }}>{inv.customer_phone || inv.customerPhone}</div>
                    </td>
                    <td className="tabular" style={{ textAlign: 'right', fontWeight: 700 }}>{fmtInrPaise(total)}</td>
                    <td className="tabular" style={{ textAlign: 'right' }}>{fmtInrPaise(paid)}</td>
                    <td className="tabular" style={{ textAlign: 'right', fontWeight: 700, color: due > 0 ? '#B44332' : 'var(--pos-muted)' }}>
                      {fmtInrPaise(due)}
                    </td>
                    <td>
                      <span className="pill" style={{ background: payBg, color: payCol, fontWeight: 700 }}>
                        {payLabel}
                      </span>
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <div style={{ display: 'inline-flex', gap: 6 }}>
                        <button type="button" className="btn btn-outline" style={{ fontSize: 12, padding: '4px 10px' }} onClick={() => void openDetail(inv.id)}>
                          View
                        </button>
                        <button type="button" data-inv-menu-btn="true" onClick={(e) => openRowMenu(e, inv)} style={{ padding: '4px 7px', borderRadius: 7, background: 'var(--pos-surface)', border: '1px solid var(--pos-border)', cursor: 'pointer' }}>
                          <MoreHorizontal size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {paged.length === 0 && (
                <tr>
                  <td colSpan={9} style={{ textAlign: 'center', padding: 32, color: 'var(--pos-muted)' }}>
                    No finalized invoices match your filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="table-card-footer">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span>Showing {paged.length} of {filtered.length} bills</span>
            <select value={pageSize} onChange={(e) => setPageSize(Number(e.target.value))} style={{ padding: '4px 8px', borderRadius: 6, border: '1px solid var(--pos-border)' }}>
              {[10, 15, 25, 50].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="btn btn-outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>« Prev</button>
            <button type="button" className="btn btn-outline" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next »</button>
          </div>
        </div>
      </div>

      {/* Portal Row Menu */}
      {rowMenu &&
        createPortal(
          <div
            data-inv-menu="true"
            style={{
              position: 'fixed',
              top: rowMenu.top,
              left: rowMenu.left,
              width: 190,
              background: 'var(--pos-surface)',
              border: '1px solid var(--pos-border)',
              borderRadius: 10,
              boxShadow: '0 14px 32px rgba(26,46,64,0.2)',
              zIndex: 1150,
              padding: 6,
            }}
          >
            <button type="button" className="btn-menu-item" onClick={async () => { const id = rowMenu.item.id; setRowMenu(null); const res = await staffPosApi.getInvoice(token, id); printPosInvoice(res.invoice); }}>
              <Printer size={14} /> Print Receipt
            </button>
            {(rowMenu.item.due_amount_paise ?? 0) > 0 && onCollectDueForCustomer && (
              <button type="button" className="btn-menu-item" onClick={() => { const cid = rowMenu.item.customer_id; setRowMenu(null); onCollectDueForCustomer(cid); }}>
                <Banknote size={14} /> Collect Due
              </button>
            )}
            <button type="button" className="btn-menu-item" onClick={async () => { const id = rowMenu.item.id; setRowMenu(null); const res = await staffPosApi.getInvoice(token, id); setReturnModal(res.invoice); setReturnItemId(res.invoice.items?.[0]?.id || ''); }}>
              <Undo2 size={14} /> Request Return
            </button>
          </div>,
          document.body
        )}

      {/* Bill Detail ModalCard */}
      {selected && (
        <ModalCard
          open={true}
          onClose={() => setSelected(null)}
          size="lg"
          title={selected.invoice_number || selected.invoiceNumber}
          statusPill={<span className="pill">Finalized · Locked</span>}
          subtitle={`${godownName} · ${fmtDateTwoLine(selected.created_at || selected.createdAt).date}`}
          footerLeft={
            <button type="button" className="btn btn-outline" onClick={() => { setReturnModal(selected); setReturnItemId(selected.items?.[0]?.id || ''); }}>
              <Undo2 size={14} /> Request Return
            </button>
          }
          footerRight={
            <>
              {(selected.due_amount_paise ?? 0) > 0 && onCollectDueForCustomer && (
                <button type="button" className="btn btn-outline" onClick={() => { const cid = selected.customer_id; setSelected(null); onCollectDueForCustomer(cid); }}>
                  <Banknote size={14} /> Collect Due
                </button>
              )}
              <button type="button" className="btn btn-primary" onClick={() => printPosInvoice(selected)}>
                <Printer size={14} /> Print Receipt
              </button>
              <button type="button" className="btn btn-outline" onClick={() => setSelected(null)}>Close</button>
            </>
          }
        >
          <div className="card" style={{ padding: 14, display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(190px, 1fr))', gap: 8, fontSize: 13 }}>
            <div><strong>Customer:</strong> {selected.customer_name}</div>
            <div><strong>Phone:</strong> {selected.customer_phone}</div>
            <div><strong>Order Type:</strong> {ORDER_TYPE_LABELS[selected.order_type] || selected.order_type}</div>
          </div>

          <div className="table-card">
            <div className="table-scroll" style={{ maxHeight: 260 }}>
              <table className="inv-table">
                <thead>
                  <tr>
                    <th>ITEM</th>
                    <th>QTY &amp; UNIT</th>
                    <th style={{ textAlign: 'right' }}>RATE</th>
                    <th style={{ textAlign: 'right' }}>LINE TOTAL</th>
                  </tr>
                </thead>
                <tbody>
                  {(selected.items || []).map((it: any) => (
                    <tr key={it.id}>
                      <td><strong>{it.product_name}</strong></td>
                      <td>{formatUnitQty(it.qty, it.unit_type || 'Unit')}</td>
                      <td className="tabular" style={{ textAlign: 'right' }}>{fmtInrPaise(it.unit_price_paise)}</td>
                      <td className="tabular" style={{ textAlign: 'right', fontWeight: 700 }}>{fmtInrPaise(it.line_total_paise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card" style={{ padding: 14, display: 'grid', gap: 6, fontSize: 13 }}>
            <div><strong>Bill Total:</strong> {fmtInrPaise(selected.total_amount_paise)}</div>
            <div><strong>Paid Now:</strong> {fmtInrPaise(selected.paid_amount_paise)}</div>
            <div><strong>Remaining Due (This Bill):</strong> <strong style={{ color: '#B44332' }}>{fmtInrPaise(selected.due_amount_paise)}</strong></div>
            <div style={{ fontSize: 12, color: 'var(--pos-muted)', marginTop: 4 }}>
              Item returns require <strong>Hub Admin</strong> approval.
            </div>
          </div>
        </ModalCard>
      )}

      {/* Request Return ModalCard */}
      {returnModal && (
        <ModalCard
          open={true}
          onClose={() => setReturnModal(null)}
          size="sm"
          title="Request Item Return"
          subtitle={`Invoice ${returnModal.invoice_number} · Requires Hub Admin approval`}
          icon={<Undo2 size={18} />}
          footerRight={
            <>
              <button type="button" className="btn btn-outline" onClick={() => setReturnModal(null)}>Cancel</button>
              <button
                type="button"
                className="btn btn-primary"
                disabled={submittingReturn || !returnItemId || !returnReason.trim()}
                onClick={async () => {
                  setSubmittingReturn(true);
                  try {
                    await staffPosApi.processReturn(token, {
                      invoiceId: returnModal.id,
                      invoiceItemId: returnItemId,
                      returnQty: Number(returnQty),
                      reason: returnReason.trim(),
                    });
                    setToast('Return processed / logged');
                    setReturnModal(null);
                    await load();
                  } catch (e: any) {
                    setToast(e?.message || 'Return failed');
                  } finally {
                    setSubmittingReturn(false);
                  }
                }}
              >
                {submittingReturn ? 'Submitting...' : 'Submit Return'}
              </button>
            </>
          }
        >
          <div style={{ display: 'grid', gap: 10 }}>
            <div>
              <label style={{ fontSize: 12, fontWeight: 700 }}>Line Item</label>
              <select className="select" style={{ width: '100%' }} value={returnItemId} onChange={(e) => setReturnItemId(e.target.value)}>
                {(returnModal.items || []).map((it: any) => (
                  <option key={it.id} value={it.id}>{it.product_name} ({formatUnitQty(it.qty, it.unit_type)})</option>
                ))}
              </select>
            </div>
            <div>
              <label style={{ fontSize: 12, fontWeight: 700 }}>Return Qty</label>
              <input className="input" type="number" min="1" style={{ width: '100%' }} value={returnQty} onChange={(e) => setReturnQty(e.target.value)} />
            </div>
            <div>
              <label style={{ fontSize: 12, fontWeight: 700 }}>Reason *</label>
              <input className="input" style={{ width: '100%' }} value={returnReason} onChange={(e) => setReturnReason(e.target.value)} placeholder="Damaged / expired / wrong item" />
            </div>
          </div>
        </ModalCard>
      )}
    </div>
  );
}
