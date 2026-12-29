import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Banknote,
  Calendar,
  CreditCard,
  Download,
  FileText,
  IndianRupee,
  Lock,
  MoreHorizontal,
  Printer,
  RefreshCw,
  RotateCcw,
  Search,
  Undo2,
  Wallet,
} from 'lucide-react';
import { staffPosApi } from '../services/api';
import { ModalCard } from '../components/ModalCard';
import { EwayPrintPreviewModal } from '../components/EwayPrintPreviewModal';
import { fmtDateTwoLine, fmtInrPaise, formatUnitQty, ORDER_TYPE_LABELS } from '../utils/formatters';

type DatePreset = 'today' | 'yesterday' | '7d' | 'month' | 'all';

function toIsoDate(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function fmtDdMmYyyy(iso: string): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return 'DD/MM/YYYY';
  const [y, m, d] = iso.split('-');
  return `${d}/${m}/${y}`;
}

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
  const [dueRecoveredTodayPaise, setDueRecoveredTodayPaise] = useState(0);
  const [activeTab, setActiveTab] = useState<'bills' | 'returns'>('bills');
  const [returnRows, setReturnRows] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [orderTypeFilter, setOrderTypeFilter] = useState('');
  const [payFilter, setPayFilter] = useState('');
  const [datePreset, setDatePreset] = useState<DatePreset>('all');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  const [selected, setSelected] = useState<any | null>(null);
  const [previewInvoice, setPreviewInvoice] = useState<any | null>(null);
  const [rowMenu, setRowMenu] = useState<{ item: any; top: number; left: number } | null>(null);
  const [returnModal, setReturnModal] = useState<any | null>(null);
  const [returnItemId, setReturnItemId] = useState('');
  const [returnQty, setReturnQty] = useState('1');
  const [returnReason, setReturnReason] = useState('');
  const [submittingReturn, setSubmittingReturn] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const today = useMemo(() => toIsoDate(new Date()), []);

  const load = useCallback(async () => {
    try {
      const [invRes, rcpRes] = await Promise.all([
        staffPosApi.listInvoices(token),
        staffPosApi.listDueReceipts(token, { dateFrom: today, dateTo: today, limit: 200 }).catch(() => ({ items: [] })),
      ]);
      const list = invRes.invoices || [];
      setInvoices(list);

      const recSum = (rcpRes.items || []).reduce((s: number, r: any) => s + Number(r.total_amount_paise || 0), 0);
      setDueRecoveredTodayPaise(recSum);

      const withReturns = list.filter((i: any) => Number(i.returns_count || 0) > 0);
      if (withReturns.length > 0) {
        const details = await Promise.all(
          withReturns.slice(0, 30).map((i: any) => staffPosApi.getInvoice(token, i.id).catch(() => null))
        );
        const flat: any[] = [];
        details.forEach((d: any) => {
          const inv = d?.invoice;
          if (!inv?.returns?.length) return;
          inv.returns.forEach((ret: any) => {
            flat.push({
              ...ret,
              invoiceId: inv.id,
              invoiceNumber: inv.invoice_number,
              customerName: inv.customer_name,
              customerPhone: inv.customer_phone,
            });
          });
        });
        setReturnRows(flat);
      } else {
        setReturnRows([]);
      }
    } catch {
      // ignore
    }
  }, [token, today]);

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

  const kpis = useMemo(() => {
    const todayRows = invoices.filter((i) => String(i.created_at || i.createdAt || '').slice(0, 10) === today);
    const walkInCount = todayRows.filter((i) => (i.fulfillment_type || i.order_type || 'WALK_IN') !== 'DELIVERY').length;
    const deliveryCount = todayRows.filter((i) => (i.fulfillment_type || i.order_type) === 'DELIVERY').length;
    const cashToday = todayRows.reduce((s, i) => s + Number(i.cash_at_billing_paise || 0), 0);
    const upiToday = todayRows.reduce((s, i) => s + Number(i.upi_at_billing_paise || 0), 0);
    return {
      billsToday: todayRows.length,
      walkInCount,
      deliveryCount,
      salesToday: todayRows.reduce((s, i) => s + (i.total_amount_paise ?? i.totalAmountPaise ?? 0), 0),
      collectedToday: todayRows.reduce((s, i) => s + (i.paid_amount_paise ?? i.paidAmountPaise ?? 0), 0),
      cashToday,
      upiToday,
      dueAddedToday: todayRows.reduce((s, i) => s + (i.due_amount_paise ?? i.dueAmountPaise ?? 0), 0),
    };
  }, [invoices, today]);

  const applyPreset = (preset: DatePreset) => {
    setDatePreset(preset);
    const now = new Date();
    if (preset === 'today') {
      const t = toIsoDate(now);
      setDateFrom(t);
      setDateTo(t);
    } else if (preset === 'yesterday') {
      const y = new Date(now);
      y.setDate(y.getDate() - 1);
      const ys = toIsoDate(y);
      setDateFrom(ys);
      setDateTo(ys);
    } else if (preset === '7d') {
      const f = new Date(now);
      f.setDate(f.getDate() - 6);
      setDateFrom(toIsoDate(f));
      setDateTo(toIsoDate(now));
    } else if (preset === 'month') {
      const f = new Date(now.getFullYear(), now.getMonth(), 1);
      setDateFrom(toIsoDate(f));
      setDateTo(toIsoDate(now));
    } else {
      setDateFrom('');
      setDateTo('');
    }
  };

  const filtered = useMemo(() => {
    return invoices.filter((i) => {
      const oType = i.order_type || i.orderType || 'WALK_IN';
      const fType = i.fulfillment_type || oType;
      const due = i.due_amount_paise ?? i.dueAmountPaise ?? 0;
      const paid = i.paid_amount_paise ?? i.paidAmountPaise ?? 0;
      const total = i.total_amount_paise ?? i.totalAmountPaise ?? 0;
      const paySt = due <= 0 ? 'PAID' : paid > 0 ? 'PARTIAL' : 'UNPAID';
      if (orderTypeFilter) {
        if (orderTypeFilter === 'DELIVERY') {
          if (fType !== 'DELIVERY') return false;
        } else if (orderTypeFilter === 'GUEST_CASH') {
          if (oType !== 'WALK_IN' || !String(i.customer_name || '').toLowerCase().includes('walk-in')) return false;
        } else if (oType !== orderTypeFilter) {
          return false;
        }
      }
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

  const exportCsv = () => {
    const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
    const headers = ['Invoice No', 'Date', 'Order Type', 'Customer', 'Phone', 'Total (INR)', 'Paid (INR)', 'Due (INR)'];
    const rows = filtered.map((i) => [
      i.invoice_number || i.invoiceNumber,
      fmtDdMmYyyy(String(i.created_at || i.createdAt || '').slice(0, 10)),
      ORDER_TYPE_LABELS[i.order_type || i.orderType] || i.order_type,
      i.customer_name || i.customerName,
      i.customer_phone || i.customerPhone,
      ((i.total_amount_paise ?? 0) / 100).toFixed(2),
      ((i.paid_amount_paise ?? 0) / 100).toFixed(2),
      ((i.due_amount_paise ?? 0) / 100).toFixed(2),
    ]);
    const csv = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `bills-${today}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const hasActiveFilters = Boolean(search || orderTypeFilter || payFilter || dateFrom || dateTo || datePreset !== 'all');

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

      {/* Header */}
      <div className="pos-page-header">
        <div className="pos-page-title-wrap">
          <div className="pos-page-icon">
            <FileText size={18} />
          </div>
          <div>
            <h1 className="pos-page-title">Bills &amp; Returns</h1>
            <p className="pos-page-subtitle">
              Finalized invoices for {godownName}. Finalized bills are locked — returns require Hub Admin approval.
            </p>
          </div>
        </div>
        <div className="pos-page-actions">
          <button type="button" className="btn btn-outline" onClick={() => void load()}>
            <RefreshCw size={13} /> Refresh
          </button>
          <button type="button" className="btn btn-outline" onClick={exportCsv} disabled={filtered.length === 0}>
            <Download size={13} /> Export CSV
          </button>
        </div>
      </div>

      {/* 4 KPI Cards (Zero border-left crescent) */}
      <div className="pos-kpi-grid">
        <div className="pos-kpi-card">
          <div className="pos-kpi-top">
            <span className="pos-kpi-label">BILLS TODAY</span>
            <span className="pos-kpi-icon" style={{ background: 'var(--accent-soft)', color: 'var(--pos-navy)' }}>
              <FileText size={16} />
            </span>
          </div>
          <div className="pos-kpi-value">{kpis.billsToday}</div>
          <div className="pos-kpi-sub">
            {kpis.billsToday > 0 ? `${kpis.walkInCount} walk-in · ${kpis.deliveryCount} delivery` : 'No bills yet today'}
          </div>
        </div>

        <div className="pos-kpi-card">
          <div className="pos-kpi-top">
            <span className="pos-kpi-label">SALES TODAY</span>
            <span className="pos-kpi-icon" style={{ background: 'rgba(75, 107, 136, 0.12)', color: 'var(--pos-steel)' }}>
              <IndianRupee size={16} />
            </span>
          </div>
          <div className="pos-kpi-value">{fmtInrPaise(kpis.salesToday)}</div>
          <div className="pos-kpi-sub">Incl. delivery charges</div>
        </div>

        <div className="pos-kpi-card">
          <div className="pos-kpi-top">
            <span className="pos-kpi-label">AT-BILLING COLLECTED</span>
            <span className="pos-kpi-icon" style={{ background: 'var(--sage-soft)', color: 'var(--pos-sage)' }}>
              <Wallet size={16} />
            </span>
          </div>
          <div className="pos-kpi-value" style={{ color: '#2D6A3E' }}>{fmtInrPaise(kpis.collectedToday)}</div>
          <div className="pos-kpi-sub">
            Cash {fmtInrPaise(kpis.cashToday)} · UPI {fmtInrPaise(kpis.upiToday)}
            {dueRecoveredTodayPaise > 0 && ` · Excl. ${fmtInrPaise(dueRecoveredTodayPaise)} due recovery`}
          </div>
        </div>

        <div className="pos-kpi-card">
          <div className="pos-kpi-top">
            <span className="pos-kpi-label">CREDIT / DUE ADDED</span>
            <span className="pos-kpi-icon" style={{ background: 'var(--due-soft)', color: 'var(--pos-due)' }}>
              <CreditCard size={16} />
            </span>
          </div>
          <div className="pos-kpi-value" style={{ color: 'var(--pos-due)' }}>{fmtInrPaise(kpis.dueAddedToday)}</div>
          <div className="pos-kpi-sub">On registered B2B bills</div>
        </div>
      </div>

      {/* Underline Tabs */}
      <div className="pos-underline-tabs">
        <button
          type="button"
          className={`pos-underline-tab ${activeTab === 'bills' ? 'active' : ''}`}
          onClick={() => setActiveTab('bills')}
        >
          <span>Bills</span>
          <span className="pos-tab-count">{invoices.length}</span>
        </button>
        <button
          type="button"
          className={`pos-underline-tab ${activeTab === 'returns' ? 'active' : ''}`}
          onClick={() => setActiveTab('returns')}
        >
          <span>Returns</span>
          <span className="pos-tab-count">{returnRows.length}</span>
        </button>
      </div>

      {activeTab === 'bills' ? (
        <>
          {/* Compact 2-Row Filter Bar */}
          <div className="pos-filter-card">
            <div className="pos-filter-row">
              <div className="pos-filter-search">
                <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--pos-muted)' }} />
                <input
                  className="input"
                  style={{ width: '100%', paddingLeft: 32 }}
                  placeholder="Search invoice no., customer, or phone..."
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </div>
              <select className="select pos-filter-select" value={orderTypeFilter} onChange={(e) => setOrderTypeFilter(e.target.value)}>
                <option value="">All Order Types</option>
                <option value="WALK_IN">Walk-In</option>
                <option value="DELIVERY">Delivery</option>
                <option value="GUEST_CASH">Guest Cash Sale</option>
                <option value="ADMIN_ASSISTED">Admin Assisted</option>
              </select>
              <select className="select pos-filter-select" value={payFilter} onChange={(e) => setPayFilter(e.target.value)}>
                <option value="">All Payment Statuses</option>
                <option value="PAID">Paid</option>
                <option value="PARTIAL">Partial</option>
                <option value="UNPAID">Due</option>
              </select>
              {hasActiveFilters && (
                <button
                  type="button"
                  className="pos-clear-btn"
                  onClick={() => {
                    setSearch('');
                    setOrderTypeFilter('');
                    setPayFilter('');
                    applyPreset('all');
                  }}
                >
                  <RotateCcw size={13} /> Clear
                </button>
              )}
            </div>

            <div className="pos-filter-row" style={{ justifyContent: 'space-between' }}>
              <div className="pos-preset-pills">
                {(
                  [
                    ['today', 'Today'],
                    ['yesterday', 'Yesterday'],
                    ['7d', 'Last 7 Days'],
                    ['month', 'This Month'],
                    ['all', 'All'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    className={`pos-preset-pill ${datePreset === key ? 'active' : ''}`}
                    onClick={() => applyPreset(key)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              <div className="pos-date-group">
                <span className="pos-date-label">From</span>
                <label className="pos-date-wrap">
                  <span>{fmtDdMmYyyy(dateFrom)}</span>
                  <Calendar size={13} color="var(--pos-muted)" />
                  <input
                    type="date"
                    value={dateFrom}
                    onChange={(e) => {
                      setDatePreset('all');
                      setDateFrom(e.target.value);
                    }}
                  />
                </label>
                <span className="pos-date-label">To</span>
                <label className="pos-date-wrap">
                  <span>{fmtDdMmYyyy(dateTo)}</span>
                  <Calendar size={13} color="var(--pos-muted)" />
                  <input
                    type="date"
                    value={dateTo}
                    onChange={(e) => {
                      setDatePreset('all');
                      setDateTo(e.target.value);
                    }}
                  />
                </label>
              </div>
            </div>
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
                    <div style={{ display: 'grid', gap: 10, justifyItems: 'center' }}>
                      <span>
                        {datePreset === 'today'
                          ? 'No finalized bills recorded today yet.'
                          : 'No finalized invoices match your filters.'}
                      </span>
                      {datePreset === 'today' && (
                        <button type="button" className="btn btn-outline" onClick={() => applyPreset('7d')}>
                          View Last 7 Days
                        </button>
                      )}
                    </div>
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
        </>
      ) : (
        <div className="table-card">
          <div className="table-scroll">
            <table className="inv-table">
              <thead>
                <tr>
                  <th>INVOICE NO.</th>
                  <th>DATE &amp; TIME</th>
                  <th>CUSTOMER</th>
                  <th>RETURN QTY</th>
                  <th style={{ textAlign: 'right' }}>REFUND AMOUNT</th>
                  <th>REASON</th>
                  <th>STATUS</th>
                  <th style={{ textAlign: 'right' }}>ACTION</th>
                </tr>
              </thead>
              <tbody>
                {returnRows.map((r, idx) => {
                  const dt = fmtDateTwoLine(r.created_at);
                  const st = String(r.status || 'APPROVED').toUpperCase();
                  const stLabel = st === 'PENDING' ? 'Pending' : st === 'REJECTED' ? 'Rejected' : 'Approved';
                  const stBg = st === 'PENDING' ? '#FBF2E4' : st === 'REJECTED' ? '#F9E8E5' : '#EAF0EB';
                  const stCol = st === 'PENDING' ? '#9A5D08' : st === 'REJECTED' ? '#B44332' : '#2D6A3E';
                  return (
                    <tr key={r.id || idx}>
                      <td><span className="mono-id" style={{ fontWeight: 700 }}>{r.invoiceNumber}</span></td>
                      <td style={{ whiteSpace: 'nowrap', fontSize: 12 }}>
                        <div>{dt.date}</div>
                        <div style={{ fontSize: 11, color: 'var(--pos-muted)' }}>{dt.time}</div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 700 }}>{r.customerName}</div>
                        <div style={{ fontSize: 11.5, color: 'var(--pos-muted)' }}>{r.customerPhone}</div>
                      </td>
                      <td className="tabular">{r.return_qty}</td>
                      <td className="tabular" style={{ textAlign: 'right', fontWeight: 700 }}>
                        {fmtInrPaise(r.refund_amount_paise ?? 0)}
                      </td>
                      <td style={{ fontSize: 12.5 }}>{r.reason || '—'}</td>
                      <td>
                        <span className="pill" style={{ background: stBg, color: stCol, fontWeight: 700 }}>
                          {stLabel}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button type="button" className="btn btn-outline" style={{ fontSize: 12, padding: '4px 10px' }} onClick={() => void openDetail(r.invoiceId)}>
                          View Bill
                        </button>
                      </td>
                    </tr>
                  );
                })}
                {returnRows.length === 0 && (
                  <tr>
                    <td colSpan={8} style={{ textAlign: 'center', padding: 32, color: 'var(--pos-muted)' }}>
                      No return requests recorded for {godownName} yet.
                    </td>
                  </tr>
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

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
            <button type="button" className="btn-menu-item" onClick={async () => { const id = rowMenu.item.id; setRowMenu(null); const res = await staffPosApi.getInvoice(token, id); setPreviewInvoice(res.invoice); }}>
              <Printer size={14} /> Print A4 Bill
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
              <button type="button" className="btn btn-primary" onClick={() => setPreviewInvoice(selected)}>
                <Printer size={14} /> Print A4 Bill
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

      <EwayPrintPreviewModal
        open={Boolean(previewInvoice)}
        token={token}
        invoice={previewInvoice}
        onClose={() => setPreviewInvoice(null)}
        onInvoiceUpdated={(upd) => {
          setPreviewInvoice(upd);
          if (selected?.id === upd.id) setSelected(upd);
          void load();
        }}
      />
    </div>
  );
}
