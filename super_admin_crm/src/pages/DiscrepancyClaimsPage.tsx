import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { crmApi } from '../services/api';
import { ModalCard } from '../components/ModalCard';

export function DiscrepancyClaimsPage({ token, refreshSignal }: { token: string; refreshSignal: number }) {
  const [allocations, setAllocations] = useState<any[]>([]);
  const [selected, setSelected] = useState<any | null>(null);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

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
  const [submitting, setSubmitting] = useState(false);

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
    if (!selected) return;
    setApproveExcessQty(String(Math.max(0, (selected.approvedGoodQty ?? 0) - selected.creditedGoodQty)));
    setClaimType((selected.claimType as any) || 'SUPPLIER_CREDIT_NOTE');
    setClaimStatus((selected.financialClaimStatus === 'NOT_APPLICABLE' ? 'SETTLED' : selected.financialClaimStatus) || 'SETTLED');
    setCreditNoteNo(selected.creditNoteNo || '');
    setCreditAmount(selected.creditAmount ? String(selected.creditAmount) : '');
    setClaimRefNo(selected.claimRefNo || '');
    setClaimOutcome(selected.claimOutcome || '');
    setResolutionNote(selected.resolutionNote || '');
  }, [selected]);

  const handleResolveStock = async () => {
    if (!selected) return;
    setSubmitting(true);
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
      setToast({ type: 'err', msg: e?.message || 'Failed to close stock' });
    } finally {
      setSubmitting(false);
    }
  };

  const handleResolveClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selected) return;
    setSubmitting(true);
    try {
      await crmApi.resolveAllocationClaim(token, selected.id, {
        financial_claim_status: claimStatus,
        claim_type: claimType,
        credit_note_no: creditNoteNo || undefined,
        credit_amount: creditAmount ? Number(creditAmount) : undefined,
        claim_ref_no: claimRefNo || undefined,
        claim_outcome: claimOutcome || undefined,
        resolution_note: resolutionNote || undefined,
      });
      setToast({ type: 'ok', msg: 'Financial claim updated' });
      setSelected(null);
      await load();
    } catch (err: any) {
      setToast({ type: 'err', msg: err?.message || 'Claim validation failed' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="stack" style={{ gap: 14 }}>
      {toast && (
        <div style={{ position: 'fixed', bottom: 20, right: 20, zIndex: 1200, background: toast.type === 'err' ? '#B44332' : '#1A2E40', color: '#FFFFFF', padding: '10px 16px', borderRadius: 10, fontSize: 13, fontWeight: 600 }}>
          {toast.msg}
        </div>
      )}

      <div className="table-card">
        <div className="table-scroll">
          <table className="inv-table">
            <thead>
              <tr>
                <th>TRUCK &amp; HUB</th>
                <th>SKU / VARIANCE</th>
                <th>STOCK CLOSURE</th>
                <th>FINANCIAL CLAIM</th>
                <th>PAYOUT HOLD</th>
                <th style={{ textAlign: 'right' }}>ACTION</th>
              </tr>
            </thead>
            <tbody>
              {allocations.map((a) => {
                const payoutHold = a.financialClaimStatus === 'CLAIM_OPEN' || a.financialClaimStatus === 'PARTIALLY_SETTLED';
                return (
                  <tr key={a.id}>
                    <td>
                      <div style={{ fontWeight: 700 }}>{a.truckLoadCode}</div>
                      <div style={{ fontSize: 12, color: 'var(--muted)' }}>{a.godownName} ({a.godownCode}) · {a.supplierName}</div>
                    </td>
                    <td>
                      <div style={{ fontWeight: 700 }}>{a.sku}</div>
                      <div style={{ fontSize: 12, color: 'var(--muted)' }}>
                        Short: {a.shortageQty ?? 0} · Dmg: {a.approvedDamagedQty ?? 0} · Excess: {a.excessQty ?? 0}
                      </div>
                      {Math.abs(a.weightVariancePct || 0) > 5 && (
                        <div style={{ fontSize: 11, color: '#B44332', fontWeight: 700 }}>⚠ {a.weightVariancePct}% weighbridge var</div>
                      )}
                    </td>
                    <td><span className="pill">{a.stockResolutionStatus}</span></td>
                    <td><span className="pill">{a.financialClaimStatus}</span></td>
                    <td>
                      {payoutHold ? (
                        <span className="pill badge-due">HOLD SUPPLIER PAYOUT</span>
                      ) : (
                        <span className="pill badge-active">Cleared</span>
                      )}
                    </td>
                    <td style={{ textAlign: 'right' }}>
                      <button type="button" className="btn btn-primary" style={{ fontSize: 12 }} onClick={() => setSelected(a)}>
                        Resolve
                      </button>
                    </td>
                  </tr>
                );
              })}
              {allocations.length === 0 && (
                <tr>
                  <td colSpan={6} style={{ textAlign: 'center', padding: 36, color: 'var(--muted)' }}>
                    No discrepant or refused truck stops.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {selected && (
        <ModalCard
          open={true}
          onClose={() => setSelected(null)}
          size="xl"
          title={`Discrepancy & Claim Settlement — ${selected.truckLoadCode}`}
          subtitle={`${selected.godownName} · ${selected.sku}`}
          icon={<AlertTriangle size={18} />}
          footerRight={
            <>
              <button type="button" className="btn btn-outline" onClick={() => setSelected(null)}>Close</button>
              <button type="submit" form="claim-form" className="btn btn-primary" disabled={submitting}>
                <AlertTriangle size={14} /> Save Financial Claim
              </button>
            </>
          }
        >
              <div className="card" style={{ padding: 14, display: 'grid', gap: 10 }}>
                <h4 style={{ margin: 0 }}>1. Stock Closure ({selected.stockResolutionStatus})</h4>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <select className="select" value={stockAction} onChange={(e) => setStockAction(e.target.value)}>
                    <option value="QUARANTINE_RETAINED">Quarantine Retained</option>
                    <option value="REVISED_MANIFEST">Revised Manifest / Approve Excess</option>
                    <option value="RETURNED_TO_SUPPLIER">Returned to Supplier</option>
                    <option value="WRITE_OFF">Write Off</option>
                  </select>
                  <input className="input" type="number" min="0" value={approveExcessQty} onChange={(e) => setApproveExcessQty(e.target.value)} placeholder="Approve excess qty" />
                </div>
                <input className="input" value={stockNote} onChange={(e) => setStockNote(e.target.value)} placeholder="Stock closure note" />
                <button type="button" className="btn btn-outline" style={{ justifySelf: 'start' }} disabled={submitting} onClick={handleResolveStock}>
                  <CheckCircle2 size={14} /> Close Stock Discrepancy
                </button>
              </div>

              <form id="claim-form" onSubmit={handleResolveClaim} className="card" style={{ padding: 14, display: 'grid', gap: 10 }}>
                <h4 style={{ margin: 0 }}>2. Structured Financial Claim ({selected.financialClaimStatus})</h4>
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                  <select className="select" value={claimType} onChange={(e) => setClaimType(e.target.value as any)}>
                    <option value="SUPPLIER_CREDIT_NOTE">Supplier Credit Note</option>
                    <option value="TRANSPORTER_CLAIM">Transporter Claim</option>
                    <option value="WRITE_OFF">Write-Off</option>
                    <option value="REJECTED_RETURN">Rejected Return</option>
                  </select>
                  <select className="select" value={claimStatus} onChange={(e) => setClaimStatus(e.target.value as any)}>
                    <option value="CLAIM_OPEN">Claim Open</option>
                    <option value="PARTIALLY_SETTLED">Partially Settled</option>
                    <option value="SETTLED">Settled</option>
                    <option value="WRITTEN_OFF">Written Off</option>
                  </select>
                </div>

                {claimType === 'SUPPLIER_CREDIT_NOTE' && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    <input className="input" value={creditNoteNo} onChange={(e) => setCreditNoteNo(e.target.value)} placeholder="Credit Note # *" required />
                    <input className="input" type="number" step="0.01" min="0.01" value={creditAmount} onChange={(e) => setCreditAmount(e.target.value)} placeholder="Credit Amount (₹) *" required />
                  </div>
                )}

                {claimType === 'TRANSPORTER_CLAIM' && (
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                    <input className="input" value={claimRefNo} onChange={(e) => setClaimRefNo(e.target.value)} placeholder="Claim Ref # *" required />
                    <input className="input" value={claimOutcome} onChange={(e) => setClaimOutcome(e.target.value)} placeholder="Claim Outcome *" required />
                  </div>
                )}

                <input className="input" value={resolutionNote} onChange={(e) => setResolutionNote(e.target.value)} placeholder="Authorization / Settlement Note" />
              </form>
        </ModalCard>
      )}
    </div>
  );
}
