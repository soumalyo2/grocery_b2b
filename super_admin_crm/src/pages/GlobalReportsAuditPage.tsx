import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Copy, FileText, MessageSquare, Search, Shield, Truck, Upload } from 'lucide-react';
import { crmApi, exportRowsToCsv } from '../services/api';
import {
  AUDIT_ACTION_OPTIONS,
  AuditTone,
  formatActionLabel,
  formatAuditDetails,
  formatIstDateTime,
  formatRoleLabel,
} from '../../../shared/utils/auditFormatter';
import { ModalCard } from '../components/ModalCard';
import { TablePagination } from '../components/TablePagination';
import { KpiCard, ZoneHeader } from '../components/FourZoneUI';
import {
  COMPLAINT_STATUS_META,
  fmtDateIn,
  fmtDateTimeTwoLine,
  fmtInrPaise,
  stripNameSuffix,
} from '../utils/formatters';

function calcDeliveryPreview(
  weightKg: number,
  subtotalRs: number,
  baseKg: number,
  baseRs: number,
  slabKg: number,
  slabRs: number,
  minRs: number,
  freeRs: number | null,
  active: boolean
): number {
  if (!active) return 0;
  if (freeRs !== null && subtotalRs >= freeRs) return 0;
  const extraKg = Math.max(0, weightKg - baseKg);
  const slabs = slabKg > 0 ? Math.ceil(extraKg / slabKg) : 0;
  return Math.max(minRs, baseRs + slabs * slabRs);
}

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
  const [auditReason, setAuditReason] = useState('');
  const [formErr, setFormErr] = useState<string | null>(null);

  const load = useCallback(() => {
    crmApi.getDeliveryRules(token).then((r) => setRules(r.rules || []));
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
    setAuditReason('');
    setFormErr(null);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setFormErr(null);
    const slabKgNum = Number(slabWeightKg);
    const baseRsNum = Number(baseChargeRs);
    const minRsNum = Number(minChargeRs);
    if (!(slabKgNum > 0)) {
      setFormErr('Additional Slab Weight must be greater than 0 kg.');
      return;
    }
    if (minRsNum < baseRsNum) {
      setFormErr('Minimum Charge must be greater than or equal to Base Charge (otherwise it is unreachable).');
      return;
    }
    if (auditReason.trim().length < 3) {
      setFormErr('Audit reason is required (min 3 characters).');
      return;
    }

    await crmApi.updateDeliveryRule(token, editing.locationId, {
      baseWeightGrams: Math.round(Number(baseWeightKg) * 1000),
      baseChargePaise: Math.round(baseRsNum * 100),
      additionalSlabGrams: Math.round(slabKgNum * 1000),
      additionalSlabChargePaise: Math.round(Number(slabChargeRs) * 100),
      minChargePaise: Math.round(minRsNum * 100),
      freeDeliveryThresholdPaise: freeThresholdRs.trim() ? Math.round(Number(freeThresholdRs) * 100) : null,
      isActive,
      reason: auditReason.trim(),
    });
    setEditing(null);
    load();
  };

  const preview50 = calcDeliveryPreview(
    50,
    5000,
    Number(baseWeightKg || 0),
    Number(baseChargeRs || 0),
    Number(slabWeightKg || 1),
    Number(slabChargeRs || 0),
    Number(minChargeRs || 0),
    freeThresholdRs.trim() ? Number(freeThresholdRs) : null,
    isActive
  );
  const preview130 = calcDeliveryPreview(
    130,
    12000,
    Number(baseWeightKg || 0),
    Number(baseChargeRs || 0),
    Number(slabWeightKg || 1),
    Number(slabChargeRs || 0),
    Number(minChargeRs || 0),
    freeThresholdRs.trim() ? Number(freeThresholdRs) : null,
    isActive
  );

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <ZoneHeader
        icon={Truck}
        title="Delivery Charge Configuration"
        subtitle="Auto-calculated weight slabs for Customer App bookings (Create Order allows manual delivery charge entry)."
      />

      <div className="table-card">
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Godown</th>
                <th>Base Slab</th>
                <th>Additional Slab (Ceil)</th>
                <th className="num-col">Min Charge</th>
                <th className="num-col">Free Threshold</th>
                <th>Status</th>
                <th className="num-col">Action</th>
              </tr>
            </thead>
            <tbody>
              {rules.map((r) => (
                <tr key={r.id}>
                  <td style={{ fontWeight: 700 }}>{r.locationName}</td>
                  <td className="tabular">{fmtInrPaise(r.baseChargePaise)} up to {r.baseWeightGrams / 1000} kg</td>
                  <td className="tabular">+{fmtInrPaise(r.additionalSlabChargePaise)} / {r.additionalSlabGrams / 1000} kg</td>
                  <td className="num-col">{fmtInrPaise(r.minChargePaise)}</td>
                  <td className="num-col">{r.freeDeliveryThresholdPaise ? fmtInrPaise(r.freeDeliveryThresholdPaise) : 'None'}</td>
                  <td>
                    <span className={`pill ${r.isActive ? 'badge-active' : 'badge-due'}`}>
                      {r.isActive ? 'Active' : 'Disabled'}
                    </span>
                  </td>
                  <td className="num-col">
                    <button type="button" className="btn btn-primary" onClick={() => openEdit(r)}>
                      Edit Rule
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <ModalCard
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        size="md"
        title={`Edit Delivery Rule — ${editing?.locationName || ''}`}
        subtitle="Applies automatically to Customer App checkouts (rounded up per additional slab)."
        footerRight={
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-outline" onClick={() => setEditing(null)}>Cancel</button>
            <button type="submit" form="delivery-rule-form" className="btn btn-primary">Save Rule</button>
          </div>
        }
      >
        <form id="delivery-rule-form" onSubmit={save} noValidate style={{ display: 'grid', gap: 12 }}>
          {formErr && <div className="field-error">{formErr}</div>}

          <div className="modal-section-card" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Base Weight Slab (kg)</label>
              <input className="input tabular" type="number" min="0" value={baseWeightKg} onChange={(e) => setBaseWeightKg(e.target.value)} required />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Base Delivery Charge (₹)</label>
              <input className="input tabular" type="number" min="0" value={baseChargeRs} onChange={(e) => setBaseChargeRs(e.target.value)} required />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Additional Slab Weight (kg) *</label>
              <input className="input tabular" type="number" min="1" value={slabWeightKg} onChange={(e) => setSlabWeightKg(e.target.value)} required />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Additional Slab Charge (₹)</label>
              <input className="input tabular" type="number" min="0" value={slabChargeRs} onChange={(e) => setSlabChargeRs(e.target.value)} required />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Minimum Delivery Charge (₹)</label>
              <input className="input tabular" type="number" min="0" value={minChargeRs} onChange={(e) => setMinChargeRs(e.target.value)} required />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Free Delivery Threshold (₹, blank for none)</label>
              <input className="input tabular" type="number" min="0" value={freeThresholdRs} onChange={(e) => setFreeThresholdRs(e.target.value)} />
            </div>
          </div>

          <div className="pill badge-packed tabular" style={{ justifyContent: 'center', padding: '7px 12px' }}>
            Preview: 50 kg → ₹{preview50.toLocaleString('en-IN')} · 130 kg → ₹{preview130.toLocaleString('en-IN')}
            {freeThresholdRs.trim() ? ` · ≥ ₹${Number(freeThresholdRs).toLocaleString('en-IN')} → Free` : ''}
          </div>

          <div>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}>
              <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
              <span>Rule Active (unchecking falls back to ₹0 delivery charge)</span>
            </label>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Audit Reason *</label>
            <input
              className="input"
              placeholder="e.g., Fuel surcharge revision"
              value={auditReason}
              onChange={(e) => setAuditReason(e.target.value)}
            />
          </div>
        </form>
      </ModalCard>
    </div>
  );
}

function crmComplaintCategoryLabel(cat: string): string {
  if (cat === 'SHORTAGE') return 'Shortage';
  if (cat === 'DAMAGED_GOODS') return 'Damaged Goods';
  if (cat === 'INCORRECT_ITEMS') return 'Incorrect Items';
  return 'Other';
}

export function ComplaintsOversightPage({
  token,
  refreshSignal,
  locationFilter = '',
}: {
  token: string;
  refreshSignal: number;
  locationFilter?: string;
}) {
  const [complaints, setComplaints] = useState<any[]>([]);
  const [localLocationId, setLocalLocationId] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [escalatedOnly, setEscalatedOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(15);

  const [selected, setSelected] = useState<any | null>(null);
  const [replyText, setReplyText] = useState('');
  const [statusNote, setStatusNote] = useState('');
  const [sending, setSending] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const effectiveLoc = locationFilter || localLocationId;

  const load = useCallback(() => {
    crmApi
      .getComplaints(token, {
        locationId: effectiveLoc || undefined,
        status: statusFilter || undefined,
        search: search || undefined,
        escalatedOnly,
      })
      .then((r) => {
        setComplaints(r.complaints || []);
        if (selected) {
          const upd = (r.complaints || []).find((c: any) => c.id === selected.id);
          if (upd) setSelected(upd);
        }
      });
  }, [token, effectiveLoc, statusFilter, search, escalatedOnly]);

  useEffect(() => {
    load();
  }, [load, refreshSignal]);

  useEffect(() => {
    setPage(1);
  }, [effectiveLoc, statusFilter, search, escalatedOnly]);

  const updateStatus = async (c: any, nextStatus: string, defaultNote: string) => {
    setErr(null);
    const note = statusNote.trim() || defaultNote;
    try {
      const res = await crmApi.updateComplaint(token, c.id, nextStatus, note);
      setStatusNote('');
      if (selected?.id === c.id) setSelected(res.complaint);
      load();
    } catch (e: any) {
      setErr(e.message || 'Failed to update complaint status');
    }
  };

  const handleSendReply = async () => {
    if (!selected || !replyText.trim()) return;
    setSending(true);
    setErr(null);
    try {
      const res = await crmApi.sendComplaintMessage(token, selected.id, replyText.trim());
      setReplyText('');
      setSelected(res.complaint);
      load();
    } catch (e: any) {
      setErr(e.message || 'Failed to send reply');
    } finally {
      setSending(false);
    }
  };

  const paged = useMemo(() => complaints.slice((page - 1) * limit, page * limit), [complaints, page, limit]);
  const openCnt = complaints.filter((c) => c.status === 'OPEN').length;
  const reviewCnt = complaints.filter((c) => c.status === 'IN_REVIEW').length;
  const escCnt = complaints.filter((c) => c.status === 'ESCALATED').length;
  const resCnt = complaints.filter((c) => c.status === 'RESOLVED').length;

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <ZoneHeader
        icon={MessageSquare}
        title="Global Complaints Oversight"
        subtitle="Track buyer shortage, damage, and billing tickets across all godowns."
        actions={
          <button
            type="button"
            className="btn btn-outline"
            onClick={() =>
              exportRowsToCsv(
                'global-complaints.csv',
                ['Ticket ID', 'Booking #', 'Godown', 'Customer', 'Category', 'Status', 'Updated'],
                complaints.map((c) => [
                  c.ticketNo || c.id.slice(0, 8),
                  c.bookingNumber,
                  c.locationName,
                  c.customerName,
                  crmComplaintCategoryLabel(c.category),
                  COMPLAINT_STATUS_META[c.status]?.label || c.status,
                  fmtDateIn(c.updatedAt || c.createdAt),
                ])
              )
            }
          >
            <Upload size={15} /> Export CSV
          </button>
        }
      />

      <div className="kpi-grid-4">
        <KpiCard label="Open" value={openCnt} icon={MessageSquare} valueColor="var(--pos-due)" sublabel="New buyer tickets" />
        <KpiCard label="In Review" value={reviewCnt} icon={MessageSquare} valueColor="var(--pos-ochre)" sublabel="Under investigation" />
        <KpiCard label="Escalated" value={escCnt} icon={MessageSquare} valueColor="var(--pos-due)" sublabel="Needs Super Admin action" />
        <KpiCard label="Resolved" value={resCnt} icon={MessageSquare} valueColor="var(--pos-sage)" sublabel="Closed tickets" />
      </div>

      <div className="card" style={{ padding: '12px 14px', display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ position: 'relative', flex: '1 1 220px' }}>
          <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--pos-muted)' }} />
          <input
            className="input"
            style={{ paddingLeft: 32 }}
            placeholder="Search ticket, booking #, customer, or issue..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        {!locationFilter && (
          <select className="select" style={{ width: 'auto', minWidth: 165 }} value={localLocationId} onChange={(e) => setLocalLocationId(e.target.value)}>
            <option value="">All Godowns</option>
            <option value="loc_kolkata">Kolkata Central</option>
            <option value="loc_howrah">Howrah Hub</option>
            <option value="loc_n24p">North 24 Parganas</option>
          </select>
        )}
        <select className="select" style={{ width: 'auto', minWidth: 150 }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">All Statuses</option>
          <option value="OPEN">Open</option>
          <option value="IN_REVIEW">In Review</option>
          <option value="ESCALATED">Escalated</option>
          <option value="RESOLVED">Resolved</option>
        </select>
        <button
          type="button"
          className={`btn ${escalatedOnly ? 'btn-danger' : 'btn-outline'}`}
          onClick={() => setEscalatedOnly((v) => !v)}
        >
          {escalatedOnly ? 'Escalated Only ✓' : 'Escalated Only'}
        </button>
      </div>

      <div className="table-card">
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Ticket ID</th>
                <th>Booking #</th>
                <th>Godown</th>
                <th>Customer</th>
                <th>Category</th>
                <th>Latest Note</th>
                <th>Updated</th>
                <th>Status</th>
                <th className="num-col">Action</th>
              </tr>
            </thead>
            <tbody>
              {paged.map((c) => {
                const meta = COMPLAINT_STATUS_META[c.status] || { label: c.status, badgeClass: 'badge-muted' };
                const latestMsg =
                  c.status === 'RESOLVED' && c.resolutionNotes
                    ? c.resolutionNotes
                    : c.latestAdminResponse || c.description;
                return (
                  <tr key={c.id}>
                    <td className="mono-id" style={{ fontWeight: 700 }}>{c.ticketNo || `CMP-${String(c.id).slice(0, 8)}`}</td>
                    <td className="mono-id">{c.bookingNumber}</td>
                    <td>{c.locationName}</td>
                    <td style={{ fontWeight: 600 }}>{c.customerName}</td>
                    <td>{crmComplaintCategoryLabel(c.category)}</td>
                    <td style={{ maxWidth: 260, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={latestMsg}>
                      {latestMsg}
                    </td>
                    <td className="tabular" style={{ fontSize: 12, color: 'var(--pos-muted)' }}>{fmtDateIn(c.updatedAt || c.createdAt)}</td>
                    <td><span className={`pill ${meta.badgeClass}`}>{meta.label}</span></td>
                    <td className="num-col">
                      <button type="button" className="btn btn-outline" onClick={() => { setErr(null); setSelected(c); }}>
                        Thread ({c.messages?.length || 1})
                      </button>
                    </td>
                  </tr>
                );
              })}
              {paged.length === 0 && (
                <tr>
                  <td colSpan={9} style={{ textAlign: 'center', padding: 32, color: 'var(--pos-muted)' }}>
                    No complaints match your filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <TablePagination total={complaints.length} page={page} limit={limit} onPageChange={setPage} onLimitChange={setLimit} itemLabel="complaints" />
      </div>

      {/* Complaint Thread ModalCard */}
      <ModalCard
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        size="lg"
        title={selected ? `Complaint · ${selected.ticketNo || selected.bookingNumber}` : 'Complaint'}
        codeBadge={selected?.bookingNumber}
        subtitle={
          selected
            ? `${selected.locationName} · ${selected.customerName} · ${crmComplaintCategoryLabel(selected.category)}`
            : undefined
        }
        statusPill={
          selected ? (
            <span className={`pill ${(COMPLAINT_STATUS_META[selected.status] || { badgeClass: 'badge-muted' }).badgeClass}`}>
              {(COMPLAINT_STATUS_META[selected.status] || { label: selected.status }).label}
            </span>
          ) : undefined
        }
        footerRight={
          <button type="button" className="btn btn-outline" onClick={() => setSelected(null)}>
            Close
          </button>
        }
      >
        {selected && (
          <div style={{ display: 'grid', gap: 12 }}>
            {err && <div className="field-error">{err}</div>}

            <div className="modal-section-card" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center' }}>
              <input
                className="input"
                style={{ flex: '1 1 220px' }}
                placeholder="Resolution / status note..."
                value={statusNote}
                onChange={(e) => setStatusNote(e.target.value)}
              />
              {selected.status !== 'IN_REVIEW' && selected.status !== 'RESOLVED' && (
                <button type="button" className="btn btn-outline" onClick={() => void updateStatus(selected, 'IN_REVIEW', 'Under review by Super Admin')}>
                  Mark In Review
                </button>
              )}
              {selected.status === 'RESOLVED' ? (
                <button type="button" className="btn btn-outline" onClick={() => void updateStatus(selected, 'OPEN', 'Reopened by Super Admin')}>
                  Reopen Ticket
                </button>
              ) : (
                <button type="button" className="btn btn-primary" onClick={() => void updateStatus(selected, 'RESOLVED', 'Resolved by Super Admin')}>
                  Mark Resolved
                </button>
              )}
            </div>

            <div className="modal-section-card" style={{ maxHeight: 320, overflowY: 'auto', display: 'flex', flexDirection: 'column', gap: 8 }}>
              {(selected.messages || []).map((m: any) => {
                const isCust = m.senderRole === 'CUSTOMER';
                const statusMeta = m.statusChangeTo ? COMPLAINT_STATUS_META[m.statusChangeTo] : null;
                return (
                  <div
                    key={m.id}
                    style={{
                      alignSelf: isCust ? 'flex-start' : 'flex-end',
                      maxWidth: '85%',
                      background: isCust ? 'var(--ochre-soft)' : 'var(--sage-soft)',
                      borderRadius: 10,
                      padding: '9px 12px',
                      fontSize: 12.5,
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: 11, marginBottom: 3, color: 'var(--pos-muted)' }}>
                      {stripNameSuffix(m.senderName)} ({isCust ? 'Customer' : m.senderRole === 'SUPER_ADMIN' ? 'Super Admin' : 'Hub Admin'}) ·{' '}
                      {formatIstDateTime(m.createdAt)}
                    </div>
                    <div>{m.message}</div>
                    {statusMeta && (
                      <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--pos-steel)', marginTop: 4 }}>
                        Status → {statusMeta.label}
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
                onKeyDown={(e) => {
                  if (e.key === 'Enter') void handleSendReply();
                }}
              />
              <button type="button" className="btn btn-primary" disabled={sending || !replyText.trim()} onClick={() => void handleSendReply()}>
                {sending ? 'Sending...' : 'Send Reply'}
              </button>
            </div>
          </div>
        )}
      </ModalCard>
    </div>
  );
}

function getAuditPillClass(tone: AuditTone): string {
  if (tone === 'sage') return 'pill badge-active';
  if (tone === 'terracotta') return 'pill badge-due';
  if (tone === 'amber') return 'pill badge-preparing';
  if (tone === 'teal') return 'pill badge-packed';
  return 'pill badge-muted';
}

export function GlobalAuditLogsPage({
  token,
  refreshSignal,
  locationFilter = '',
}: {
  token: string;
  refreshSignal: number;
  locationFilter?: string;
}) {
  const [logs, setLogs] = useState<any[]>([]);
  const [localLocationId, setLocalLocationId] = useState('');
  const [action, setAction] = useState('');
  const [roleFilter, setRoleFilter] = useState('');
  const [search, setSearch] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(15);

  const [inspectLog, setInspectLog] = useState<any | null>(null);
  const [inspectTab, setInspectTab] = useState<'DIFF' | 'JSON'>('DIFF');
  const [copiedJson, setCopiedJson] = useState(false);

  const effectiveLoc = locationFilter || localLocationId;

  useEffect(() => {
    crmApi.getAuditLogs(token, { locationId: effectiveLoc, action }).then((r) => setLogs(r.logs || []));
  }, [token, effectiveLoc, action, refreshSignal]);

  useEffect(() => {
    setPage(1);
  }, [effectiveLoc, action, roleFilter, search, dateFrom, dateTo]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return logs.filter((l) => {
      if (roleFilter && l.actorRole !== roleFilter) return false;
      const day = String(l.createdAt || '').slice(0, 10);
      if (dateFrom && day < dateFrom) return false;
      if (dateTo && day > dateTo) return false;
      if (q) {
        const det = formatAuditDetails(l.action, l.details);
        const hay = `${l.actorName} ${l.action} ${det.summary} ${det.entityRef || ''} ${l.entityId || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [logs, roleFilter, search, dateFrom, dateTo]);

  const paged = useMemo(() => filtered.slice((page - 1) * limit, page * limit), [filtered, page, limit]);

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <ZoneHeader
        icon={Shield}
        title="Global Audit Logs"
        subtitle="Read-only activity trail across all hubs, orders, stock, and governance actions."
        actions={
          <button
            type="button"
            className="btn btn-outline"
            onClick={() =>
              exportRowsToCsv(
                'global-audit-logs.csv',
                ['Timestamp (IST)', 'Actor', 'Role', 'Godown', 'Action', 'Summary'],
                filtered.map((l) => {
                  const dt = fmtDateTimeTwoLine(l.createdAt, true);
                  const det = formatAuditDetails(l.action, l.details);
                  return [
                    `${dt.date} ${dt.time}`,
                    stripNameSuffix(l.actorName),
                    formatRoleLabel(l.actorRole),
                    l.locationName || 'Global',
                    formatActionLabel(l.action).label,
                    det.summary,
                  ];
                })
              )
            }
          >
            <Upload size={15} /> Export CSV
          </button>
        }
      />

      <div className="card" style={{ padding: '12px 14px', display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ position: 'relative', flex: '1 1 210px' }}>
          <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--pos-muted)' }} />
          <input
            className="input"
            style={{ paddingLeft: 32 }}
            placeholder="Search entity code, actor, or summary..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        {!locationFilter && (
          <select className="select" style={{ width: 'auto', minWidth: 155 }} value={localLocationId} onChange={(e) => setLocalLocationId(e.target.value)}>
            <option value="">All Godowns</option>
            <option value="loc_kolkata">Kolkata Central</option>
            <option value="loc_howrah">Howrah Hub</option>
            <option value="loc_n24p">North 24 Parganas</option>
          </select>
        )}
        <select className="select" style={{ width: 'auto', minWidth: 145 }} value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
          <option value="">All Roles</option>
          <option value="SUPER_ADMIN">Super Admin</option>
          <option value="LOCATION_ADMIN">Hub Admin</option>
          <option value="GODOWN_STAFF">Godown Staff</option>
          <option value="STAFF">Counter Staff</option>
        </select>
        <select className="select" style={{ width: 'auto', minWidth: 195 }} value={action} onChange={(e) => setAction(e.target.value)}>
          {AUDIT_ACTION_OPTIONS.map((opt) => (
            <option key={opt.value || 'ALL'} value={opt.value}>
              {opt.label}
            </option>
          ))}
        </select>
        <input type="date" className="input" style={{ width: 'auto' }} value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
        <input type="date" className="input" style={{ width: 'auto' }} value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
      </div>

      <div className="table-card">
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Timestamp</th>
                <th>Actor</th>
                <th>Role</th>
                <th>Godown</th>
                <th>Action</th>
                <th>Summary</th>
                <th className="num-col">Details</th>
              </tr>
            </thead>
            <tbody>
              {paged.map((l) => {
                const act = formatActionLabel(l.action);
                const dt = fmtDateTimeTwoLine(l.createdAt, true);
                const det = formatAuditDetails(l.action, l.details);
                return (
                  <tr key={l.id}>
                    <td style={{ whiteSpace: 'nowrap' }}>
                      <div className="tabular" style={{ fontSize: 12, fontWeight: 600 }}>{dt.date}</div>
                      <div className="tabular" style={{ fontSize: 10.5, color: 'var(--pos-muted)' }}>{dt.time}</div>
                    </td>
                    <td style={{ fontWeight: 700 }}>{stripNameSuffix(l.actorName)}</td>
                    <td style={{ fontSize: 12, color: 'var(--pos-muted)' }}>{formatRoleLabel(l.actorRole)}</td>
                    <td>{l.locationName || 'Global'}</td>
                    <td>
                      <span className={getAuditPillClass(act.tone)}>{act.label}</span>
                    </td>
                    <td style={{ fontSize: 12.5, maxWidth: 360 }}>
                      <span>{det.summary}</span>
                      {det.entityRef && (
                        <span className="mono-id" style={{ marginLeft: 8, padding: '2px 7px', borderRadius: 6, background: 'var(--bg-inset)', fontSize: 11, fontWeight: 700 }}>
                          {det.entityRef}
                        </span>
                      )}
                    </td>
                    <td className="num-col">
                      <button
                        type="button"
                        className="btn btn-outline"
                        style={{ padding: '4px 10px', fontSize: 11.5 }}
                        onClick={() => {
                          setInspectLog(l);
                          setInspectTab('DIFF');
                          setCopiedJson(false);
                        }}
                      >
                        <FileText size={12} /> Inspect
                      </button>
                    </td>
                  </tr>
                );
              })}
              {paged.length === 0 && (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: 32, color: 'var(--pos-muted)' }}>
                    No audit events match your filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <TablePagination total={filtered.length} page={page} limit={limit} onPageChange={setPage} onLimitChange={setLimit} itemLabel="audit events" />
      </div>

      {/* Audit Log Inspect ModalCard */}
      <ModalCard
        open={Boolean(inspectLog)}
        onClose={() => setInspectLog(null)}
        size="lg"
        title={inspectLog ? formatActionLabel(inspectLog.action).label : 'Audit Event'}
        codeBadge={inspectLog?.entityId?.slice(0, 12)}
        subtitle={
          inspectLog
            ? `${stripNameSuffix(inspectLog.actorName)} (${formatRoleLabel(inspectLog.actorRole)}) · ${inspectLog.locationName || 'Global'} · ${formatIstDateTime(inspectLog.createdAt)}`
            : undefined
        }
        footerRight={
          <button type="button" className="btn btn-outline" onClick={() => setInspectLog(null)}>
            Close
          </button>
        }
      >
        {inspectLog && (
          <div style={{ display: 'grid', gap: 12 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <div style={{ display: 'flex', gap: 6 }}>
                <button type="button" className={`period-pill ${inspectTab === 'DIFF' ? 'active' : ''}`} onClick={() => setInspectTab('DIFF')}>
                  Field Summary
                </button>
                <button type="button" className={`period-pill ${inspectTab === 'JSON' ? 'active' : ''}`} onClick={() => setInspectTab('JSON')}>
                  Raw JSON
                </button>
              </div>
              {inspectTab === 'JSON' && (
                <button
                  type="button"
                  className="btn btn-outline"
                  style={{ fontSize: 11.5 }}
                  onClick={() => {
                    const pretty = formatAuditDetails(inspectLog.action, inspectLog.details).prettyRaw || '{}';
                    void navigator.clipboard?.writeText(pretty);
                    setCopiedJson(true);
                  }}
                >
                  {copiedJson ? <Check size={13} /> : <Copy size={13} />}
                  {copiedJson ? 'Copied' : 'Copy JSON'}
                </button>
              )}
            </div>

            {inspectTab === 'DIFF' ? (
              <div className="modal-section-card" style={{ display: 'grid', gap: 8, fontSize: 13 }}>
                <div><strong>Entity Type:</strong> {inspectLog.entityType}</div>
                <div><strong>Summary:</strong> {formatAuditDetails(inspectLog.action, inspectLog.details).summary}</div>
                {formatAuditDetails(inspectLog.action, inspectLog.details).entityRef && (
                  <div><strong>Target Reference:</strong> <span className="mono-id">{formatAuditDetails(inspectLog.action, inspectLog.details).entityRef}</span></div>
                )}
              </div>
            ) : (
              <div className="modal-section-card">
                <pre className="mono-id" style={{ margin: 0, fontSize: 11.5, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                  {formatAuditDetails(inspectLog.action, inspectLog.details).prettyRaw || '{}'}
                </pre>
              </div>
            )}
          </div>
        )}
      </ModalCard>
    </div>
  );
}
