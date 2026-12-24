import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Printer, RotateCcw, Search, ShieldAlert, Truck, UserPlus, X } from 'lucide-react';
import { API_URL, adminApi } from '../services/api';
import { formatUnitQty } from '../utils/unitFormat';
import { ModalCard } from '../components/ModalCard';

export function ReceivingGrnPage({
  token,
  location,
  mode,
  refreshSignal,
  initialAllocationId,
  onDataChanged,
}: {
  token: string;
  location: { id: string; name: string; code: string } | null;
  mode: 'incoming' | 'receiving';
  refreshSignal: number;
  initialAllocationId?: string;
  onDataChanged: () => void;
}) {
  const [allocations, setAllocations] = useState<any[]>([]);
  const [staffList, setStaffList] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<string>('ALL');
  const [page, setPage] = useState(1);
  const pageSize = 15;

  const [selected, setSelected] = useState<any | null>(null);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  // Drawer action state
  const [assignLeadId, setAssignLeadId] = useState('');
  const [assignReason, setAssignReason] = useState('');
  const [adminGood, setAdminGood] = useState('');
  const [adminDamaged, setAdminDamaged] = useState('');
  const [adminWeight, setAdminWeight] = useState('');
  const [overrideReason, setOverrideReason] = useState('');
  const [adminNote, setAdminNote] = useState('');
  const [actionReason, setActionReason] = useState('');
  const [refusalFile, setRefusalFile] = useState<File | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const showToast = (msg: string, type: 'ok' | 'err' = 'ok') => setToast({ type, msg });

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const load = useCallback(async () => {
    try {
      const [aRes, sRes] = await Promise.all([
        adminApi.getAllocations(token),
        adminApi.getStaff(token, { isActive: true }),
      ]);
      const list = aRes.allocations || [];
      setAllocations(list);
      setStaffList(sRes.staff || []);
      if (initialAllocationId) {
        const hit = list.find((a: any) => a.id === initialAllocationId);
        if (hit) setSelected(hit);
      }
    } catch {
      // ignore
    }
  }, [token, initialAllocationId]);

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

  useEffect(() => {
    if (!selected) return;
    setAssignLeadId(selected.leadStaffId || staffList[0]?.id || '');
    setAdminGood(String(selected.approvedGoodQty ?? selected.staffGoodQty ?? selected.plannedQty ?? 0));
    setAdminDamaged(String(selected.approvedDamagedQty ?? selected.staffDamagedQty ?? 0));
    setAdminWeight(selected.weighbridgeWeightKg ? String(selected.weighbridgeWeightKg) : '');
    setOverrideReason('');
    setAdminNote('');
    setActionReason('');
    setRefusalFile(null);
  }, [selected, staffList]);

  const modeFiltered = useMemo(() => {
    return allocations.filter((a) => {
      if (mode === 'incoming') {
        return ['PLANNED', 'IN_TRANSIT', 'ARRIVED', 'UNLOADING'].includes(a.status);
      }
      return true;
    });
  }, [allocations, mode]);

  const filtered = useMemo(() => {
    return modeFiltered.filter((a) => {
      if (statusFilter !== 'ALL' && a.status !== statusFilter) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        return (
          a.sku.toLowerCase().includes(q) ||
          (a.productName || '').toLowerCase().includes(q) ||
          (a.truckLoadCode || '').toLowerCase().includes(q) ||
          (a.vehicleNo || '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [modeFiltered, statusFilter, search]);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, mode]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);

  const refreshAndReselect = async (allocId: string) => {
    const aRes = await adminApi.getAllocations(token);
    const list = aRes.allocations || [];
    setAllocations(list);
    setSelected(list.find((x: any) => x.id === allocId) || null);
    onDataChanged();
  };

  const handleArrive = async () => {
    if (!selected) return;
    setSubmitting(true);
    try {
      await adminApi.markAllocationArrived(token, selected.id);
      showToast(`Marked ${selected.truckLoadCode} (${selected.sku}) as Arrived`);
      await refreshAndReselect(selected.id);
    } catch (e: any) {
      showToast(e?.message || 'Failed to mark arrived', 'err');
    } finally {
      setSubmitting(false);
    }
  };

  const handleAssign = async () => {
    if (!selected || !assignLeadId) return;
    setSubmitting(true);
    try {
      await adminApi.assignAllocationStaff(token, selected.id, {
        lead_staff_id: assignLeadId,
        reassign_reason: assignReason.trim() || undefined,
      });
      showToast('Assigned unloading staff');
      await refreshAndReselect(selected.id);
    } catch (e: any) {
      showToast(e?.message || 'Assign failed', 'err');
    } finally {
      setSubmitting(false);
    }
  };

  const handleApproveGrn = async () => {
    if (!selected) return;
    setSubmitting(true);
    try {
      const res = await adminApi.approveAllocationGrn(token, selected.id, {
        approve_idempotency_key: `grn-${selected.id}-${Date.now()}`,
        approved_good_qty: Number(adminGood),
        approved_damaged_qty: Number(adminDamaged || 0),
        admin_override_reason: overrideReason.trim() || undefined,
        admin_note: adminNote.trim() || undefined,
        weighbridge_weight_kg: adminWeight ? Number(adminWeight) : undefined,
      });
      showToast(`Approved GRN ${res.grn?.grn_ref_id}`);
      await refreshAndReselect(selected.id);
    } catch (e: any) {
      showToast(e?.message || 'GRN approval failed', 'err');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRecount = async () => {
    if (!selected || !actionReason.trim()) {
      showToast('Enter a recount reason first', 'err');
      return;
    }
    setSubmitting(true);
    try {
      await adminApi.requestRecount(token, selected.id, actionReason.trim());
      showToast('Recount requested — sent back to assigned staff');
      await refreshAndReselect(selected.id);
    } catch (e: any) {
      showToast(e?.message || 'Recount request failed', 'err');
    } finally {
      setSubmitting(false);
    }
  };

  const handleReopen = async () => {
    if (!selected || !actionReason.trim()) {
      showToast('Enter a reason to reopen for reallocation', 'err');
      return;
    }
    setSubmitting(true);
    try {
      await adminApi.reopenCount(token, selected.id, actionReason.trim());
      showToast('Count voided & reopened — Super Admin can now reallocate');
      await refreshAndReselect(selected.id);
    } catch (e: any) {
      showToast(e?.message || 'Reopen failed', 'err');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRefuse = async () => {
    if (!selected || !actionReason.trim()) {
      showToast('Enter a refusal reason', 'err');
      return;
    }
    setSubmitting(true);
    try {
      const attachmentIds: string[] = [];
      if (refusalFile) {
        const up = await adminApi.uploadMedia(token, refusalFile, 'REFUSAL_DOC', selected.id, location?.id);
        attachmentIds.push(up.attachment.id);
      }
      await adminApi.refuseAllocation(token, selected.id, {
        reason: actionReason.trim(),
        attachment_ids: attachmentIds,
        return_doc_url: attachmentIds.length === 0 ? 'manual-refusal-doc' : undefined,
      });
      showToast('Stop marked REFUSED (0 stock credited)');
      await refreshAndReselect(selected.id);
    } catch (e: any) {
      showToast(e?.message || 'Refusal failed', 'err');
    } finally {
      setSubmitting(false);
    }
  };

  const isOverriding =
    selected &&
    selected.staffGoodQty !== null &&
    (Number(adminGood) !== selected.staffGoodQty || Number(adminDamaged || 0) !== (selected.staffDamagedQty ?? 0));

  return (
    <div className="stack" style={{ gap: 14 }}>
      {toast && (
        <div
          style={{
            position: 'fixed',
            bottom: 20,
            right: 20,
            zIndex: 1200,
            background: toast.type === 'err' ? '#B44332' : '#1A2E40',
            color: '#FFFFFF',
            padding: '10px 16px',
            borderRadius: 10,
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          {toast.msg}
        </div>
      )}

      <div className="card" style={{ padding: '12px 14px', display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ position: 'relative', flex: '1 1 240px' }}>
          <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--pos-muted)' }} />
          <input
            className="input"
            style={{ width: '100%', paddingLeft: 32 }}
            placeholder="Search truck #, vehicle, SKU, or product..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        {(mode === 'incoming'
          ? ['ALL', 'IN_TRANSIT', 'ARRIVED', 'UNLOADING']
          : ['ALL', 'COUNTED_BY_STAFF', 'RECOUNT_REQUESTED', 'DISCREPANCY', 'RECEIVED', 'REFUSED']
        ).map((st) => (
          <button
            key={st}
            type="button"
            onClick={() => setStatusFilter(st)}
            style={{
              padding: '6px 12px',
              borderRadius: 999,
              fontSize: 11.5,
              fontWeight: 700,
              border: statusFilter === st ? '1px solid #1A2E40' : '1px solid var(--pos-border)',
              background: statusFilter === st ? '#1A2E40' : 'var(--pos-surface)',
              color: statusFilter === st ? '#FFFFFF' : 'var(--pos-charcoal)',
              cursor: 'pointer',
            }}
          >
            {st.replace(/_/g, ' ')}
          </button>
        ))}
      </div>

      <div className="table-card">
        <div className="table-scroll">
          <table className="inv-table">
            <thead>
              <tr>
                <th>TRUCK &amp; VEHICLE</th>
                <th>SKU / BATCH</th>
                <th style={{ textAlign: 'right' }}>PLANNED</th>
                <th style={{ textAlign: 'right' }}>STAFF COUNT</th>
                <th>ASSIGNED TO</th>
                <th>STATUS</th>
                <th style={{ textAlign: 'right' }}>ACTION</th>
              </tr>
            </thead>
            <tbody>
              {paged.map((a) => (
                <tr key={a.id}>
                  <td>
                    <div style={{ fontWeight: 700 }}>{a.truckLoadCode}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--pos-muted)' }}>{a.vehicleNo} · {a.supplierName}</div>
                  </td>
                  <td>
                    <div style={{ fontWeight: 700 }}>{a.productName}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--pos-muted)' }}>
                      {a.sku} {a.batchNo ? `· Batch ${a.batchNo}` : ''}
                    </div>
                  </td>
                  <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 700 }}>
                    {formatUnitQty(a.plannedQty ?? 0, a.salesUnit || 'Unit')}
                  </td>
                  <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                    {a.staffGoodQty !== null ? (
                      <span>
                        {a.staffGoodQty} Good / {a.staffDamagedQty ?? 0} Dmg
                      </span>
                    ) : (
                      <span style={{ color: 'var(--pos-muted)' }}>—</span>
                    )}
                  </td>
                  <td>{a.leadStaffName || <span style={{ color: '#B44332', fontWeight: 600 }}>Unassigned</span>}</td>
                  <td>
                    <span className={`pill ${a.status === 'DISCREPANCY' || a.status === 'REFUSED' ? 'badge-due' : a.status === 'RECEIVED' ? 'badge-active' : 'badge-preparing'}`}>
                      {a.status.replace(/_/g, ' ')}
                    </span>
                    {Math.abs(a.weightVariancePct || 0) > 5 && (
                      <div style={{ fontSize: 11, color: '#B44332', fontWeight: 700, marginTop: 3 }}>
                        ⚠ {a.weightVariancePct}% weighbridge var
                      </div>
                    )}
                  </td>
                  <td style={{ textAlign: 'right' }}>
                    <button type="button" className="btn btn-primary" style={{ fontSize: 12, padding: '5px 11px' }} onClick={() => setSelected(a)}>
                      Inspect
                    </button>
                  </td>
                </tr>
              ))}
              {paged.length === 0 && (
                <tr>
                  <td colSpan={7} style={{ textAlign: 'center', padding: 36, color: 'var(--pos-muted)' }}>
                    No truck allocations match this filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="table-card-footer">
          <span>Showing {paged.length} of {filtered.length} stops</span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="btn btn-outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>« Prev</button>
            <button type="button" className="btn btn-outline" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next »</button>
          </div>
        </div>
      </div>

      {/* Receiving & GRN Centered Modal Card */}
      {selected && (
        <ModalCard
          open={true}
          onClose={() => setSelected(null)}
          size="xl"
          title={`${selected.truckLoadCode} · ${selected.sku}`}
          subtitle={`${selected.productName} (${location?.code})`}
          statusPill={<span className="pill">{selected.status.replace(/_/g, ' ')}</span>}
          icon={<Truck size={18} />}
          footerRight={
            <>
              {selected.grnRefId && (
                <a
                  href={`${API_URL}/api/grns/${selected.grnRefId}/pdf`}
                  target="_blank"
                  rel="noreferrer"
                  className="btn btn-primary"
                  style={{ textDecoration: 'none', display: 'inline-flex', alignItems: 'center', gap: 6 }}
                >
                  <Printer size={14} /> Print GRN ({selected.grnRefId})
                </a>
              )}
              <button type="button" className="btn btn-outline" onClick={() => setSelected(null)}>Close</button>
            </>
          }
        >
          {Math.abs(selected.weightVariancePct || 0) > 5 && (
                <div className="pill badge-due" style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '10px 12px', borderRadius: 10 }}>
                  <AlertTriangle size={16} />
                  <span>
                    <strong>Weighbridge Variance Alert ({selected.weightVariancePct}%):</strong> Actual weight ({selected.weighbridgeWeightKg} kg) differs by &gt;5% from expected count weight.
                  </span>
                </div>
              )}

              {/* Arrival & Staff Assignment */}
              <div className="card" style={{ padding: 14, display: 'grid', gap: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                  <div style={{ fontSize: 12.5 }}>
                    <strong>Planned:</strong> {formatUnitQty(selected.plannedQty ?? 0, selected.salesUnit || 'Unit')}
                    {selected.grnRefId && (
                      <span style={{ marginLeft: 10, color: '#2D6A3E', fontWeight: 700 }}>GRN: {selected.grnRefId}</span>
                    )}
                  </div>
                  {['PLANNED', 'IN_TRANSIT'].includes(selected.status) && (
                    <button type="button" className="btn btn-primary" disabled={submitting} onClick={handleArrive}>
                      <Truck size={14} /> Mark Truck Arrived
                    </button>
                  )}
                </div>

                {!['RECEIVED', 'DISCREPANCY', 'REFUSED'].includes(selected.status) && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr auto', gap: 8, alignItems: 'end' }}>
                    <div>
                      <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Assign Lead Staff</label>
                      <select className="select" style={{ width: '100%' }} value={assignLeadId} onChange={(e) => setAssignLeadId(e.target.value)}>
                        <option value="">Select staff...</option>
                        {staffList.map((s) => (
                          <option key={s.id} value={s.id}>{s.name} ({s.staffCode})</option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Reason (if reassigning)</label>
                      <input className="input" style={{ width: '100%' }} value={assignReason} onChange={(e) => setAssignReason(e.target.value)} placeholder="Optional" />
                    </div>
                    <button type="button" className="btn btn-outline" disabled={submitting || !assignLeadId} onClick={handleAssign}>
                      <UserPlus size={14} /> Assign
                    </button>
                  </div>
                )}
              </div>

              {/* Side-by-side Staff vs Admin Count */}
              <div className="card" style={{ padding: 14, display: 'grid', gap: 12 }}>
                <h4 style={{ margin: 0, fontSize: 13.5 }}>Staff Submitted vs. Admin Verification</h4>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
                  <div style={{ padding: 12, borderRadius: 10, background: 'var(--pos-bg)', border: '1px solid var(--pos-border)', fontSize: 12.5 }}>
                    <div style={{ fontWeight: 700, marginBottom: 6 }}>Staff Submitted Count</div>
                    <div>Good: <strong>{selected.staffGoodQty ?? '—'}</strong></div>
                    <div>Damaged: <strong>{selected.staffDamagedQty ?? '—'}</strong></div>
                    <div>Weighbridge: <strong>{selected.weighbridgeWeightKg ? `${selected.weighbridgeWeightKg} kg` : '—'}</strong></div>
                    {selected.staffNote && <div style={{ marginTop: 4, color: 'var(--pos-muted)' }}>Note: {selected.staffNote}</div>}
                  </div>

                  <div style={{ padding: 12, borderRadius: 10, border: '1px solid var(--pos-border)', display: 'grid', gap: 8 }}>
                    <div style={{ fontWeight: 700, fontSize: 12.5 }}>Admin Approved Count</div>
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                      <div>
                        <label style={{ fontSize: 11, fontWeight: 700 }}>Good Qty</label>
                        <input className="input" type="number" min="0" style={{ width: '100%' }} value={adminGood} onChange={(e) => setAdminGood(e.target.value)} disabled={Boolean(selected.grnRefId)} />
                      </div>
                      <div>
                        <label style={{ fontSize: 11, fontWeight: 700 }}>Damaged Qty</label>
                        <input className="input" type="number" min="0" style={{ width: '100%' }} value={adminDamaged} onChange={(e) => setAdminDamaged(e.target.value)} disabled={Boolean(selected.grnRefId)} />
                      </div>
                    </div>
                    <div>
                      <label style={{ fontSize: 11, fontWeight: 700 }}>Weighbridge (kg)</label>
                      <input className="input" type="number" step="0.01" style={{ width: '100%' }} value={adminWeight} onChange={(e) => setAdminWeight(e.target.value)} disabled={Boolean(selected.grnRefId)} />
                    </div>
                  </div>
                </div>

                {isOverriding && !selected.grnRefId && (
                  <div>
                    <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: '#B44332', marginBottom: 4 }}>
                      Admin Override Reason (Required when changing staff count) *
                    </label>
                    <input className="input" style={{ width: '100%' }} value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} placeholder="Explain why count differs from staff submission" />
                  </div>
                )}

                {!selected.grnRefId && ['COUNTED_BY_STAFF', 'ARRIVED', 'UNLOADING'].includes(selected.status) && (
                  <div style={{ display: 'grid', gap: 8 }}>
                    <input className="input" style={{ width: '100%' }} value={actionReason} onChange={(e) => setActionReason(e.target.value)} placeholder="Reason (required for Recount, Reopen, or Refuse)" />
                    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                      <button type="button" className="btn btn-primary" disabled={submitting} onClick={handleApproveGrn}>
                        <CheckCircle2 size={14} /> Approve GRN
                      </button>
                      {selected.status === 'COUNTED_BY_STAFF' && (
                        <button type="button" className="btn btn-outline" disabled={submitting} onClick={handleRecount}>
                          <RotateCcw size={14} /> Request Recount
                        </button>
                      )}
                      <button type="button" className="btn btn-outline" disabled={submitting} onClick={handleReopen}>
                        Reopen for Reallocation
                      </button>
                    </div>
                  </div>
                )}

                {['IN_TRANSIT', 'ARRIVED', 'RECOUNT_REQUESTED'].includes(selected.status) && (
                  <div style={{ borderTop: '1px solid var(--pos-border)', paddingTop: 10, display: 'grid', gap: 8 }}>
                    <div style={{ fontSize: 12, fontWeight: 700, color: '#B44332' }}>Refuse Entire Stop (Spoiled / Wrong / Unsealed)</div>
                    <input type="file" accept="image/*,.pdf" onChange={(e) => setRefusalFile(e.target.files?.[0] || null)} />
                    <button type="button" className="btn btn-danger" style={{ justifySelf: 'start' }} disabled={submitting} onClick={handleRefuse}>
                      <ShieldAlert size={14} /> Refuse Stop (0 Stock Credited)
                    </button>
                  </div>
                )}
              </div>

              {/* Evidence Gallery */}
              {selected.attachments && selected.attachments.length > 0 && (
                <div className="card" style={{ padding: 14 }}>
                  <h4 style={{ margin: '0 0 8px', fontSize: 13 }}>Evidence Photos ({selected.attachments.length})</h4>
                  <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                    {selected.attachments.map((att: any) => (
                      <button
                        key={att.id}
                        type="button"
                        onClick={() => setLightboxUrl(`${API_URL}${att.url}`)}
                        style={{ padding: 0, border: '1px solid var(--pos-border)', borderRadius: 8, overflow: 'hidden', cursor: 'pointer' }}
                      >
                        <img src={`${API_URL}${att.url}`} alt="Evidence" style={{ width: 84, height: 84, objectFit: 'cover', display: 'block' }} />
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Count Revisions Audit */}
              {selected.revisions && selected.revisions.length > 0 && (
                <div className="card" style={{ padding: 14 }}>
                  <h4 style={{ margin: '0 0 8px', fontSize: 13 }}>Count Revision History</h4>
                  <div style={{ display: 'grid', gap: 6 }}>
                    {selected.revisions.map((r: any) => (
                      <div key={r.id} style={{ fontSize: 12, padding: '6px 8px', borderRadius: 6, background: 'var(--pos-bg)' }}>
                        <strong>#{r.revision_no} {r.action}</strong> — Good: {r.good_qty}, Dmg: {r.damaged_qty} by {r.performed_by_name}
                        {r.reason && !r.reason.startsWith('client_submission:') && (
                          <div style={{ color: 'var(--pos-muted)' }}>Reason: {r.reason}</div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              )}
        </ModalCard>
      )}

      {/* Evidence Lightbox */}
      {lightboxUrl && (
        <div
          style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,0.82)', zIndex: 1300, display: 'grid', placeItems: 'center', padding: 24 }}
          onClick={() => setLightboxUrl(null)}
        >
          <img src={lightboxUrl} alt="Evidence Full" style={{ maxWidth: '92vw', maxHeight: '88vh', borderRadius: 10 }} />
        </div>
      )}
    </div>
  );
}
