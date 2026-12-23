import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, BarChart3, ShieldCheck } from 'lucide-react';
import { adminApi, formatBaseQty, formatRupees } from '../services/api';
import { DetailModal } from '../components/DetailModal';
import {
  AuditTone,
  formatActionLabel,
  formatAuditDetails,
  formatAuditTimestamp,
  formatEntityLabel,
  formatIstDateTime,
} from '../../../shared/utils/auditFormatter';

function complaintStatusBadge(status: string): { label: string; cls: string } {
  if (status === 'RESOLVED') return { label: 'Resolved', cls: 'pill pill-accepted' };
  if (status === 'ESCALATED') return { label: 'Escalated', cls: 'pill pill-rejected' };
  if (status === 'IN_REVIEW') return { label: 'In Review', cls: 'pill pill-pending' };
  return { label: 'Open', cls: 'pill pill-pending' };
}

function complaintCategoryLabel(cat: string): string {
  if (cat === 'SHORTAGE') return 'Shortage';
  if (cat === 'DAMAGED_GOODS') return 'Damaged Goods';
  if (cat === 'INCORRECT_ITEMS') return 'Incorrect Items';
  return 'Other';
}

export function ComplaintsPage({ token, refreshSignal }: { token: string; refreshSignal: number }) {
  const [complaints, setComplaints] = useState<any[]>([]);
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<any | null>(null);
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);

  const load = useCallback(() => {
    adminApi.getComplaints(token, { status: statusFilter || undefined, search: search || undefined }).then((r) => {
      setComplaints(r.complaints);
      if (selected) {
        const upd = r.complaints.find((c: any) => c.id === selected.id);
        if (upd) setSelected(upd);
      }
    });
  }, [token, statusFilter, search]);

  useEffect(() => {
    load();
  }, [load, refreshSignal]);

  const updateStatus = async (c: any, status: string, defaultNote: string) => {
    const notes = window.prompt(`Status note for ${c.bookingNumber}:`, c.resolutionNotes || defaultNote);
    if (!notes) return;
    const res = await adminApi.updateComplaint(token, c.id, status, notes);
    if (selected?.id === c.id) setSelected(res.complaint);
    load();
  };

  const handleSendReply = async () => {
    if (!selected || !replyText.trim()) return;
    setSending(true);
    try {
      const res = await adminApi.sendComplaintMessage(token, selected.id, replyText.trim());
      setReplyText('');
      setSelected(res.complaint);
      load();
    } finally {
      setSending(false);
    }
  };

  return (
    <div>
      <h1 style={{ fontSize: 22, fontWeight: 800, marginBottom: 14 }}>Customer Complaints</h1>
      <div className="toolbar">
        <input
          className="input"
          placeholder="Search booking #, customer, or issue..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ minWidth: 240 }}
        />
        <select className="select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">All Statuses</option>
          <option value="OPEN">Open</option>
          <option value="IN_REVIEW">In Review</option>
          <option value="ESCALATED">Escalated</option>
          <option value="RESOLVED">Resolved</option>
        </select>
      </div>
      <div className="card table-wrap">
        {complaints.length === 0 ? (
          <p style={{ color: 'var(--muted)', fontSize: 13 }}>No complaints for this godown.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Booking #</th>
                <th>Customer</th>
                <th>Category</th>
                <th>Latest Message</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {complaints.map((c) => {
                const st = complaintStatusBadge(c.status);
                return (
                  <tr key={c.id}>
                    <td style={{ fontWeight: 700 }}>{c.bookingNumber}</td>
                    <td>
                      <div>{c.customerName}</div>
                      {c.customerPhone && <div style={{ fontSize: 11, color: 'var(--muted)' }}>{c.customerPhone}</div>}
                    </td>
                    <td>{complaintCategoryLabel(c.category)}</td>
                    <td style={{ maxWidth: 320 }}>
                      <div>{c.latestAdminResponse || c.description}</div>
                      {c.affectedQuantity && <div style={{ fontSize: 11, color: 'var(--muted)' }}>Affected: {c.affectedQuantity}</div>}
                    </td>
                    <td><span className={st.cls}>{st.label}</span></td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button className="btn btn-primary" onClick={() => setSelected(c)}>
                          Thread ({c.messages?.length || 1})
                        </button>
                        <button className="btn btn-outline" onClick={() => updateStatus(c, 'RESOLVED', 'Resolved by Godown Admin')}>
                          Resolve
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {selected && (
        <DetailModal
          open={Boolean(selected)}
          onClose={() => setSelected(null)}
          title={`Complaint · ${selected.bookingNumber}`}
          subtitle={`${selected.customerName} · ${complaintCategoryLabel(selected.category)}${selected.affectedQuantity ? ` · ${selected.affectedQuantity}` : ''}`}
          badgeText={complaintStatusBadge(selected.status).label}
          badgeClassName={
            selected.status === 'RESOLVED'
              ? 'pill badge-active'
              : selected.status === 'ESCALATED'
              ? 'pill badge-alert'
              : 'pill badge-preparing'
          }
          icon={<AlertTriangle size={20} />}
          maxWidth={760}
          kpis={[
            { label: 'TICKET #', value: selected.id ? String(selected.id).slice(0, 12) : '—', compact: true },
            { label: 'STATUS', value: complaintStatusBadge(selected.status).label },
            { label: 'ORDER / INVOICE', value: selected.bookingNumber || '—' },
            {
              label: 'DATE',
              value: selected.createdAt ? formatIstDateTime(selected.createdAt) : '—',
            },
          ]}
          footerActions={
            <>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => updateStatus(selected, 'IN_REVIEW', 'Under review by hub admin')}
              >
                Mark In Review
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => updateStatus(selected, 'ESCALATED', 'Escalated to Super Admin')}
              >
                Escalate
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => updateStatus(selected, 'RESOLVED', 'Resolved by Godown Admin')}
              >
                Mark Resolved
              </button>
            </>
          }
        >
          <div className="card" style={{ padding: '16px 18px' }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--pos-navy)', marginBottom: 10 }}>
              Message Thread ({(selected.messages || []).length})
            </div>
            <div style={{ maxHeight: 300, overflowY: 'auto', marginBottom: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
              {(selected.messages || []).map((m: any) => {
                const isCust = m.senderRole === 'CUSTOMER';
                return (
                  <div
                    key={m.id}
                    style={{
                      alignSelf: isCust ? 'flex-start' : 'flex-end',
                      maxWidth: '85%',
                      background: isCust ? 'rgba(222, 203, 183, 0.42)' : 'rgba(75, 107, 136, 0.14)',
                      borderRadius: 10,
                      padding: '8px 12px',
                      fontSize: 12.5,
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: 11, marginBottom: 2 }}>
                      {m.senderName} ({isCust ? 'Customer' : m.senderRole === 'SUPER_ADMIN' ? 'Super Admin' : 'Hub Admin'}) · {formatIstDateTime(m.createdAt)}
                    </div>
                    <div>{m.message}</div>
                    {m.statusChangeTo && (
                      <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--pos-sage)', marginTop: 3 }}>
                        Status → {complaintStatusBadge(m.statusChangeTo).label}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div style={{ display: 'flex', gap: 8 }}>
              <input
                className="input"
                style={{ flex: 1 }}
                placeholder="Write a reply to the customer..."
                value={replyText}
                onChange={(e) => setReplyText(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Enter') handleSendReply(); }}
              />
              <button className="btn btn-primary" disabled={sending || !replyText.trim()} onClick={handleSendReply}>
                {sending ? 'Sending...' : 'Send Reply'}
              </button>
            </div>
          </div>
        </DetailModal>
      )}
    </div>
  );
}

function pluralizeSalesUnit(qty: number, unit: string): string {
  const clean = (unit || 'Unit').trim();
  if (qty === 1) return `${qty} ${clean}`;
  if (/(ch|sh|x|s|z)$/i.test(clean)) return `${qty} ${clean}es`;
  return `${qty} ${clean}s`;
}

const DONUT_COLORS = ['#1A2E40', '#4B6B88', '#C89241', '#5D7260', '#B8C0CC'];

function inferReportCategory(d: any): string {
  if (d.categoryName) return d.categoryName;
  const hay = `${d.sku || ''} ${d.productName || ''}`.toLowerCase();
  if (hay.includes('oil') || hay.includes('mustard') || hay.includes('sunflower')) return 'Edible Oils';
  if (hay.includes('rice') || hay.includes('miniket') || hay.includes('basmati')) return 'Rice';
  if (hay.includes('dal') || hay.includes('pul') || hay.includes('masoor') || hay.includes('moong')) return 'Pulses & Dal';
  return 'Staples';
}

function formatCompactInr(paise: number): string {
  const rs = (paise || 0) / 100;
  if (rs >= 100000) return `₹${(rs / 100000).toFixed(1)}L`;
  if (rs >= 1000) return `₹${(rs / 1000).toFixed(1)}k`;
  return `₹${Math.round(rs)}`;
}

function buildSmoothSvgPath(pts: Array<{ x: number; y: number }>, maxY: number): string {
  if (pts.length === 0) return '';
  if (pts.length === 1) return `M ${pts[0].x} ${pts[0].y}`;
  let d = `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  const tension = 0.24;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    const cp1x = p1.x + (p2.x - p0.x) * tension;
    const cp1y = Math.min(maxY, p1.y + (p2.y - p0.y) * tension);
    const cp2x = p2.x - (p3.x - p1.x) * tension;
    const cp2y = Math.min(maxY, p2.y - (p3.y - p1.y) * tension);
    d += ` C ${cp1x.toFixed(2)} ${cp1y.toFixed(2)}, ${cp2x.toFixed(2)} ${cp2y.toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  return d;
}

export function ReportsPage({ metrics }: { metrics: any }) {
  const [sortBy, setSortBy] = useState<'value' | 'orders' | 'volume'>('value');
  const [timeframe, setTimeframe] = useState<'TODAY' | '7D' | '30D' | 'ALL'>('ALL');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [showAllBars, setShowAllBars] = useState(false);
  const [hoveredBarId, setHoveredBarId] = useState<string | null>(null);
  const [hoveredSlice, setHoveredSlice] = useState<string | null>(null);
  const [selectedSku, setSelectedSku] = useState<any | null>(null);
  const [chartsEntered, setChartsEntered] = useState(false);

  useEffect(() => {
    setChartsEntered(false);
    const id = window.setTimeout(() => setChartsEntered(true), 40);
    return () => window.clearTimeout(id);
  }, [categoryFilter, timeframe, showAllBars]);

  const rawDemand: any[] = metrics?.productDemand || [];
  const hasTimestamps = rawDemand.some((d) => Boolean(d.lastOrderAt || d.createdAt));

  const categoryOptions = useMemo(() => {
    const set = new Set<string>();
    rawDemand.forEach((d) => set.add(inferReportCategory(d)));
    return Array.from(set).sort();
  }, [rawDemand]);

  const filteredDemand = useMemo(() => {
    const now = Date.now();
    return rawDemand.filter((d) => {
      if (categoryFilter !== 'ALL' && inferReportCategory(d) !== categoryFilter) return false;
      if (timeframe !== 'ALL' && hasTimestamps) {
        const tsStr = d.lastOrderAt || d.createdAt;
        const ts = tsStr ? new Date(tsStr).getTime() : NaN;
        if (!Number.isNaN(ts)) {
          const days = timeframe === 'TODAY' ? 1 : timeframe === '7D' ? 7 : 30;
          if (now - ts > days * 86400 * 1000) return false;
        }
      }
      return true;
    });
  }, [rawDemand, categoryFilter, timeframe, hasTimestamps]);

  const sortedDemand = useMemo(() => {
    return [...filteredDemand].sort((a, b) => {
      if (sortBy === 'orders') return (b.orderCount || 0) - (a.orderCount || 0);
      if (sortBy === 'volume') return (b.totalBaseQtyMillis || 0) - (a.totalBaseQtyMillis || 0);
      return (b.totalValuePaise || 0) - (a.totalValuePaise || 0);
    });
  }, [filteredDemand, sortBy]);

  const totalValuePaise = useMemo(
    () => filteredDemand.reduce((s, d) => s + (d.totalValuePaise || 0), 0),
    [filteredDemand]
  );
  const totalOrders = useMemo(
    () => filteredDemand.reduce((s, d) => s + (d.orderCount || 0), 0),
    [filteredDemand]
  );
  const totalKg = useMemo(
    () =>
      filteredDemand
        .filter((d) => d.baseUnit === 'kg')
        .reduce((s, d) => s + (d.totalBaseQtyMillis || 0) / 1000, 0),
    [filteredDemand]
  );
  const totalLitres = useMemo(
    () =>
      filteredDemand
        .filter((d) => d.baseUnit === 'L')
        .reduce((s, d) => s + (d.totalBaseQtyMillis || 0) / 1000, 0),
    [filteredDemand]
  );

  const byValue = useMemo(
    () => [...filteredDemand].sort((a, b) => (b.totalValuePaise || 0) - (a.totalValuePaise || 0)),
    [filteredDemand]
  );
  const topSku = byValue[0];
  const topSharePct =
    topSku && totalValuePaise > 0 ? ((topSku.totalValuePaise || 0) / totalValuePaise) * 100 : 0;
  const maxBarValue = byValue[0]?.totalValuePaise || 1;

  // Donut slices: top 4 + Others
  const donutSlices = useMemo(() => {
    if (byValue.length === 0 || totalValuePaise === 0) return [];
    const top4 = byValue.slice(0, 4).map((d, idx) => ({
      label: d.productName,
      valuePaise: d.totalValuePaise || 0,
      pct: ((d.totalValuePaise || 0) / totalValuePaise) * 100,
      color: DONUT_COLORS[idx % DONUT_COLORS.length],
    }));
    const restPaise = byValue.slice(4).reduce((s, d) => s + (d.totalValuePaise || 0), 0);
    if (restPaise > 0) {
      top4.push({
        label: `Others (${byValue.length - 4})`,
        valuePaise: restPaise,
        pct: (restPaise / totalValuePaise) * 100,
        color: DONUT_COLORS[4],
      });
    }
    return top4;
  }, [byValue, totalValuePaise]);

  const activeHoveredSlice = donutSlices.find((s) => s.label === hoveredSlice) || null;

  const handleExportCsv = () => {
    const header = ['SKU', 'Product', 'Orders', 'Sales Units', 'Base Volume', 'Share (%)', 'Total Value (INR)'];
    const rows = sortedDemand.map((d) => {
      const share = totalValuePaise > 0 ? (((d.totalValuePaise || 0) / totalValuePaise) * 100).toFixed(1) : '0.0';
      return [
        d.sku,
        `"${String(d.productName).replace(/"/g, '""')}"`,
        d.orderCount,
        pluralizeSalesUnit(d.totalQty, d.salesUnit),
        formatBaseQty(d.totalBaseQtyMillis, d.baseUnit),
        `${share}%`,
        ((d.totalValuePaise || 0) / 100).toFixed(2),
      ];
    });
    const csv = [header.join(','), ...rows.map((r) => r.join(','))].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'godown-demand-report.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const radius = 44;
  const circumference = 2 * Math.PI * radius;
  let cumulativeOffset = 0;

  const visibleBars = showAllBars ? byValue : byValue.slice(0, 6);
  const rawMaxRupees = Math.max(1000, Math.ceil((maxBarValue || 100000) / 100));
  const niceStepRupees = Math.max(500, Math.ceil(rawMaxRupees / 4 / 500) * 500);
  const niceMaxPaise = niceStepRupees * 4 * 100;
  const yTicks = [4, 3, 2, 1, 0].map((mult) => mult * niceStepRupees * 100);

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h1 style={{ fontSize: 21, fontWeight: 800, margin: 0 }}>Godown Demand Report</h1>
          <p style={{ fontSize: 12, color: 'var(--pos-muted)', margin: '2px 0 0' }}>
            SKU-level procurement demand, base volume, and revenue share.
          </p>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <div
            style={{ display: 'flex', gap: 4, alignItems: 'center' }}
            title={hasTimestamps ? 'Filter demand by timeframe' : 'Pre-aggregated hub totals (All time)'}
          >
            {(
              [
                { id: 'TODAY', label: 'Today' },
                { id: '7D', label: '7D' },
                { id: '30D', label: '30D' },
                { id: 'ALL', label: 'All' },
              ] as const
            ).map((tf) => {
              const active = timeframe === tf.id;
              return (
                <button
                  key={tf.id}
                  type="button"
                  onClick={() => setTimeframe(tf.id)}
                  style={{
                    padding: '6px 11px',
                    borderRadius: 999,
                    fontSize: 11.5,
                    fontWeight: 600,
                    cursor: 'pointer',
                    border: active ? '1px solid var(--pos-navy)' : '1px solid var(--pos-border)',
                    background: active ? 'var(--pos-navy)' : 'var(--pos-surface)',
                    color: active ? '#FFFFFF' : 'var(--pos-charcoal)',
                  }}
                >
                  {tf.label}
                </button>
              );
            })}
          </div>

          <select
            className="select"
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter by Category"
          >
            <option value="ALL">All Categories</option>
            {categoryOptions.map((cat) => (
              <option key={cat} value={cat}>{cat}</option>
            ))}
          </select>

          <button type="button" className="btn btn-outline" onClick={handleExportCsv} disabled={sortedDemand.length === 0}>
            Export CSV
          </button>
        </div>
      </div>

      <div className="kpi-grid-4" style={{ gap: 12 }}>
        <div className="kpi-card" style={{ padding: '14px 16px' }}>
          <div className="kpi-label">Total Demand Value</div>
          <div className="kpi-val" style={{ fontSize: 20, marginTop: 6 }}>{formatRupees(totalValuePaise)}</div>
          <div className="kpi-sub" style={{ fontSize: 11 }}>{filteredDemand.length} active SKUs</div>
        </div>
        <div className="kpi-card" style={{ padding: '14px 16px' }}>
          <div className="kpi-label">Total Orders</div>
          <div className="kpi-val" style={{ fontSize: 20, marginTop: 6 }}>{totalOrders}</div>
          <div className="kpi-sub" style={{ fontSize: 11 }}>Line-item order hits</div>
        </div>
        <div className="kpi-card" style={{ padding: '14px 16px' }}>
          <div className="kpi-label">Total Base Volume</div>
          <div className="kpi-val" style={{ fontSize: 20, marginTop: 6 }}>{totalKg.toFixed(1)} kg</div>
          <div className="kpi-sub" style={{ fontSize: 11 }}>
            {totalLitres > 0 ? `+ ${totalLitres.toFixed(1)} L edible oils` : 'Solid & grain weight'}
          </div>
        </div>
        <div className="kpi-card" style={{ padding: '14px 16px' }}>
          <div className="kpi-label">Top Demanded SKU</div>
          <div className="kpi-val" style={{ fontSize: 16, lineHeight: 1.25, marginTop: 6 }}>
            {topSku ? topSku.productName : '—'}
          </div>
          <div className="kpi-sub" style={{ fontSize: 11, color: 'var(--pos-sage)', fontWeight: 700 }}>
            {topSku ? `${topSharePct.toFixed(1)}% of hub demand` : 'No demand yet'}
          </div>
        </div>
      </div>

      {filteredDemand.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.5fr) minmax(0, 1fr)', gap: 14 }}>
          <div className="card" style={{ padding: '16px 18px' }}>
            {/* Card Header: Title + Inline KPI Summary + Top 6 / All N Toggle */}
            <div
              style={{
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'flex-start',
                flexWrap: 'wrap',
                gap: 12,
                marginBottom: 14,
              }}
            >
              <div>
                <h3 style={{ fontSize: 14, fontWeight: 700, margin: 0, color: 'var(--pos-charcoal)' }}>
                  Demand Value by Product
                </h3>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: 18, marginTop: 8, flexWrap: 'wrap' }}>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                    <span className="tabular" style={{ fontSize: 20, fontWeight: 800, color: 'var(--pos-charcoal)' }}>
                      {visibleBars.length}
                    </span>
                    <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--pos-muted)', letterSpacing: '0.06em' }}>
                      SKUs
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'baseline', gap: 6 }}>
                    <span className="tabular" style={{ fontSize: 20, fontWeight: 800, color: 'var(--pos-charcoal)' }}>
                      {formatRupees(visibleBars.reduce((s, d) => s + (d.totalValuePaise || 0), 0))}
                    </span>
                    <span style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--pos-muted)', letterSpacing: '0.06em' }}>
                      DEMAND VALUE
                    </span>
                  </div>
                </div>
              </div>

              {byValue.length > 6 && (
                <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                  <button
                    type="button"
                    onClick={() => setShowAllBars(false)}
                    style={{
                      padding: '5px 12px',
                      borderRadius: 999,
                      fontSize: 11.5,
                      fontWeight: 600,
                      cursor: 'pointer',
                      border: !showAllBars ? '1px solid var(--pos-sage)' : '1px solid var(--pos-border)',
                      background: !showAllBars ? 'rgba(93, 114, 96, 0.14)' : 'var(--pos-surface)',
                      color: !showAllBars ? 'var(--pos-sage)' : 'var(--pos-charcoal)',
                    }}
                  >
                    Top 6
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowAllBars(true)}
                    style={{
                      padding: '5px 12px',
                      borderRadius: 999,
                      fontSize: 11.5,
                      fontWeight: 600,
                      cursor: 'pointer',
                      border: showAllBars ? '1px solid var(--pos-sage)' : '1px solid var(--pos-border)',
                      background: showAllBars ? 'rgba(93, 114, 96, 0.14)' : 'var(--pos-surface)',
                      color: showAllBars ? 'var(--pos-sage)' : 'var(--pos-charcoal)',
                    }}
                  >
                    All {byValue.length}
                  </button>
                </div>
              )}
            </div>

            {/* Pure Responsive SVG Smooth Area Line Graph */}
            {(() => {
              const svgW = 640;
              const svgH = 224;
              const padLeft = 46;
              const padRight = 52;
              const padTop = 26;
              const padBottom = 36;
              const plotW = svgW - padLeft - padRight;
              const plotH = svgH - padTop - padBottom;
              const baselineY = padTop + plotH;

              const pts = visibleBars.map((d, idx) => {
                const x =
                  visibleBars.length === 1
                    ? padLeft + plotW / 2
                    : padLeft + (idx / (visibleBars.length - 1)) * plotW;
                const y =
                  baselineY -
                  Math.max(0, Math.min(1, (d.totalValuePaise || 0) / niceMaxPaise)) * plotH;
                return { x, y, d };
              });

              const linePath = buildSmoothSvgPath(pts, baselineY);
              const areaPath =
                pts.length > 0
                  ? `${linePath} L ${pts[pts.length - 1].x.toFixed(2)} ${baselineY} L ${pts[0].x.toFixed(2)} ${baselineY} Z`
                  : '';

              const visibleSum = visibleBars.reduce((s, d) => s + (d.totalValuePaise || 0), 0);
              const avgPaise = visibleBars.length > 0 ? visibleSum / visibleBars.length : 0;
              const avgY =
                baselineY - Math.max(0, Math.min(1, avgPaise / niceMaxPaise)) * plotH;

              const hoveredPt = pts.find((p) => p.d.productId === hoveredBarId) || null;
              const halfStep = pts.length > 1 ? plotW / (pts.length - 1) / 2 : plotW / 2;

              return (
                <div style={{ position: 'relative', width: '100%' }}>
                  <svg
                    viewBox={`0 0 ${svgW} ${svgH}`}
                    style={{ width: '100%', height: 'auto', display: 'block', overflow: 'visible' }}
                    onMouseLeave={() => setHoveredBarId(null)}
                  >
                    <defs>
                      <linearGradient id="demandAreaGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="0%" stopColor="#5D7260" stopOpacity="0.22" />
                        <stop offset="100%" stopColor="#5D7260" stopOpacity="0.0" />
                      </linearGradient>
                    </defs>

                    {/* Horizontal Gridlines & Y-Axis Ticks */}
                    {yTicks.map((tick) => {
                      const ty = baselineY - (tick / niceMaxPaise) * plotH;
                      return (
                        <g key={tick}>
                          <line
                            x1={padLeft}
                            y1={ty}
                            x2={padLeft + plotW}
                            y2={ty}
                            stroke="var(--pos-border)"
                            strokeDasharray={tick === 0 ? undefined : '4 5'}
                            strokeWidth="1"
                          />
                          <text
                            x={padLeft - 8}
                            y={ty + 3}
                            textAnchor="end"
                            fontSize="9.5"
                            fill="#666B75"
                          >
                            {formatCompactInr(tick)}
                          </text>
                        </g>
                      );
                    })}

                    {/* Average Dashed Comparison Line + AVG Tag */}
                    {pts.length > 0 && (
                      <g style={{ transition: 'opacity 320ms ease', opacity: hoveredPt ? 0.25 : 0.6 }}>
                        <line
                          x1={padLeft}
                          y1={avgY}
                          x2={padLeft + plotW}
                          y2={avgY}
                          stroke="#666B75"
                          strokeDasharray="4 5"
                          strokeWidth="1.25"
                        />
                        <rect
                          x={padLeft + plotW + 6}
                          y={avgY - 9}
                          width="36"
                          height="18"
                          rx="9"
                          fill="var(--pos-bg)"
                          stroke="var(--pos-border)"
                        />
                        <text
                          x={padLeft + plotW + 24}
                          y={avgY + 3}
                          textAnchor="middle"
                          fontSize="8.5"
                          fontWeight="700"
                          fill="#666B75"
                        >
                          AVG
                        </text>
                      </g>
                    )}

                    {/* Peak Pill Tag on Right Edge */}
                    {pts.length > 0 && (
                      <g>
                        <rect
                          x={padLeft + plotW + 6}
                          y={pts[0].y - 9}
                          width="40"
                          height="18"
                          rx="9"
                          fill="rgba(93, 114, 96, 0.14)"
                          stroke="rgba(93, 114, 96, 0.35)"
                        />
                        <text
                          x={padLeft + plotW + 26}
                          y={pts[0].y + 3}
                          textAnchor="middle"
                          fontSize="8.5"
                          fontWeight="800"
                          fill="#5D7260"
                        >
                          PEAK
                        </text>
                      </g>
                    )}

                    {/* Gradient Area Fill */}
                    {areaPath && (
                      <path
                        d={areaPath}
                        fill="url(#demandAreaGrad)"
                        style={{
                          opacity: chartsEntered ? 1 : 0,
                          transition: 'opacity 480ms cubic-bezier(0.22, 1, 0.36, 1)',
                        }}
                      />
                    )}

                    {/* Smooth Line Stroke */}
                    {linePath && (
                      <path
                        d={linePath}
                        fill="none"
                        stroke="#5D7260"
                        strokeWidth="2.75"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    )}

                    {/* Vertical Hover Crosshair */}
                    {hoveredPt && (
                      <line
                        x1={hoveredPt.x}
                        y1={padTop}
                        x2={hoveredPt.x}
                        y2={baselineY}
                        stroke="#4B6B88"
                        strokeWidth="1"
                        strokeDasharray="3 3"
                        opacity="0.7"
                      />
                    )}

                    {/* Hollow Data Point Nodes & X-Axis SKU Labels */}
                    {pts.map((pt) => {
                      const isHov = hoveredBarId === pt.d.productId;
                      return (
                        <g key={pt.d.productId}>
                          <circle
                            cx={pt.x}
                            cy={pt.y}
                            r={isHov ? 6.5 : 4.5}
                            fill="#FFFFFF"
                            stroke="#5D7260"
                            strokeWidth={isHov ? 3 : 2.5}
                            style={{
                              transition: 'all 300ms cubic-bezier(0.22, 1, 0.36, 1)',
                            }}
                          />
                          <text
                            x={pt.x}
                            y={baselineY + 18}
                            textAnchor="middle"
                            fontSize="9.5"
                            fontWeight={isHov ? '800' : '600'}
                            fill={isHov ? '#1A2E40' : '#666B75'}
                          >
                            {pt.d.sku}
                          </text>
                        </g>
                      );
                    })}

                    {/* Invisible Vertical Hit-Zones for Effortless Hover & Click */}
                    {pts.map((pt) => {
                      const rowSharePct =
                        totalValuePaise > 0 ? ((pt.d.totalValuePaise || 0) / totalValuePaise) * 100 : 0;
                      return (
                        <rect
                          key={`hit-${pt.d.productId}`}
                          x={Math.max(padLeft - 8, pt.x - halfStep)}
                          y={padTop - 8}
                          width={halfStep * 2}
                          height={plotH + 34}
                          fill="transparent"
                          style={{ cursor: 'pointer' }}
                          onMouseEnter={() => setHoveredBarId(pt.d.productId)}
                          onClick={() => setSelectedSku({ ...pt.d, sharePct: rowSharePct })}
                        />
                      );
                    })}
                  </svg>

                  {/* Floating HTML Tooltip */}
                  {hoveredPt && (
                    <div
                      style={{
                        position: 'absolute',
                        left: `${(hoveredPt.x / svgW) * 100}%`,
                        top: Math.max(4, (hoveredPt.y / svgH) * 100 - 24) + '%',
                        transform: 'translate(-50%, -100%)',
                        background: 'var(--pos-navy)',
                        color: '#FFFFFF',
                        borderRadius: 10,
                        padding: '8px 12px',
                        fontSize: 11,
                        lineHeight: 1.4,
                        whiteSpace: 'nowrap',
                        zIndex: 25,
                        boxShadow: '0 10px 24px rgba(26, 46, 64, 0.28)',
                        pointerEvents: 'none',
                      }}
                    >
                      <div style={{ fontWeight: 800 }}>
                        {hoveredPt.d.productName}{' '}
                        <span style={{ color: 'var(--pos-sand)', fontWeight: 600 }}>({hoveredPt.d.sku})</span>
                      </div>
                      <div className="tabular" style={{ fontWeight: 800, fontSize: 12.5, marginTop: 2 }}>
                        {formatRupees(hoveredPt.d.totalValuePaise)}
                      </div>
                      <div style={{ color: 'rgba(255,255,255,0.78)', fontSize: 10 }}>
                        {hoveredPt.d.orderCount} orders · {formatBaseQty(hoveredPt.d.totalBaseQtyMillis, hoveredPt.d.baseUnit)}
                      </div>
                    </div>
                  )}
                </div>
              );
            })()}
          </div>

          <div className="card" style={{ padding: '14px 16px' }}>
            <h3 style={{ fontSize: 14, fontWeight: 700, marginBottom: 10 }}>Revenue Share (%)</h3>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
              <svg width="128" height="128" viewBox="0 0 116 116" style={{ overflow: 'visible' }}>
                <circle cx="58" cy="58" r={radius} fill="none" stroke="#E8E0D5" strokeWidth="15" />
                {donutSlices.map((sl, idx) => {
                  const dashLen = (sl.pct / 100) * circumference;
                  const dashOffset = -cumulativeOffset;
                  cumulativeOffset += dashLen;
                  const isHov = hoveredSlice === sl.label;
                  const isDimmed = hoveredSlice !== null && !isHov;
                  return (
                    <circle
                      key={sl.label}
                      cx="58"
                      cy="58"
                      r={radius}
                      fill="none"
                      stroke={sl.color}
                      strokeWidth={isHov ? '19' : '15'}
                      strokeDasharray={
                        chartsEntered
                          ? `${dashLen} ${circumference - dashLen}`
                          : `0 ${circumference}`
                      }
                      strokeDashoffset={dashOffset}
                      style={{
                        cursor: 'pointer',
                        opacity: isDimmed ? 0.28 : 1,
                        transformOrigin: '58px 58px',
                        transform: isHov ? 'rotate(-90deg) scale(1.05)' : 'rotate(-90deg) scale(1)',
                        transition: `stroke-dasharray 540ms cubic-bezier(0.22, 1, 0.36, 1) ${idx * 45}ms, stroke-width 420ms cubic-bezier(0.22, 1, 0.36, 1) 60ms, transform 420ms cubic-bezier(0.22, 1, 0.36, 1) 60ms, opacity ${isDimmed ? '420ms cubic-bezier(0.22, 1, 0.36, 1) 90ms' : '380ms cubic-bezier(0.22, 1, 0.36, 1) 40ms'}`,
                      }}
                      onMouseEnter={() => setHoveredSlice(sl.label)}
                      onMouseLeave={() => setHoveredSlice(null)}
                    />
                  );
                })}
                <text x="58" y="54" textAnchor="middle" fontSize="11.5" fontWeight="800" fill="#1A2E40">
                  {activeHoveredSlice ? `${activeHoveredSlice.pct.toFixed(1)}%` : `${filteredDemand.length} SKUs`}
                </text>
                <text x="58" y="69" textAnchor="middle" fontSize="9" fill="#666B75">
                  {activeHoveredSlice ? formatRupees(activeHoveredSlice.valuePaise) : '100% Share'}
                </text>
              </svg>
              <div style={{ flex: 1, minWidth: 140, display: 'grid', gap: 5 }}>
                {donutSlices.map((sl) => {
                  const isHov = hoveredSlice === sl.label;
                  const isDimmed = hoveredSlice !== null && !isHov;
                  return (
                    <div
                      key={sl.label}
                      tabIndex={0}
                      onMouseEnter={() => setHoveredSlice(sl.label)}
                      onMouseLeave={() => setHoveredSlice(null)}
                      onFocus={() => setHoveredSlice(sl.label)}
                      onBlur={() => setHoveredSlice(null)}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: 8,
                        fontSize: 11.5,
                        padding: '4px 7px',
                        borderRadius: 6,
                        cursor: 'pointer',
                        background: isHov ? 'var(--pos-bg)' : 'transparent',
                        fontWeight: isHov ? 700 : 500,
                        opacity: isDimmed ? 0.42 : 1,
                        transition: isDimmed
                          ? 'opacity 420ms cubic-bezier(0.22, 1, 0.36, 1) 90ms, background 360ms ease 40ms'
                          : 'opacity 380ms cubic-bezier(0.22, 1, 0.36, 1) 40ms, background 360ms ease 40ms',
                        outline: 'none',
                      }}
                    >
                      <span style={{ display: 'flex', alignItems: 'center', gap: 6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        <span style={{ width: 9, height: 9, borderRadius: 99, background: sl.color, flexShrink: 0 }} />
                        {sl.label}
                      </span>
                      <span className="tabular" style={{ fontWeight: 700, flexShrink: 0 }}>
                        {isHov ? `${formatRupees(sl.valuePaise)} • ` : ''}
                        {sl.pct.toFixed(1)}%
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="card" style={{ padding: '14px 16px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
          <strong style={{ fontSize: 14 }}>SKU Demand Ledger ({sortedDemand.length})</strong>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: 11.5, color: 'var(--pos-muted)', fontWeight: 600 }}>Sort by:</span>
            {(['value', 'orders', 'volume'] as const).map((key) => (
              <button
                key={key}
                type="button"
                className={sortBy === key ? 'btn btn-primary' : 'btn btn-outline'}
                style={{ padding: '4px 10px', fontSize: 11.5 }}
                onClick={() => setSortBy(key)}
              >
                {key === 'value' ? 'Value' : key === 'orders' ? 'Orders' : 'Volume'}
              </button>
            ))}
          </div>
        </div>

        {sortedDemand.length === 0 ? (
          <p style={{ color: 'var(--pos-muted)', fontSize: 13 }}>No demand data yet.</p>
        ) : (
          <div style={{ overflowX: 'auto' }}>
            <table>
              <thead>
                <tr>
                  <th>SKU</th>
                  <th>Product</th>
                  <th style={{ textAlign: 'right' }}>Orders</th>
                  <th>Sales Units</th>
                  <th style={{ textAlign: 'right' }}>Base Volume</th>
                  <th>Share</th>
                  <th style={{ textAlign: 'right' }}>Total Value</th>
                </tr>
              </thead>
              <tbody>
                {sortedDemand.map((d: any) => {
                  const rowSharePct =
                    totalValuePaise > 0 ? ((d.totalValuePaise || 0) / totalValuePaise) * 100 : 0;
                  return (
                    <tr
                      key={d.productId}
                      className="clickable-row"
                      onClick={() => setSelectedSku({ ...d, sharePct: rowSharePct })}
                    >
                      <td style={{ fontWeight: 700 }}>{d.sku}</td>
                      <td style={{ fontWeight: 600 }}>{d.productName}</td>
                      <td className="num-col" style={{ textAlign: 'right' }}>{d.orderCount}</td>
                      <td>{pluralizeSalesUnit(d.totalQty, d.salesUnit)}</td>
                      <td className="num-col" style={{ textAlign: 'right' }}>
                        {formatBaseQty(d.totalBaseQtyMillis, d.baseUnit)}
                      </td>
                      <td>
                        <span className="pill badge-packed tabular">{rowSharePct.toFixed(1)}%</span>
                      </td>
                      <td className="num-col" style={{ textAlign: 'right', fontWeight: 700 }}>
                        {formatRupees(d.totalValuePaise)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {selectedSku && (
        <DetailModal
          open={Boolean(selectedSku)}
          onClose={() => setSelectedSku(null)}
          title={selectedSku.productName}
          subtitle={`Category: ${inferReportCategory(selectedSku)}`}
          metaLine={`SKU: ${selectedSku.sku}`}
          badgeText={`${Number(selectedSku.sharePct || 0).toFixed(1)}% of Hub Demand`}
          badgeClassName="pill badge-packed"
          icon={<BarChart3 size={20} />}
          kpis={[
            { label: 'ORDERS', value: String(selectedSku.orderCount ?? 0) },
            { label: 'SALES UNITS', value: pluralizeSalesUnit(selectedSku.totalQty, selectedSku.salesUnit) },
            { label: 'BASE VOLUME', value: formatBaseQty(selectedSku.totalBaseQtyMillis, selectedSku.baseUnit) },
            { label: 'TOTAL VALUE', value: formatRupees(selectedSku.totalValuePaise), valueColor: 'var(--pos-sage)' },
          ]}
        >
          <div className="card" style={{ padding: '16px 18px' }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--pos-navy)', marginBottom: 10 }}>
              SKU Demand Summary
            </div>
            <div className="profile-info-grid">
              <div>
                <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--pos-muted)' }}>SKU CODE</div>
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>{selectedSku.sku}</div>
              </div>
              <div>
                <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--pos-muted)' }}>SHARE OF HUB DEMAND</div>
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>{Number(selectedSku.sharePct || 0).toFixed(1)}%</div>
              </div>
              <div>
                <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--pos-muted)' }}>CATEGORY</div>
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>{inferReportCategory(selectedSku)}</div>
              </div>
            </div>
          </div>
        </DetailModal>
      )}
    </div>
  );
}

function getGodownAuditPillClass(tone: AuditTone): string {
  if (tone === 'sage') return 'pill pill-accepted';
  if (tone === 'terracotta') return 'pill pill-rejected';
  if (tone === 'amber') return 'pill pill-pending';
  return 'pill';
}

function getGodownAuditPillStyle(tone: AuditTone): React.CSSProperties | undefined {
  if (tone === 'teal') return { background: '#dde7df', color: '#2c4333' };
  if (tone === 'neutral') return { background: '#e3e9df', color: '#4a5a4f' };
  return undefined;
}

export function AuditLogsPage({ token, refreshSignal }: { token: string; refreshSignal: number }) {
  const [logs, setLogs] = useState<any[]>([]);
  const [selectedLog, setSelectedLog] = useState<any | null>(null);

  useEffect(() => {
    adminApi.getAuditLogs(token).then((r) => setLogs(r.logs));
  }, [token, refreshSignal]);

  const selectedMeta = selectedLog
    ? {
        act: formatActionLabel(selectedLog.action),
        ts: formatAuditTimestamp(selectedLog.createdAt),
        det: formatAuditDetails(selectedLog.action, selectedLog.details),
      }
    : null;

  return (
    <div>
      <h1 style={{ fontSize: 22, fontWeight: 800, marginBottom: 14 }}>Godown Audit Logs</h1>
      <div className="card table-wrap">
        {logs.length === 0 ? (
          <p style={{ fontSize: 13, color: 'var(--muted)' }}>No audit events recorded for this godown yet.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>Actor</th>
                <th>Action</th>
                <th>Entity</th>
                <th>Summary</th>
                <th style={{ textAlign: 'right' }}>Raw</th>
              </tr>
            </thead>
            <tbody>
              {logs.map((l) => {
                const act = formatActionLabel(l.action);
                const ts = formatAuditTimestamp(l.createdAt);
                const det = formatAuditDetails(l.action, l.details);
                return (
                  <tr key={l.id} className="clickable-row" onClick={() => setSelectedLog(l)}>
                    <td style={{ fontSize: 12, color: 'var(--muted)', whiteSpace: 'nowrap' }} title={ts.full}>
                      {ts.short}
                    </td>
                    <td style={{ fontWeight: 700 }}>{l.actorName}</td>
                    <td>
                      <span className={getGodownAuditPillClass(act.tone)} style={getGodownAuditPillStyle(act.tone)}>
                        {act.label}
                      </span>
                    </td>
                    <td style={{ fontSize: 12, color: 'var(--muted)' }}>{formatEntityLabel(l.entityType)}</td>
                    <td style={{ fontSize: 12.5, maxWidth: 360 }}>
                      <span>{det.summary}</span>
                      {det.entityRef && (
                        <span
                          style={{
                            marginLeft: 8,
                            display: 'inline-block',
                            padding: '2px 7px',
                            borderRadius: 6,
                            background: 'rgba(75, 107, 136, 0.14)',
                            color: 'var(--pos-steel)',
                            fontSize: 11,
                            fontWeight: 700,
                          }}
                        >
                          {det.entityRef}
                        </span>
                      )}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <button
                        type="button"
                        className="btn btn-outline"
                        style={{ padding: '4px 9px', fontSize: 11 }}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedLog(l);
                        }}
                      >
                        Details
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {selectedLog && selectedMeta && (
        <DetailModal
          open={Boolean(selectedLog)}
          onClose={() => setSelectedLog(null)}
          title={selectedMeta.act.label}
          subtitle={selectedMeta.det.summary}
          metaLine={selectedMeta.det.entityRef ? `Ref: ${selectedMeta.det.entityRef}` : undefined}
          badgeText={formatEntityLabel(selectedLog.entityType)}
          badgeClassName={getGodownAuditPillClass(selectedMeta.act.tone)}
          icon={<ShieldCheck size={20} />}
          kpis={[
            { label: 'ACTOR', value: selectedLog.actorName || '—' },
            { label: 'ACTION', value: selectedMeta.act.label },
            { label: 'ENTITY', value: formatEntityLabel(selectedLog.entityType) },
            { label: 'TIMESTAMP', value: selectedMeta.ts.short },
          ]}
        >
          <div className="card" style={{ padding: '16px 18px' }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--pos-navy)', marginBottom: 8 }}>
              Event Payload
            </div>
            <pre
              style={{
                margin: 0,
                fontSize: 12,
                color: 'var(--pos-charcoal)',
                background: 'var(--pos-bg)',
                border: '1px solid var(--pos-border)',
                borderRadius: 10,
                padding: 12,
                whiteSpace: 'pre-wrap',
                wordBreak: 'break-word',
              }}
            >
              {selectedMeta.det.prettyRaw || selectedMeta.det.summary}
            </pre>
          </div>
        </DetailModal>
      )}
    </div>
  );
}
