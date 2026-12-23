import { useCallback, useEffect, useMemo, useState } from 'react';
import { adminApi, formatBaseQty, formatRupees } from '../services/api';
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
        <div className="drawer-backdrop" onClick={() => setSelected(null)}>
          <div className="drawer" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
              <div>
                <h2 style={{ fontSize: 18, fontWeight: 800 }}>Complaint · {selected.bookingNumber}</h2>
                <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                  {selected.customerName} · {complaintCategoryLabel(selected.category)}
                  {selected.affectedQuantity ? ` · ${selected.affectedQuantity}` : ''}
                </div>
              </div>
              <button className="btn btn-outline" onClick={() => setSelected(null)}>Close</button>
            </div>

            <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
              <span className={complaintStatusBadge(selected.status).cls}>
                {complaintStatusBadge(selected.status).label}
              </span>
              <button className="btn btn-outline" onClick={() => updateStatus(selected, 'IN_REVIEW', 'Under review by hub admin')}>Mark In Review</button>
              <button className="btn btn-danger" onClick={() => updateStatus(selected, 'ESCALATED', 'Escalated to Super Admin')}>Escalate</button>
              <button className="btn btn-primary" onClick={() => updateStatus(selected, 'RESOLVED', 'Resolved by Godown Admin')}>Mark Resolved</button>
            </div>

            <div className="card" style={{ maxHeight: 340, overflowY: 'auto', marginBottom: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
              {(selected.messages || []).map((m: any) => {
                const isCust = m.senderRole === 'CUSTOMER';
                return (
                  <div
                    key={m.id}
                    style={{
                      alignSelf: isCust ? 'flex-start' : 'flex-end',
                      maxWidth: '85%',
                      background: isCust ? '#f3efe6' : '#dde7df',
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
                      <div style={{ fontSize: 10.5, fontWeight: 700, color: '#476652', marginTop: 3 }}>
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
        </div>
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

const DONUT_COLORS = ['#5B7F67', '#4E7A5B', '#B8843B', '#7D8F69', '#94A69A'];

export function ReportsPage({ metrics }: { metrics: any }) {
  const [sortBy, setSortBy] = useState<'value' | 'orders' | 'volume'>('value');
  const rawDemand: any[] = metrics?.productDemand || [];

  const sortedDemand = useMemo(() => {
    return [...rawDemand].sort((a, b) => {
      if (sortBy === 'orders') return (b.orderCount || 0) - (a.orderCount || 0);
      if (sortBy === 'volume') return (b.totalBaseQtyMillis || 0) - (a.totalBaseQtyMillis || 0);
      return (b.totalValuePaise || 0) - (a.totalValuePaise || 0);
    });
  }, [rawDemand, sortBy]);

  const totalValuePaise = useMemo(
    () => rawDemand.reduce((s, d) => s + (d.totalValuePaise || 0), 0),
    [rawDemand]
  );
  const totalOrders = useMemo(
    () => rawDemand.reduce((s, d) => s + (d.orderCount || 0), 0),
    [rawDemand]
  );
  const totalKg = useMemo(
    () =>
      rawDemand
        .filter((d) => d.baseUnit === 'kg')
        .reduce((s, d) => s + (d.totalBaseQtyMillis || 0) / 1000, 0),
    [rawDemand]
  );
  const totalLitres = useMemo(
    () =>
      rawDemand
        .filter((d) => d.baseUnit === 'L')
        .reduce((s, d) => s + (d.totalBaseQtyMillis || 0) / 1000, 0),
    [rawDemand]
  );

  const byValue = useMemo(
    () => [...rawDemand].sort((a, b) => (b.totalValuePaise || 0) - (a.totalValuePaise || 0)),
    [rawDemand]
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

  const handleExportCsv = () => {
    const header = ['SKU', 'Product', 'Orders', 'Sales Units', 'Base Volume', 'Total Value (INR)'];
    const rows = sortedDemand.map((d) => [
      d.sku,
      `"${String(d.productName).replace(/"/g, '""')}"`,
      d.orderCount,
      pluralizeSalesUnit(d.totalQty, d.salesUnit),
      formatBaseQty(d.totalBaseQtyMillis, d.baseUnit),
      ((d.totalValuePaise || 0) / 100).toFixed(2),
    ]);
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

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h1 style={{ fontSize: 21, fontWeight: 800, margin: 0 }}>Godown Demand Report</h1>
          <p style={{ fontSize: 12, color: 'var(--muted)', margin: '2px 0 0' }}>
            SKU-level procurement demand, base volume, and revenue share.
          </p>
        </div>
        <button type="button" className="btn btn-outline" onClick={handleExportCsv} disabled={sortedDemand.length === 0}>
          Export CSV
        </button>
      </div>

      <div className="kpi-grid-4" style={{ gap: 12 }}>
        <div className="kpi-card" style={{ padding: '14px 16px' }}>
          <div className="kpi-label">Total Demand Value</div>
          <div className="kpi-val" style={{ fontSize: 20, marginTop: 6 }}>{formatRupees(totalValuePaise)}</div>
          <div className="kpi-sub" style={{ fontSize: 11 }}>{rawDemand.length} active SKUs</div>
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
          <div className="kpi-sub" style={{ fontSize: 11, color: 'var(--sage)', fontWeight: 700 }}>
            {topSku ? `${topSharePct.toFixed(1)}% of hub demand` : 'No demand yet'}
          </div>
        </div>
      </div>

      {rawDemand.length > 0 && (
        <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1.5fr) minmax(0, 1fr)', gap: 14 }}>
          <div className="card" style={{ padding: '14px 16px' }}>
            <h3 style={{ fontSize: 14, fontWeight: 700, marginBottom: 10 }}>Demand Value by Product</h3>
            <div style={{ display: 'grid', gap: 7 }}>
              {byValue.slice(0, 6).map((d) => {
                const pct = Math.max(4, Math.round(((d.totalValuePaise || 0) / maxBarValue) * 100));
                return (
                  <div key={d.productId} style={{ display: 'grid', gap: 3 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 11.5 }}>
                      <span style={{ fontWeight: 700, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap', maxWidth: '65%' }}>
                        {d.productName}
                      </span>
                      <span style={{ fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                        {formatRupees(d.totalValuePaise)}
                      </span>
                    </div>
                    <div style={{ height: 8, borderRadius: 99, background: '#E3E9DF', overflow: 'hidden' }}>
                      <div style={{ width: `${pct}%`, height: '100%', borderRadius: 99, background: '#5B7F67' }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <div className="card" style={{ padding: '14px 16px' }}>
            <h3 style={{ fontSize: 14, fontWeight: 700, marginBottom: 10 }}>Revenue Share (%)</h3>
            <div style={{ display: 'flex', alignItems: 'center', gap: 14, flexWrap: 'wrap' }}>
              <svg width="116" height="116" viewBox="0 0 116 116">
                <circle cx="58" cy="58" r={radius} fill="none" stroke="#E3E9DF" strokeWidth="15" />
                {donutSlices.map((sl) => {
                  const dashLen = (sl.pct / 100) * circumference;
                  const dashOffset = -cumulativeOffset;
                  cumulativeOffset += dashLen;
                  return (
                    <circle
                      key={sl.label}
                      cx="58"
                      cy="58"
                      r={radius}
                      fill="none"
                      stroke={sl.color}
                      strokeWidth="15"
                      strokeDasharray={`${dashLen} ${circumference - dashLen}`}
                      strokeDashoffset={dashOffset}
                      transform="rotate(-90 58 58)"
                    />
                  );
                })}
                <text x="58" y="55" textAnchor="middle" fontSize="12" fontWeight="800" fill="#1B2B21">
                  {rawDemand.length} SKUs
                </text>
                <text x="58" y="70" textAnchor="middle" fontSize="9.5" fill="#637368">
                  100% Share
                </text>
              </svg>
              <div style={{ flex: 1, minWidth: 130, display: 'grid', gap: 5 }}>
                {donutSlices.map((sl) => (
                  <div key={sl.label} style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8, fontSize: 11 }}>
                    <span style={{ display: 'flex', alignItems: 'center', gap: 6, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      <span style={{ width: 8, height: 8, borderRadius: 99, background: sl.color, flexShrink: 0 }} />
                      {sl.label}
                    </span>
                    <strong style={{ fontVariantNumeric: 'tabular-nums' }}>{sl.pct.toFixed(1)}%</strong>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      <div className="card table-wrap" style={{ padding: '14px 16px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
          <strong style={{ fontSize: 14 }}>SKU Demand Ledger ({sortedDemand.length})</strong>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: 11.5, color: 'var(--muted)', fontWeight: 600 }}>Sort by:</span>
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
          <p style={{ color: 'var(--muted)', fontSize: 13 }}>No demand data yet.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>SKU</th>
                <th>Product</th>
                <th>Orders</th>
                <th>Sales Units</th>
                <th>Base Volume</th>
                <th>Total Value</th>
              </tr>
            </thead>
            <tbody>
              {sortedDemand.map((d: any) => {
                const rowShare = totalValuePaise > 0 ? Math.round(((d.totalValuePaise || 0) / totalValuePaise) * 100) : 0;
                return (
                  <tr key={d.productId}>
                    <td style={{ fontWeight: 700 }}>{d.sku}</td>
                    <td>{d.productName}</td>
                    <td>{d.orderCount}</td>
                    <td>{pluralizeSalesUnit(d.totalQty, d.salesUnit)}</td>
                    <td>{formatBaseQty(d.totalBaseQtyMillis, d.baseUnit)}</td>
                    <td style={{ fontWeight: 700, minWidth: 160 }}>
                      <div>{formatRupees(d.totalValuePaise)}</div>
                      <div style={{ height: 5, borderRadius: 99, background: '#E3E9DF', marginTop: 4, overflow: 'hidden' }}>
                        <div style={{ width: `${Math.max(3, rowShare)}%`, height: '100%', background: '#5B7F67', borderRadius: 99 }} />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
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
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    adminApi.getAuditLogs(token).then((r) => setLogs(r.logs));
  }, [token, refreshSignal]);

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
                const isExpanded = expandedId === l.id;
                return (
                  <>
                    <tr key={l.id}>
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
                              background: '#dde7df',
                              color: '#34543f',
                              fontSize: 11,
                              fontWeight: 700,
                            }}
                          >
                            {det.entityRef}
                          </span>
                        )}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        {det.prettyRaw && (
                          <button
                            type="button"
                            className="btn btn-outline"
                            style={{ padding: '4px 9px', fontSize: 11 }}
                            onClick={() => setExpandedId(isExpanded ? null : l.id)}
                          >
                            {isExpanded ? 'Hide ▴' : 'Details ▾'}
                          </button>
                        )}
                      </td>
                    </tr>
                    {isExpanded && det.prettyRaw && (
                      <tr key={`${l.id}-raw`}>
                        <td colSpan={6} style={{ background: '#e3e9df', padding: 12 }}>
                          <pre
                            style={{
                              margin: 0,
                              fontSize: 11.5,
                              color: '#1b2b21',
                              whiteSpace: 'pre-wrap',
                              wordBreak: 'break-word',
                            }}
                          >
                            {det.prettyRaw}
                          </pre>
                        </td>
                      </tr>
                    )}
                  </>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
