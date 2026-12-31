import { useCallback, useEffect, useRef, useState } from 'react';
import { Minus, Plus, Warehouse } from 'lucide-react';
import { ModalCard } from '../ModalCard';
import { WarehouseSkuPickerModal } from './WarehouseSkuPickerModal';
import { crmApi, formatRupees } from '../../services/api';
import { formatWarehouseQty, toQtyMilli } from '../../../../shared/utils/warehouseQty';
import type {
  HubCanvasSummary,
  WarehouseLedgerEntry,
  WarehouseStockItem,
} from '../../../../shared/types/warehouseMap';

interface Props {
  open: boolean;
  token: string;
  warehouseId: string;
  hubs: HubCanvasSummary[];
  onClose: () => void;
  onMutated: (msg?: string) => void;
  onError: (msg: string) => void;
}

const EVENT_LABELS: Record<string, string> = {
  ASSIGN_IN: 'Assign In',
  QUICK_IN: 'Quick In',
  QUICK_OUT: 'Quick Out',
  SPLIT_IN: 'Split In',
  SPLIT_OUT: 'Split Out',
  MOVE_IN: 'Move In',
  MOVE_OUT: 'Move Out',
  SALE_OUT: 'Sale Out',
  RETURN_IN: 'Return In',
  GRN_IN: 'GRN In',
};

export function WarehouseDetailModal({
  open,
  token,
  warehouseId,
  hubs,
  onClose,
  onMutated,
  onError,
}: Props) {
  const [tab, setTab] = useState<'stock' | 'ledger' | 'space'>('stock');
  const [loading, setLoading] = useState(false);
  const [detail, setDetail] = useState<{ warehouse: any; items: WarehouseStockItem[]; ledger: WarehouseLedgerEntry[] } | null>(null);
  const [quickQty, setQuickQty] = useState<Record<string, string>>({});
  const [busySku, setBusySku] = useState<string | null>(null);
  const [ledgerFilter, setLedgerFilter] = useState<'all' | 'in' | 'out' | 'transfer'>('all');
  const [showPicker, setShowPicker] = useState(false);
  const [highlightProductId, setHighlightProductId] = useState<string | null>(null);
  const inputRefs = useRef<Record<string, HTMLInputElement | null>>({});

  // Space & Notes state
  const [editName, setEditName] = useState('');
  const [editSpaceTag, setEditSpaceTag] = useState('');
  const [editNotes, setEditNotes] = useState('');
  const [savingSpace, setSavingSpace] = useState(false);
  const [confirmReassignHubId, setConfirmReassignHubId] = useState<string | null>(null);
  const [confirmDeactivate, setConfirmDeactivate] = useState(false);

  const loadDetail = useCallback(async () => {
    if (!open || !warehouseId) return;
    setLoading(true);
    try {
      const res = await crmApi.getWarehouseDetail(token, warehouseId);
      setDetail(res);
      setEditName(res.warehouse.name || '');
      setEditSpaceTag(res.warehouse.spaceTag || '');
      setEditNotes(res.warehouse.spaceNotes || '');
    } catch (err: any) {
      onError(err?.message || 'Failed to load warehouse details');
    } finally {
      setLoading(false);
    }
  }, [open, warehouseId, token, onError]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  const handleQuickAdjust = async (item: WarehouseStockItem, direction: 'IN' | 'OUT') => {
    const raw = quickQty[item.productId] ?? '1';
    let qtyMilli = 0;
    try {
      qtyMilli = toQtyMilli(raw);
      if (!item.isLoose && qtyMilli % 1000 !== 0) {
        onError('Packaged items require whole number quantities.');
        return;
      }
    } catch (err: any) {
      onError(err?.message || 'Enter a valid positive quantity');
      return;
    }

    setBusySku(item.productId);
    try {
      await crmApi.quickAdjustWarehouseStock(token, warehouseId, {
        productId: item.productId,
        direction,
        qtyMilli,
        idempotencyKey: `qa_${warehouseId}_${item.sku}_${direction}_${Date.now()}`,
      });
      await loadDetail();
      onMutated(`${direction === 'IN' ? '+' : '-'}${formatWarehouseQty(qtyMilli, item.unit, item.isLoose)} ${item.sku}`);
    } catch (err: any) {
      onError(err?.message || 'Quick adjust failed');
    } finally {
      setBusySku(null);
    }
  };

  const handleSaveSpace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editName.trim()) {
      onError('Warehouse name is required');
      return;
    }
    setSavingSpace(true);
    try {
      await crmApi.updateWarehouse(token, warehouseId, {
        name: editName.trim(),
        spaceTag: editSpaceTag.trim() || null,
        spaceNotes: editNotes.trim() || null,
      });
      await loadDetail();
      onMutated('Warehouse space details saved');
    } catch (err: any) {
      onError(err?.message || 'Failed to update warehouse');
    } finally {
      setSavingSpace(false);
    }
  };

  const handleConfirmReassign = async () => {
    if (!confirmReassignHubId) return;
    try {
      await crmApi.reassignWarehouseHub(token, warehouseId, {
        targetHubId: confirmReassignHubId,
        idempotencyKey: `reassign_${warehouseId}_${confirmReassignHubId}_${Date.now()}`,
      });
      setConfirmReassignHubId(null);
      await loadDetail();
      onMutated('Empty warehouse reassigned to new hub');
    } catch (err: any) {
      setConfirmReassignHubId(null);
      onError(err?.message || 'Failed to reassign warehouse');
    }
  };

  const handleDeactivate = async () => {
    try {
      await crmApi.updateWarehouse(token, warehouseId, { isActive: false });
      setConfirmDeactivate(false);
      onMutated('Warehouse deactivated');
      onClose();
    } catch (err: any) {
      setConfirmDeactivate(false);
      onError(err?.message || 'Failed to deactivate warehouse');
    }
  };

  const wh = detail?.warehouse;
  const items = detail?.items ?? [];
  const ledger = (detail?.ledger ?? []).filter((l) => {
    if (ledgerFilter === 'in') return l.qtyDeltaMilli > 0 && !l.eventType.startsWith('SPLIT') && !l.eventType.startsWith('MOVE');
    if (ledgerFilter === 'out') return l.qtyDeltaMilli < 0 && !l.eventType.startsWith('SPLIT') && !l.eventType.startsWith('MOVE');
    if (ledgerFilter === 'transfer') return l.eventType.startsWith('SPLIT') || l.eventType.startsWith('MOVE');
    return true;
  });

  const canReassignHub = Boolean(wh && !wh.isPrimary && items.length === 0);
  const targetHubObj = hubs.find((h) => h.hubId === confirmReassignHubId);

  return (
    <>
      <ModalCard
        open={open}
        onClose={onClose}
        size="lg"
        icon={<Warehouse size={20} />}
        title={wh?.name || 'Warehouse Inspector'}
        code={wh?.code}
        statusPill={wh?.spaceTag ? <span className="pill badge-packed">{wh.spaceTag}</span> : undefined}
        subtitle={
          wh
            ? `${wh.hubName} (${wh.hubCode}) · Hub Admin: ${wh.adminName || 'Unassigned'} · Staff: ${wh.activeStaffCount} active`
            : 'Loading warehouse...'
        }
        footerLeft={
          <div style={{ display: 'grid', gap: 8, width: '100%' }}>
            {tab === 'stock' && wh && (
              <button
                type="button"
                className="wm-assign-dashed-btn"
                onClick={() => setShowPicker(true)}
              >
                <Plus size={14} />
                <span>Assign Existing Product to {wh.code}</span>
              </button>
            )}
            <span style={{ fontSize: 12, color: 'var(--pos-muted)' }} className="tabular">
              {wh ? `${items.length} SKUs · Total Value: ${formatRupees(wh.totalValuePaise)}` : ''}
            </span>
          </div>
        }
        footerRight={
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Close
          </button>
        }
      >
        <div style={{ display: 'grid', gap: 14 }}>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button
              type="button"
              className={`period-pill ${tab === 'stock' ? 'active' : ''}`}
              onClick={() => setTab('stock')}
            >
              Stored Stock ({items.length})
            </button>
            <button
              type="button"
              className={`period-pill ${tab === 'ledger' ? 'active' : ''}`}
              onClick={() => setTab('ledger')}
            >
              Dataflow Log ({detail?.ledger.length ?? 0})
            </button>
            <button
              type="button"
              className={`period-pill ${tab === 'space' ? 'active' : ''}`}
              onClick={() => setTab('space')}
            >
              Space &amp; Notes
            </button>
          </div>

          {loading && !detail ? (
            <div style={{ padding: 32, textAlign: 'center', color: 'var(--pos-muted)' }}>Loading...</div>
          ) : tab === 'stock' ? (
            items.length === 0 ? (
              <div className="modal-section-card" style={{ padding: 28, textAlign: 'center', color: 'var(--pos-muted)' }}>
                This warehouse is currently empty. Use <strong>Assign Existing Product</strong> below to place stock here.
              </div>
            ) : (
              <div className="table-scroll" style={{ maxHeight: 360 }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>SKU</th>
                      <th>PRODUCT</th>
                      <th className="num-col" style={{ whiteSpace: 'nowrap' }}>STOCK</th>
                      <th className="num-col" style={{ whiteSpace: 'nowrap' }}>RATE</th>
                      <th className="num-col" style={{ whiteSpace: 'nowrap' }}>VALUE</th>
                      <th style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>QUICK ENTRY</th>
                    </tr>
                  </thead>
                  <tbody>
                    {items.map((it) => {
                      const isFlashing = highlightProductId === it.productId;
                      return (
                        <tr key={it.id} className={isFlashing ? 'wm-row-flash' : undefined}>
                          <td>
                            <span className="mono" style={{ fontSize: 11.5, fontWeight: 700 }}>{it.sku}</span>
                          </td>
                          <td>
                            <div style={{ fontWeight: 700, fontSize: 12.5 }}>{it.name}</div>
                            <div style={{ fontSize: 11, color: 'var(--pos-muted)' }}>{it.categoryName}</div>
                          </td>
                          <td className="num-col tabular" style={{ whiteSpace: 'nowrap', fontWeight: 700 }}>
                            {it.displayQty}
                          </td>
                          <td className="num-col tabular" style={{ whiteSpace: 'nowrap' }}>
                            {formatRupees(it.ratePaise)}/{it.unit}
                          </td>
                          <td className="num-col tabular" style={{ whiteSpace: 'nowrap', fontWeight: 700 }}>
                            {formatRupees(it.valuePaise)}
                          </td>
                          <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>
                            <div style={{ display: 'inline-flex', alignItems: 'center', gap: 4 }}>
                              <input
                                ref={(el) => {
                                  inputRefs.current[it.productId] = el;
                                }}
                                type="text"
                                inputMode={it.isLoose ? 'decimal' : 'numeric'}
                                className="input tabular"
                                style={{ width: 64, padding: '4px 6px', fontSize: 12, textAlign: 'center' }}
                                value={quickQty[it.productId] ?? '1'}
                                onChange={(e) => setQuickQty((p) => ({ ...p, [it.productId]: e.target.value }))}
                              />
                              <button
                                type="button"
                                className="wm-quick-btn wm-quick-in"
                                title="Quick Add (+)"
                                disabled={busySku === it.productId}
                                onClick={() => void handleQuickAdjust(it, 'IN')}
                              >
                                <Plus size={13} />
                              </button>
                              <button
                                type="button"
                                className="wm-quick-btn wm-quick-out"
                                title="Quick Deduct (-)"
                                disabled={busySku === it.productId}
                                onClick={() => void handleQuickAdjust(it, 'OUT')}
                              >
                                <Minus size={13} />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )
          ) : tab === 'ledger' ? (
            <div style={{ display: 'grid', gap: 10 }}>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {(
                  [
                    { id: 'all', label: 'All' },
                    { id: 'in', label: 'Inbound' },
                    { id: 'out', label: 'Outbound' },
                    { id: 'transfer', label: 'Move / Split' },
                  ] as const
                ).map((f) => (
                  <button
                    key={f.id}
                    type="button"
                    className={`period-pill ${ledgerFilter === f.id ? 'active' : ''}`}
                    onClick={() => setLedgerFilter(f.id)}
                  >
                    {f.label}
                  </button>
                ))}
              </div>

              <div className="table-scroll" style={{ maxHeight: 340 }}>
                <table className="table">
                  <thead>
                    <tr>
                      <th>TIME</th>
                      <th>EVENT</th>
                      <th>SKU</th>
                      <th className="num-col">CHANGE</th>
                      <th className="num-col">AFTER</th>
                      <th>ACTOR</th>
                    </tr>
                  </thead>
                  <tbody>
                    {ledger.length === 0 ? (
                      <tr>
                        <td colSpan={6} style={{ textAlign: 'center', color: 'var(--pos-muted)', padding: 20 }}>
                          No matching dataflow events.
                        </td>
                      </tr>
                    ) : (
                      ledger.map((l) => (
                        <tr key={l.id}>
                          <td className="tabular" style={{ fontSize: 11.5, whiteSpace: 'nowrap' }}>
                            {new Date(l.createdAt.replace(' ', 'T') + 'Z').toLocaleString('en-IN', {
                              day: '2-digit',
                              month: '2-digit',
                              hour: '2-digit',
                              minute: '2-digit',
                            })}
                          </td>
                          <td>
                            <span className={`pill ${l.qtyDeltaMilli >= 0 ? 'badge-active' : 'badge-preparing'}`}>
                              {EVENT_LABELS[l.eventType] || l.eventType}
                            </span>
                          </td>
                          <td>
                            <span className="mono" style={{ fontSize: 11.5 }}>{l.sku}</span>
                          </td>
                          <td
                            className="num-col tabular"
                            style={{
                              fontWeight: 700,
                              color: l.qtyDeltaMilli >= 0 ? 'var(--pos-sage)' : 'var(--pos-due)',
                              whiteSpace: 'nowrap',
                            }}
                          >
                            {l.qtyDeltaMilli >= 0 ? '+' : ''}
                            {formatWarehouseQty(l.qtyDeltaMilli, l.unit, l.isLoose)}
                          </td>
                          <td className="num-col tabular" style={{ whiteSpace: 'nowrap' }}>
                            {formatWarehouseQty(l.balanceAfterMilli, l.unit, l.isLoose)}
                          </td>
                          <td style={{ fontSize: 11.5 }}>
                            {l.actorCode ? <span className="mono">{l.actorCode}</span> : l.actorName || 'System'}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSaveSpace} className="modal-section-card" style={{ display: 'grid', gap: 12 }}>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: 'var(--pos-muted)', marginBottom: 4 }}>
                    Warehouse Name *
                  </label>
                  <input className="input" value={editName} onChange={(e) => setEditName(e.target.value)} required />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: 'var(--pos-muted)', marginBottom: 4 }}>
                    Space / Utilization Tag
                  </label>
                  <input className="input" value={editSpaceTag} onChange={(e) => setEditSpaceTag(e.target.value)} />
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: 'var(--pos-muted)', marginBottom: 4 }}>
                  Space Notes
                </label>
                <textarea className="input" rows={3} value={editNotes} onChange={(e) => setEditNotes(e.target.value)} />
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, color: 'var(--pos-muted)', marginBottom: 4 }}>
                  Hub Assignment (Empty, Non-Primary Only)
                </label>
                <select
                  className="select"
                  value={wh?.hubId || ''}
                  disabled={!canReassignHub}
                  onChange={(e) => {
                    if (e.target.value && e.target.value !== wh?.hubId) {
                      setConfirmReassignHubId(e.target.value);
                    }
                  }}
                >
                  {hubs.map((h) => (
                    <option key={h.hubId} value={h.hubId}>
                      {h.name} ({h.code})
                    </option>
                  ))}
                </select>
                <div style={{ fontSize: 11.5, color: 'var(--pos-muted)', marginTop: 4 }}>
                  {wh?.isPrimary
                    ? 'Primary warehouses stay permanently linked to their hub.'
                    : items.length > 0
                    ? `Reassignment is locked while this warehouse holds ${items.length} SKU(s). Move stock out via Split/Move or Inventory & Transfers first.`
                    : 'Warehouse is empty — select another hub to reassign this shed.'}
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', paddingTop: 6 }}>
                <button
                  type="button"
                  className="btn btn-outline"
                  style={{ color: 'var(--pos-due)', borderColor: 'rgba(180,67,50,0.35)' }}
                  disabled={Boolean(wh?.isPrimary) || items.length > 0}
                  onClick={() => setConfirmDeactivate(true)}
                >
                  Deactivate Warehouse
                </button>
                <button type="submit" className="btn btn-primary" disabled={savingSpace}>
                  {savingSpace ? 'Saving...' : 'Save Space & Notes'}
                </button>
              </div>
            </form>
          )}
        </div>
      </ModalCard>

      {showPicker && wh && (
        <WarehouseSkuPickerModal
          open={showPicker}
          token={token}
          warehouseId={warehouseId}
          warehouseCode={wh.code}
          onClose={() => setShowPicker(false)}
          onCompleted={(msg) => {
            void loadDetail();
            onMutated(msg);
          }}
          onJumpToSku={(productId) => {
            setTab('stock');
            setHighlightProductId(productId);
            setTimeout(() => {
              inputRefs.current[productId]?.focus();
              inputRefs.current[productId]?.select();
            }, 80);
            setTimeout(() => setHighlightProductId(null), 1800);
          }}
          onError={onError}
        />
      )}

      {confirmReassignHubId && wh && targetHubObj && (
        <ModalCard
          open={true}
          onClose={() => setConfirmReassignHubId(null)}
          size="sm"
          title="Reassign Empty Warehouse"
          subtitle={`Move ${wh.code} (${wh.name}) to ${targetHubObj.name} (${targetHubObj.code})?`}
          footerRight={
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button type="button" className="btn btn-outline" onClick={() => setConfirmReassignHubId(null)}>
                Cancel
              </button>
              <button type="button" className="btn btn-primary" onClick={() => void handleConfirmReassign()}>
                Confirm Reassign
              </button>
            </div>
          }
        >
          <p style={{ fontSize: 13, color: 'var(--pos-charcoal)', margin: 0 }}>
            This empty shed will be linked to <strong>{targetHubObj.name}</strong> with zero stock movement.
          </p>
        </ModalCard>
      )}

      {confirmDeactivate && wh && (
        <ModalCard
          open={true}
          onClose={() => setConfirmDeactivate(false)}
          size="sm"
          title="Deactivate Warehouse"
          subtitle={`Deactivate ${wh.code} (${wh.name})?`}
          footerRight={
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button type="button" className="btn btn-outline" onClick={() => setConfirmDeactivate(false)}>
                Cancel
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => void handleDeactivate()}
              >
                Deactivate
              </button>
            </div>
          }
        >
          <p style={{ fontSize: 13, color: 'var(--pos-charcoal)', margin: 0 }}>
            Historical dataflow ledger entries will be preserved, and this shed will be removed from the active canvas.
          </p>
        </ModalCard>
      )}
    </>
  );
}
