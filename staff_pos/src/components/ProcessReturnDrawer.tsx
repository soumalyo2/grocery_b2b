import { useMemo, useState } from 'react';
import { RotateCcw, X } from 'lucide-react';
import { formatPaise, staffPosApi, type InvoiceRecord } from '../services/api';
import type { RefundMode } from '../../../shared/types';

interface ProcessReturnDrawerProps {
  token: string;
  invoice: InvoiceRecord;
  onClose: () => void;
  onSuccess: (updatedInvoice: InvoiceRecord, toastMsg: string) => void;
}

export function ProcessReturnDrawer({
  token,
  invoice,
  onClose,
  onSuccess,
}: ProcessReturnDrawerProps) {
  const returnableItems = useMemo(() => {
    const returnedByItem = new Map<string, number>();
    for (const r of invoice.returns ?? []) {
      returnedByItem.set(
        r.invoice_item_id,
        (returnedByItem.get(r.invoice_item_id) ?? 0) + Number(r.return_qty || 0)
      );
    }
    return (invoice.items ?? []).map((it: any) => {
      const alreadyReturned = Number((returnedByItem.get(it.id) ?? 0).toFixed(4));
      const remaining = Number(Math.max(0, Number(it.qty) - alreadyReturned).toFixed(4));
      return { ...it, alreadyReturned, remaining };
    });
  }, [invoice]);

  const firstSelectable = returnableItems.find((i) => i.remaining > 0) ?? returnableItems[0];
  const [selectedItemId, setSelectedItemId] = useState<string>(firstSelectable?.id ?? '');
  const [qtyText, setQtyText] = useState('1');
  const [refundMode, setRefundMode] = useState<Exclude<RefundMode, null>>('CASH');
  const [reason, setReason] = useState('Damaged Goods');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeItem = returnableItems.find((i) => i.id === selectedItemId) ?? null;
  const parsedQty = Number.parseFloat(qtyText) || 0;
  const returnValuePaise =
    activeItem && activeItem.qty > 0 && parsedQty > 0
      ? Math.round((parsedQty / activeItem.qty) * activeItem.line_total_paise)
      : 0;
  const dueDeductedPaise = Math.min(returnValuePaise, invoice.due_amount_paise);
  const refundPayablePaise = Math.max(0, returnValuePaise - dueDeductedPaise);

  async function handleSubmit() {
    if (!activeItem) return;
    if (!(parsedQty > 0) || parsedQty > activeItem.remaining) {
      setError(`Return qty must be between 0 and ${activeItem.remaining}`);
      return;
    }
    if (!reason.trim()) {
      setError('Please enter a return reason');
      return;
    }

    setSubmitting(true);
    setError(null);
    try {
      const res = await staffPosApi.processReturn(token, {
        invoiceId: invoice.id,
        invoiceItemId: activeItem.id,
        returnQty: parsedQty,
        refundMode: refundPayablePaise > 0 ? refundMode : null,
        reason: reason.trim(),
      });
      onSuccess(
        res.invoice,
        `Return processed: ${parsedQty} × ${activeItem.product_name} restocked · Due deducted ${formatPaise(
          dueDeductedPaise
        )}, Refund ${formatPaise(refundPayablePaise)}`
      );
    } catch (err: any) {
      setError(err.message || 'Failed to process return');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(27, 43, 33, 0.45)',
        display: 'flex',
        justifyContent: 'flex-end',
        zIndex: 1100,
      }}
      onClick={onClose}
    >
      <div
        className="card"
        style={{
          width: '100%',
          maxWidth: 500,
          height: '100%',
          borderRadius: 0,
          padding: 20,
          overflowY: 'auto',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <RotateCcw size={16} color="#5B7F67" />
            <div>
              <div style={{ fontWeight: 700, fontSize: 15 }}>Process Item Return</div>
              <div style={{ fontSize: 11, color: 'var(--ink-muted)' }} className="tabular">
                {invoice.invoice_number} · Current Invoice Due: {formatPaise(invoice.due_amount_paise)}
              </div>
            </div>
          </div>
          <button className="btn" onClick={onClose}>
            <X size={15} />
          </button>
        </div>

        {error && (
          <div className="pill-due" style={{ padding: '8px 12px', borderRadius: 8, marginBottom: 12 }}>
            {error}
          </div>
        )}

        <div style={{ fontWeight: 700, fontSize: 12, marginBottom: 6 }}>1. Select Line Item</div>
        <div style={{ display: 'grid', gap: 6, marginBottom: 14 }}>
          {returnableItems.map((it) => (
            <button
              key={it.id}
              type="button"
              disabled={it.remaining <= 0}
              className={`btn ${selectedItemId === it.id ? 'btn-primary' : ''}`}
              style={{ justifyContent: 'space-between', textAlign: 'left' }}
              onClick={() => {
                setSelectedItemId(it.id);
                setQtyText(String(Math.min(1, it.remaining)));
              }}
            >
              <div>
                <div style={{ fontWeight: 700 }}>{it.product_name}</div>
                <div style={{ fontSize: 10, opacity: 0.85 }} className="tabular">
                  {it.sku} · {it.unit_type} · Orig: {it.qty} · Returned: {it.alreadyReturned}
                </div>
              </div>
              <span className="tabular" style={{ fontWeight: 700 }}>
                Rem: {it.remaining}
              </span>
            </button>
          ))}
        </div>

        {activeItem && (
          <>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10, marginBottom: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 600, marginBottom: 4 }}>
                  Return Qty (Max: {activeItem.remaining})
                </label>
                <input
                  className="input tabular"
                  type="number"
                  step={activeItem.is_loose ? '0.1' : '1'}
                  min="0"
                  max={activeItem.remaining}
                  value={qtyText}
                  onChange={(e) => setQtyText(e.target.value)}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 600, marginBottom: 4 }}>
                  Refund Mode (if excess)
                </label>
                <select
                  className="select"
                  value={refundMode}
                  onChange={(e) => setRefundMode(e.target.value as Exclude<RefundMode, null>)}
                >
                  <option value="CASH">CASH</option>
                  <option value="UPI">UPI</option>
                  <option value="STORE_CREDIT">STORE_CREDIT</option>
                </select>
              </div>
            </div>

            <div style={{ marginBottom: 14 }}>
              <label style={{ display: 'block', fontSize: 11, fontWeight: 600, marginBottom: 4 }}>
                Reason
              </label>
              <input
                className="input"
                placeholder="e.g. Damaged Goods, Wrong Item..."
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </div>

            <div
              style={{
                background: 'var(--bg-inset)',
                borderRadius: 10,
                padding: 12,
                marginBottom: 16,
                display: 'grid',
                gap: 6,
              }}
              className="tabular"
            >
              <div style={{ fontWeight: 700, fontSize: 11, textTransform: 'uppercase', color: 'var(--ink-muted)' }}>
                Due-First Policy Preview
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <span>Return Value</span>
                <strong>{formatPaise(returnValuePaise)}</strong>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', color: 'var(--accent)' }}>
                <span>Deducted from Invoice Due</span>
                <strong>{formatPaise(dueDeductedPaise)}</strong>
              </div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  borderTop: '1px solid var(--border)',
                  paddingTop: 6,
                  color: refundPayablePaise > 0 ? 'var(--due)' : 'var(--ink)',
                }}
              >
                <span>Refund Payable ({refundMode})</span>
                <strong>{formatPaise(refundPayablePaise)}</strong>
              </div>
            </div>

            <button
              className="btn btn-primary"
              style={{ width: '100%' }}
              disabled={submitting || activeItem.remaining <= 0}
              onClick={() => void handleSubmit()}
            >
              <RotateCcw size={14} />
              {submitting ? 'Processing Return...' : 'Confirm Return & Restock Godown'}
            </button>
          </>
        )}
      </div>
    </div>
  );
}
