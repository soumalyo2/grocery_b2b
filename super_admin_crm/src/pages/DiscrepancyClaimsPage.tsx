import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2, Search, ShieldAlert, Upload } from 'lucide-react';
import { crmApi, exportRowsToCsv } from '../services/api';
import { ModalCard } from '../components/ModalCard';
import { TablePagination } from '../components/TablePagination';
import { KpiCard, ZoneHeader } from '../components/FourZoneUI';
import { fmtInrPaise } from '../utils/formatters';

const CLAIM_STATUS_LABELS: Record<string, { label: string; badgeClass: string }> = {
  NOT_APPLICABLE: { label: 'Not Applicable', badgeClass: 'badge-muted' },
  CLAIM_OPEN: { label: 'Claim Open', badgeClass: 'badge-due' },
  PARTIALLY_SETTLED: { label: 'Partially Settled', badgeClass: 'badge-preparing' },
  SETTLED: { label: 'Settled', badgeClass: 'badge-active' },
  WRITTEN_OFF: { label: 'Written Off', badgeClass: 'badge-muted' },
};

const STOCK_CLOSURE_LABELS: Record<string, { label: string; badgeClass: string }> = {
  PENDING: { label: 'Pending Review', badgeClass: 'badge-preparing' },
  QUARANTINE_RETAINED: { label: 'Quarantine Retained', badgeClass: 'badge-packed' },
  EXCESS_APPROVED: { label: 'Excess Approved', badgeClass: 'badge-active' },
  CLOSED: { label: 'Closed', badgeClass: 'badge-active' },
};

export function DiscrepancyClaimsPage({
  token,
  refreshSignal,
  locationFilter = '',
}: {
  token: string;
  refreshSignal: number;
  locationFilter?: string;
}) {
  const [allocations, setAllocations] = useState<any[]>([]);
  const [selected, setSelected] = useState<any | null>(null);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  const [search, setSearch] = useState('');
  const [statusTab, setStatusTab] = useState<'ALL' | 'STOCK_PENDING' | 'CLAIM_OPEN' | 'PAYOUT_HOLD' | 'RESOLVED'>('ALL');
  const [localGodown, setLocalGodown] = useState('');
  const [claimTypeFilter, setClaimTypeFilter] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(15);

  // Stock resolution form
  const [stockAction, setStockAction] = useState('QUARANTINE_RETAINED');
  const [approveExcessQty, setApproveExcessQty] = useState('0');
  const [stockNote, setStockNote] = useState('');

  // Financial claim form
  const [claimStatus, setClaimStatus] = useState<'CLAIM_OPEN' | 'PARTIALLY_SETTLED' | 'SETTLED' | 'WRITTEN_OFF'>('SETTLED');
  const [claimType, setClaimType] = useState<'SUPPLIER_CREDIT_NOTE' | 'TRANSPORTER_CLAIM' | 'WRITE_OFF' | 'REJECTED_RETURN' | 'NONE'>('SUPPLIER_CREDIT_NOTE');
  const [creditNoteNo, setCreditNoteNo] = useState('');
  const [creditAmount, setCreditAmount] = useState('');
  const [claimRefNo, setClaimRefNo] = useState('');
  const [claimOutcome, setClaimOutcome] = useState('');
  const [resolutionNote, setResolutionNote] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const effectiveGodown = locationFilter || localGodown;

  const load = useCallback(async () => {
    try {
      const res = await crmApi.getAllocations(token);
      setAllocations((res.allocations || []).filter((a: any) => a.status === 'DISCREPANCY' || a.status === 'REFUSED'));
    } catch {
      // ignore
    }
  }, [token]);

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    if (!selected) return;
    setFormError(null);
    setApproveExcessQty(String(Math.max(0, (selected.approvedGoodQty ?? 0) - selected.creditedGoodQty)));
    setClaimType((selected.claimType as any) || 'SUPPLIER_CREDIT_NOTE');
    setClaimStatus((selected.financialClaimStatus === 'NOT_APPLICABLE' ? 'SETTLED' : selected.financialClaimStatus) || 'SETTLED');
    setCreditNoteNo(selected.creditNoteNo || '');
    setCreditAmount(selected.creditAmount ? String(selected.creditAmount) : '');
    setClaimRefNo(selected.claimRefNo || '');
    setClaimOutcome(selected.claimOutcome || '');
    setResolutionNote(selected.resolutionNote || '');
  }, [selected]);

  useEffect(() => {
    setPage(1);
  }, [search, statusTab, effectiveGodown, claimTypeFilter]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return allocations.filter((a) => {
      if (effectiveGodown && a.godownId !== effectiveGodown) return false;
      if (claimTypeFilter && a.claimType !== claimTypeFilter) return false;
      const payoutHold = a.financialClaimStatus === 'CLAIM_OPEN' || a.financialClaimStatus === 'PARTIALLY_SETTLED';
      if (statusTab === 'STOCK_PENDING' && a.stockResolutionStatus !== 'PENDING') return false;
      if (statusTab === 'CLAIM_OPEN' && a.financialClaimStatus !== 'CLAIM_OPEN') return false;
      if (statusTab === 'PAYOUT_HOLD' && !payoutHold) return false;
      if (statusTab === 'RESOLVED' && !['SETTLED', 'WRITTEN_OFF'].includes(a.financialClaimStatus)) return false;
      if (
        q &&
        !String(a.truckLoadCode || '').toLowerCase().includes(q) &&
        !String(a.sku || '').toLowerCase().includes(q) &&
        !String(a.supplierName || '').toLowerCase().includes(q) &&
        !String(a.claimRefNo || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [allocations, effectiveGodown, claimTypeFilter, statusTab, search]);

  const paged = useMemo(() => filtered.slice((page - 1) * limit, page * limit), [filtered, page, limit]);

  const kpis = useMemo(() => {
    const stockPending = allocations.filter((a) => a.stockResolutionStatus === 'PENDING').length;
    const claimOpen = allocations.filter((a) => a.financialClaimStatus === 'CLAIM_OPEN').length;
    const payoutHoldPaise = allocations
      .filter((a) => a.financialClaimStatus === 'CLAIM_OPEN' || a.financialClaimStatus === 'PARTIALLY_SETTLED')
      .reduce((s, a) => s + Math.round((Number(a.creditAmount || 0) || 0) * 100), 0);
    return { total: allocations.length, stockPending, claimOpen, payoutHoldPaise };
  }, [allocations]);

  const handleResolveStock = async () => {
    if (!selected) return;
    setSubmitting(true);
    setFormError(null);
    try {
      await crmApi.resolveAllocationStock(token, selected.id, {
        action: stockAction,
        approve_excess_qty: Number(approveExcessQty || 0),
        note: stockNote || undefined,
      });
      setToast({ type: 'ok', msg: 'Stock resolution closed' });
      setSelected(null);
      await load();
    } catch (e: any) {
      setFormError(e?.message || 'Failed to close stock');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResolveClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setFormError(null);
    if (claimType === 'SUPPLIER_CREDIT_NOTE' && (!creditNoteNo.trim() || !(Number(creditAmount) > 0))) {
      setFormError('Credit Note No. and Credit Amount are required for Supplier Credit Note.');
      return;
    }
    if (claimType === 'TRANSPORTER_CLAIM' && (!claimRefNo.trim() || !claimOutcome.trim())) {
      setFormError('Claim Ref No. and Claim Outcome are required for Transporter Claim.');
      return;
    }
    setSubmitting(true);
    try {
      await crmApi.resolveAllocationClaim(token, selected.id, {
        financial_claim_status: claimStatus,
        claim_type: claimType,
        credit_note_no: creditNoteNo.trim() || undefined,
        credit_amount: creditAmount ? Number(creditAmount) : undefined,
        claim_ref_no: claimRefNo.trim() || undefined,
        claim_outcome: claimOutcome.trim() || undefined,
        resolution_note: resolutionNote.trim() || undefined,
      });
      setToast({ type: 'ok', msg: 'Financial claim updated' });
      setSelected(null);
      await load();
    } catch (err: any) {
      setFormError(err?.message || 'Claim validation failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      {toast && (
        <div
          style={{
            position: 'fixed',
            bottom: 20,
            right: 20,
            zIndex: 1200,
            background: toast.type === 'err' ? 'var(--pos-due)' : 'var(--pos-navy)',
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

      <ZoneHeader
        icon={ShieldAlert}
        title="Discrepancy & Claims"
        subtitle="Settle shortage, damage, and weighbridge variances across split-delivery truck stops and supplier credit notes."
        actions={
          <button
            type="button"
            className="btn btn-outline"
            onClick={() =>
              exportRowsToCsv(
                'discrepancy-claims.csv',
                ['Truck Code', 'Godown', 'Supplier', 'SKU', 'Short', 'Damaged', 'Excess', 'Stock Closure', 'Financial Claim'],
                filtered.map((a) => [
                  a.truckLoadCode,
                  a.godownName,
                  a.supplierName,
                  a.sku,
                  a.shortageQty ?? 0,
                  a.approvedDamagedQty ?? 0,
                  a.excessQty ?? 0,
                  a.stockResolutionStatus,
                  a.financialClaimStatus,
                ])
              )
            }
          >
            <Upload size={15} /> Export CSV
          </button>
        }
      />

      <div className="kpi-grid-4">
        <KpiCard label="Open Discrepancies" value={kpis.total} icon={AlertTriangle} valueColor={kpis.total > 0 ? 'var(--pos-due)' : 'var(--pos-sage)'} sublabel="Discrepant or refused stops" />
        <KpiCard label="Stock Pending" value={kpis.stockPending} icon={AlertTriangle} valueColor="var(--pos-ochre)" sublabel="Awaiting stock closure" />
        <KpiCard label="Open Financial Claims" value={kpis.claimOpen} icon={ShieldAlert} valueColor="var(--pos-due)" sublabel="Active supplier/transporter claims" />
        <KpiCard label="Amount on Payout Hold" value={fmtInrPaise(kpis.payoutHoldPaise)} icon={ShieldAlert} sublabel="Held pending claim settlement" />
      </div>

      <div className="card" style={{ padding: '12px 14px', display: 'grid', gap: 10 }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ position: 'relative', flex: '1 1 240px' }}>
            <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--pos-muted)' }} />
            <input
              className="input"
              style={{ paddingLeft: 32 }}
              placeholder="Search TRK-..., SKU, supplier, or claim ref..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          {!locationFilter && (
            <select className="select" style={{ width: 'auto', minWidth: 165 }} value={localGodown} onChange={(e) => setLocalGodown(e.target.value)}>
              <option value="">All Godowns</option>
              <option value="loc_kolkata">Kolkata Central</option>
              <option value="loc_howrah">Howrah Hub</option>
              <option value="loc_n24p">North 24 Parganas</option>
            </select>
          )}
          <select className="select" style={{ width: 'auto', minWidth: 185 }} value={claimTypeFilter} onChange={(e) => setClaimTypeFilter(e.target.value)}>
            <option value="">All Claim Types</option>
            <option value="SUPPLIER_CREDIT_NOTE">Supplier Credit Note</option>
            <option value="TRANSPORTER_CLAIM">Transporter Claim</option>
            <option value="WRITE_OFF">Write Off</option>
            <option value="REJECTED_RETURN">Rejected Return</option>
          </select>
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {[
            { id: 'ALL', label: 'All' },
            { id: 'STOCK_PENDING', label: 'Stock Pending' },
            { id: 'CLAIM_OPEN', label: 'Claim Open' },
            { id: 'PAYOUT_HOLD', label: 'Payout Hold' },
            { id: 'RESOLVED', label: 'Resolved / Settled' },
          ].map((t) => (
            <button
              key={t.id}
              type="button"
              className={`period-pill ${statusTab === t.id ? 'active' : ''}`}
              onClick={() => setStatusTab(t.id as any)}
            >
              {t.label}
            </button>
          ))}
        </div>
      </div>

      <div className="table-card">
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Truck & Hub</th>
                <th>SKU / Variance</th>
                <th>Stock Closure</th>
                <th>Financial Claim</th>
                <th>Payout Hold</th>
                <th className="num-col">Action</th>
              </tr>
            </thead>
            <tbody>
              {paged.map((a) => {
                const payoutHold = a.financialClaimStatus === 'CLAIM_OPEN' || a.financialClaimStatus === 'PARTIALLY_SETTLED';
                const stockMeta = STOCK_CLOSURE_LABELS[a.stockResolutionStatus] || { label: a.stockResolutionStatus, badgeClass: 'badge-muted' };
                const claimMeta = CLAIM_STATUS_LABELS[a.financialClaimStatus] || { label: a.financialClaimStatus, badgeClass: 'badge-muted' };
                return (
                  <tr key={a.id}>
                    <td>
                      <div className="mono-id" style={{ fontWeight: 700 }}>{a.truckLoadCode}</div>
                      <div style={{ fontSize: 12, color: 'var(--pos-muted)' }}>{a.godownName} ({a.godownCode}) · {a.supplierName}</div>
                    </td>
                    <td>
                      <div className="mono-id" style={{ fontWeight: 700 }}>{a.sku}</div>
                      <div className="tabular" style={{ fontSize: 12, color: 'var(--pos-muted)' }}>
                        Short: {a.shortageQty ?? 0} · Dmg: {a.approvedDamagedQty ?? 0} · Excess: {a.excessQty ?? 0}
                      </div>
                      {Math.abs(a.weightVariancePct || 0) > 5 && (
                        <div style={{ fontSize: 11, color: 'var(--pos-due)', fontWeight: 700 }}>⚠ {a.weightVariancePct}% weighbridge var</div>
                      )}
                    </td>
                    <td><span className={`pill ${stockMeta.badgeClass}`}>{stockMeta.label}</span></td>
                    <td><span className={`pill ${claimMeta.badgeClass}`}>{claimMeta.label}</span></td>
                    <td>
                      {payoutHold ? (
                        <span className="pill badge-due">Hold Supplier Payout</span>
                      ) : (
                        <span className="pill badge-active">Cleared</span>
                      )}
                    </td>
                    <td className="num-col">
                      <button type="button" className="btn btn-primary" style={{ fontSize: 12 }} onClick={() => setSelected(a)}>
                        Resolve
                      </button>
                    </td>
                  </tr>
                );
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: 36, color: 'var(--pos-muted)' }}>
                    <div style={{ display: 'grid', gap: 8, justifyItems: 'center' }}>
                      <CheckCircle2 size={28} color="var(--pos-sage)" />
                      <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--pos-charcoal)' }}>
                        No discrepant or refused truck stops match your filters.
                      </div>
                      <div style={{ fontSize: 12 }}>All received deliveries are reconciled cleanly.</div>
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <TablePagination
          total={filtered.length}
          page={page}
          limit={limit}
          onPageChange={setPage}
          onLimitChange={setLimit}
          itemLabel="discrepancies"
        />
      </div>

      <ModalCard
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        size="xl"
        title={`Discrepancy & Claim Settlement`}
        codeBadge={selected?.truckLoadCode}
        subtitle={selected ? `${selected.godownName} (${selected.godownCode}) · ${selected.sku}` : undefined}
        icon={<AlertTriangle size={18} />}
        footerRight={
          <button type="button" className="btn btn-outline" onClick={() => setSelected(null)}>
            Close
          </button>
        }
      >
        {selected && (
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 16 }}>
            <div className="modal-section-card" style={{ display: 'grid', gap: 10, alignContent: 'start' }}>
              <div style={{ fontWeight: 700, fontSize: 13 }}>1. Stock Closure</div>
              <label style={{ fontSize: 11.5, fontWeight: 700 }}>Stock Action</label>
              <select className="select" value={stockAction} onChange={(e) => setStockAction(e.target.value)}>
                <option value="QUARANTINE_RETAINED">Retain Damaged in Quarantine</option>
                <option value="EXCESS_APPROVED">Approve Excess Stock into Sellable</option>
                <option value="CLOSED">Close Stock Variance</option>
              </select>
              {stockAction === 'EXCESS_APPROVED' && (
                <div>
                  <label style={{ fontSize: 11.5, fontWeight: 700 }}>Approve Excess Qty</label>
                  <input className="input tabular" type="number" min="0" value={approveExcessQty} onChange={(e) => setApproveExcessQty(e.target.value)} />
                </div>
              )}
              <div>
                <label style={{ fontSize: 11.5, fontWeight: 700 }}>Closure Note</label>
                <input className="input" value={stockNote} onChange={(e) => setStockNote(e.target.value)} placeholder="Optional note..." />
              </div>
              <button type="button" className="btn btn-primary" disabled={submitting} onClick={() => void handleResolveStock()}>
                <CheckCircle2 size={14} /> Save Stock Closure
              </button>
            </div>

            <form onSubmit={handleResolveClaim} className="modal-section-card" style={{ display: 'grid', gap: 10, alignContent: 'start' }}>
              <div style={{ fontWeight: 700, fontSize: 13 }}>2. Financial Claim Settlement</div>
              {formError && <div className="field-error">{formError}</div>}
              <div>
                <label style={{ fontSize: 11.5, fontWeight: 700 }}>Claim Type</label>
                <select className="select" value={claimType} onChange={(e) => setClaimType(e.target.value as any)}>
                  <option value="SUPPLIER_CREDIT_NOTE">Supplier Credit Note</option>
                  <option value="TRANSPORTER_CLAIM">Transporter Claim</option>
                  <option value="WRITE_OFF">Write Off</option>
                  <option value="REJECTED_RETURN">Rejected Return</option>
                  <option value="NONE">None</option>
                </select>
              </div>
              <div>
                <label style={{ fontSize: 11.5, fontWeight: 700 }}>Claim Status</label>
                <select className="select" value={claimStatus} onChange={(e) => setClaimStatus(e.target.value as any)}>
                  <option value="CLAIM_OPEN">Claim Open</option>
                  <option value="PARTIALLY_SETTLED">Partially Settled</option>
                  <option value="SETTLED">Settled</option>
                  <option value="WRITTEN_OFF">Written Off</option>
                </select>
              </div>
              {claimType === 'SUPPLIER_CREDIT_NOTE' && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <div>
                    <label style={{ fontSize: 11, fontWeight: 700 }}>Credit Note No. *</label>
                    <input className="input" value={creditNoteNo} onChange={(e) => setCreditNoteNo(e.target.value)} />
                  </div>
                  <div>
                    <label style={{ fontSize: 11, fontWeight: 700 }}>Credit Amount (₹) *</label>
                    <input className="input tabular" type="number" min="0" step="0.01" value={creditAmount} onChange={(e) => setCreditAmount(e.target.value)} />
                  </div>
                </div>
              )}
              {claimType === 'TRANSPORTER_CLAIM' && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <div>
                    <label style={{ fontSize: 11, fontWeight: 700 }}>Claim Ref No. *</label>
                    <input className="input" value={claimRefNo} onChange={(e) => setClaimRefNo(e.target.value)} />
                  </div>
                  <div>
                    <label style={{ fontSize: 11, fontWeight: 700 }}>Claim Outcome *</label>
                    <input className="input" value={claimOutcome} onChange={(e) => setClaimOutcome(e.target.value)} />
                  </div>
                </div>
              )}
              <div>
                <label style={{ fontSize: 11.5, fontWeight: 700 }}>Resolution Note</label>
                <input className="input" value={resolutionNote} onChange={(e) => setResolutionNote(e.target.value)} placeholder="Settlement details..." />
              </div>
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                Save Claim Settlement
              </button>
            </form>
          </div>
        )}
      </ModalCard>
    </div>
  );
}
