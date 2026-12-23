import { useCallback, useEffect, useState } from 'react';
import { crmApi, formatRupees } from '../services/api';
import {
  AUDIT_ACTION_OPTIONS,
  AuditTone,
  formatActionLabel,
  formatAuditDetails,
  formatAuditTimestamp,
  formatIstDateTime,
  formatRoleLabel,
} from '../../../shared/utils/auditFormatter';

export function DeliveryRulesPage({ token, refreshSignal }: { token: string; refreshSignal: number }) {
  const [rules, setRules] = useState<any[]>([]);
  const [editing, setEditing] = useState<any | null>(null);
  const [baseWeightKg, setBaseWeightKg] = useState('');
  const [baseChargeRs, setBaseChargeRs] = useState('');
  const [slabWeightKg, setSlabWeightKg] = useState('');
  const [slabChargeRs, setSlabChargeRs] = useState('');
  const [minChargeRs, setMinChargeRs] = useState('');
  const [freeThresholdRs, setFreeThresholdRs] = useState('');
  const [isActive, setIsActive] = useState(true);

  const load = useCallback(() => {
    crmApi.getDeliveryRules(token).then((r) => setRules(r.rules));
  }, [token]);

  useEffect(() => {
    load();
  }, [load, refreshSignal]);

  const openEdit = (r: any) => {
    setEditing(r);
    setBaseWeightKg(String(r.baseWeightGrams / 1000));
    setBaseChargeRs(String(r.baseChargePaise / 100));
    setSlabWeightKg(String(r.additionalSlabGrams / 1000));
    setSlabChargeRs(String(r.additionalSlabChargePaise / 100));
    setMinChargeRs(String(r.minChargePaise / 100));
    setFreeThresholdRs(r.freeDeliveryThresholdPaise ? String(r.freeDeliveryThresholdPaise / 100) : '');
    setIsActive(r.isActive);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    await crmApi.updateDeliveryRule(token, editing.locationId, {
      baseWeightGrams: Math.round(Number(baseWeightKg) * 1000),
      baseChargePaise: Math.round(Number(baseChargeRs) * 100),
      additionalSlabGrams: Math.round(Number(slabWeightKg) * 1000),
      additionalSlabChargePaise: Math.round(Number(slabChargeRs) * 100),
      minChargePaise: Math.round(Number(minChargeRs) * 100),
      freeDeliveryThresholdPaise: freeThresholdRs.trim() ? Math.round(Number(freeThresholdRs) * 100) : null,
      isActive,
    });
    setEditing(null);
    load();
  };

  return (
    <div>
      <h1 style={{ fontSize: 22, fontWeight: 800, marginBottom: 14 }}>Delivery Charge Configuration</h1>
      <div className="card table-wrap">
        <table>
          <thead>
            <tr>
              <th>Godown</th>
              <th>Base Slab</th>
              <th>Additional Slab</th>
              <th>Min Charge</th>
              <th>Free Threshold</th>
              <th>Status</th>
              <th>Action</th>
            </tr>
          </thead>
          <tbody>
            {rules.map((r) => (
              <tr key={r.id}>
                <td style={{ fontWeight: 700 }}>{r.locationName}</td>
                <td>{formatRupees(r.baseChargePaise)} up to {r.baseWeightGrams / 1000} kg</td>
                <td>+{formatRupees(r.additionalSlabChargePaise)} / {r.additionalSlabGrams / 1000} kg</td>
                <td>{formatRupees(r.minChargePaise)}</td>
                <td>{r.freeDeliveryThresholdPaise ? formatRupees(r.freeDeliveryThresholdPaise) : 'None'}</td>
                <td><span className={`pill ${r.isActive ? 'pill-accepted' : 'pill-rejected'}`}>{r.isActive ? 'Active' : 'Disabled'}</span></td>
                <td><button className="btn btn-primary" onClick={() => openEdit(r)}>Edit Rule</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editing && (
        <div className="drawer-backdrop" onClick={() => setEditing(null)}>
          <div className="drawer" onClick={(e) => e.stopPropagation()}>
            <h2 style={{ fontSize: 18, fontWeight: 800, marginBottom: 12 }}>Edit Delivery Rule — {editing.locationName}</h2>
            <form onSubmit={save} style={{ display: 'grid', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700 }}>Base Weight Slab (kg)</label>
                <input className="input" style={{ width: '100%' }} type="number" value={baseWeightKg} onChange={(e) => setBaseWeightKg(e.target.value)} required />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700 }}>Base Delivery Charge (₹)</label>
                <input className="input" style={{ width: '100%' }} type="number" value={baseChargeRs} onChange={(e) => setBaseChargeRs(e.target.value)} required />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700 }}>Additional Slab Weight (kg)</label>
                <input className="input" style={{ width: '100%' }} type="number" value={slabWeightKg} onChange={(e) => setSlabWeightKg(e.target.value)} required />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700 }}>Additional Slab Charge (₹)</label>
                <input className="input" style={{ width: '100%' }} type="number" value={slabChargeRs} onChange={(e) => setSlabChargeRs(e.target.value)} required />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700 }}>Minimum Delivery Charge (₹)</label>
                <input className="input" style={{ width: '100%' }} type="number" value={minChargeRs} onChange={(e) => setMinChargeRs(e.target.value)} required />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700 }}>Free Delivery Threshold (₹, blank for none)</label>
                <input className="input" style={{ width: '100%' }} type="number" value={freeThresholdRs} onChange={(e) => setFreeThresholdRs(e.target.value)} />
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13 }}>
                <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
                Rule Active
              </label>
              <div style={{ display: 'flex', gap: 10 }}>
                <button type="submit" className="btn btn-primary">Save Rule</button>
                <button type="button" className="btn btn-outline" onClick={() => setEditing(null)}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}

function crmComplaintStatusBadge(status: string): { label: string; cls: string } {
  if (status === 'RESOLVED') return { label: 'Resolved', cls: 'pill pill-accepted' };
  if (status === 'ESCALATED') return { label: 'Escalated', cls: 'pill pill-rejected' };
  return { label: status === 'IN_REVIEW' ? 'In Review' : 'Open', cls: 'pill pill-pending' };
}

function crmComplaintCategoryLabel(cat: string): string {
  if (cat === 'SHORTAGE') return 'Shortage';
  if (cat === 'DAMAGED_GOODS') return 'Damaged Goods';
  if (cat === 'INCORRECT_ITEMS') return 'Incorrect Items';
  return 'Other';
}

export function ComplaintsOversightPage({ token, refreshSignal }: { token: string; refreshSignal: number }) {
  const [complaints, setComplaints] = useState<any[]>([]);
  const [locationId, setLocationId] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [escalatedOnly, setEscalatedOnly] = useState(false);
  const [selected, setSelected] = useState<any | null>(null);
  const [replyText, setReplyText] = useState('');
  const [sending, setSending] = useState(false);

  const load = useCallback(() => {
    crmApi
      .getComplaints(token, {
        locationId: locationId || undefined,
        status: statusFilter || undefined,
        search: search || undefined,
        escalatedOnly,
      })
      .then((r) => {
        setComplaints(r.complaints);
        if (selected) {
          const upd = r.complaints.find((c: any) => c.id === selected.id);
          if (upd) setSelected(upd);
        }
      });
  }, [token, locationId, statusFilter, search, escalatedOnly]);

  useEffect(() => {
    load();
  }, [load, refreshSignal]);

  const updateStatus = async (c: any, status: string, defaultNote: string) => {
    const notes = window.prompt('Status / resolution notes:', c.resolutionNotes || defaultNote);
    if (!notes) return;
    const res = await crmApi.updateComplaint(token, c.id, status, notes);
    if (selected?.id === c.id) setSelected(res.complaint);
    load();
  };

  const handleSendReply = async () => {
    if (!selected || !replyText.trim()) return;
    setSending(true);
    try {
      const res = await crmApi.sendComplaintMessage(token, selected.id, replyText.trim());
      setReplyText('');
      setSelected(res.complaint);
      load();
    } finally {
      setSending(false);
    }
  };

  return (
    <div>
      <h1 style={{ fontSize: 22, fontWeight: 800, marginBottom: 14 }}>Global Complaints Oversight</h1>
      <div className="toolbar">
        <input
          className="input"
          placeholder="Search booking #, customer, or issue..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ minWidth: 230 }}
        />
        <select className="select" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
          <option value="">All Godowns</option>
          <option value="loc_kolkata">Kolkata Central</option>
          <option value="loc_howrah">Howrah Hub</option>
          <option value="loc_n24p">North 24 Parganas</option>
        </select>
        <select className="select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">All Statuses</option>
          <option value="OPEN">Open</option>
          <option value="IN_REVIEW">In Review</option>
          <option value="ESCALATED">Escalated</option>
          <option value="RESOLVED">Resolved</option>
        </select>
        <button
          type="button"
          className={escalatedOnly ? 'btn btn-danger' : 'btn btn-outline'}
          onClick={() => setEscalatedOnly((v) => !v)}
        >
          {escalatedOnly ? 'Escalated Only ✓' : 'Escalated Only'}
        </button>
      </div>
      <div className="card table-wrap">
        {complaints.length === 0 ? (
          <p style={{ fontSize: 13, color: '#687373' }}>No complaints recorded.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Booking #</th>
                <th>Godown</th>
                <th>Customer</th>
                <th>Category</th>
                <th>Latest Message</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {complaints.map((c) => {
                const st = crmComplaintStatusBadge(c.status);
                return (
                  <tr key={c.id}>
                    <td style={{ fontWeight: 700 }}>{c.bookingNumber}</td>
                    <td>{c.locationName}</td>
                    <td>{c.customerName}</td>
                    <td>{crmComplaintCategoryLabel(c.category)}</td>
                    <td style={{ maxWidth: 300 }}>{c.latestAdminResponse || c.description}</td>
                    <td><span className={st.cls}>{st.label}</span></td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button className="btn btn-primary" onClick={() => setSelected(c)}>
                          Thread ({c.messages?.length || 1})
                        </button>
                        <button className="btn btn-outline" onClick={() => updateStatus(c, 'RESOLVED', 'Reviewed by Super Admin')}>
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
                <div style={{ fontSize: 12, color: '#687373' }}>
                  {selected.locationName} · {selected.customerName} · {crmComplaintCategoryLabel(selected.category)}
                </div>
              </div>
              <button className="btn btn-outline" onClick={() => setSelected(null)}>Close</button>
            </div>

            <div style={{ display: 'flex', gap: 8, marginBottom: 12, flexWrap: 'wrap' }}>
              <span className={crmComplaintStatusBadge(selected.status).cls}>
                {crmComplaintStatusBadge(selected.status).label}
              </span>
              <button className="btn btn-outline" onClick={() => updateStatus(selected, 'IN_REVIEW', 'Under review by Super Admin')}>Mark In Review</button>
              <button className="btn btn-primary" onClick={() => updateStatus(selected, 'RESOLVED', 'Resolved by Super Admin')}>Mark Resolved</button>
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
                      background: isCust ? '#f3e7d3' : '#e1eae4',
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
                      <div style={{ fontSize: 10.5, fontWeight: 700, color: '#3b595c', marginTop: 3 }}>
                        Status → {crmComplaintStatusBadge(m.statusChangeTo).label}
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
                placeholder="Write a reply as Super Admin..."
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

function getAuditPillClass(tone: AuditTone): string {
  if (tone === 'sage') return 'pill pill-accepted';
  if (tone === 'terracotta') return 'pill pill-rejected';
  if (tone === 'amber') return 'pill pill-pending';
  if (tone === 'teal') return 'pill';
  return 'pill';
}

function getAuditPillStyle(tone: AuditTone): React.CSSProperties | undefined {
  if (tone === 'teal') return { background: '#dde7ea', color: '#2c4346' };
  if (tone === 'neutral') return { background: '#e8e0d1', color: '#4a5555' };
  return undefined;
}

export function GlobalAuditLogsPage({ token, refreshSignal }: { token: string; refreshSignal: number }) {
  const [logs, setLogs] = useState<any[]>([]);
  const [locationId, setLocationId] = useState('');
  const [action, setAction] = useState('');
  const [expandedId, setExpandedId] = useState<string | null>(null);

  useEffect(() => {
    crmApi.getAuditLogs(token, { locationId, action }).then((r) => setLogs(r.logs));
  }, [token, locationId, action, refreshSignal]);

  return (
    <div>
      <h1 style={{ fontSize: 22, fontWeight: 800, marginBottom: 14 }}>Global Audit Logs</h1>

      <div className="toolbar">
        <select className="select" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
          <option value="">All Godowns</option>
          <option value="loc_kolkata">Kolkata Central</option>
          <option value="loc_howrah">Howrah Hub</option>
          <option value="loc_n24p">North 24 Parganas</option>
        </select>
        <select className="select" value={action} onChange={(e) => setAction(e.target.value)} style={{ minWidth: 220 }}>
          {AUDIT_ACTION_OPTIONS.map((opt) => (
            <option key={opt.value || 'ALL'} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
      </div>

      <div className="card table-wrap">
        {logs.length === 0 ? (
          <p style={{ fontSize: 13, color: '#687373' }}>No audit events match your filters.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>Actor</th>
                <th>Role</th>
                <th>Godown</th>
                <th>Action</th>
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
                      <td style={{ fontSize: 12, color: '#687373', whiteSpace: 'nowrap' }} title={ts.full}>
                        {ts.short}
                      </td>
                      <td style={{ fontWeight: 700 }}>{l.actorName}</td>
                      <td style={{ fontSize: 12, color: '#4a5555' }}>{formatRoleLabel(l.actorRole)}</td>
                      <td>{l.locationName || 'Global'}</td>
                      <td>
                        <span className={getAuditPillClass(act.tone)} style={getAuditPillStyle(act.tone)}>
                          {act.label}
                        </span>
                      </td>
                      <td style={{ fontSize: 12.5, maxWidth: 360 }}>
                        <span>{det.summary}</span>
                        {det.entityRef && (
                          <span
                            style={{
                              marginLeft: 8,
                              display: 'inline-block',
                              padding: '2px 7px',
                              borderRadius: 6,
                              background: '#e8e0d1',
                              color: '#3b595c',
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
                        <td colSpan={7} style={{ background: '#e8e0d1', padding: 12 }}>
                          <pre
                            style={{
                              margin: 0,
                              fontSize: 11.5,
                              color: '#1f2929',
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
