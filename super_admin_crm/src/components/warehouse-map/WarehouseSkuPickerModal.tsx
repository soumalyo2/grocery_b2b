import { useCallback, useEffect, useState } from 'react';
import { ArrowRight, PackagePlus, Search } from 'lucide-react';
import { ModalCard } from '../ModalCard';
import { crmApi, formatRupees } from '../../services/api';
import { DEMO_CATEGORIES } from '../../../../shared/constants/catalogue';
import { computeStockValuePaise, formatWarehouseQty, toQtyMilli } from '../../../../shared/utils/warehouseQty';
import type { WarehousePickerSku } from '../../../../shared/types/warehouseMap';

interface Props {
  open: boolean;
  token: string;
  warehouseId: string;
  warehouseCode: string;
  onClose: () => void;
  onCompleted: (msg: string) => void;
  onJumpToSku: (productId: string) => void;
  onError: (msg: string) => void;
}

export function WarehouseSkuPickerModal({
  open,
  token,
  warehouseId,
  warehouseCode,
  onClose,
  onCompleted,
  onJumpToSku,
  onError,
}: Props) {
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('ALL');
  const [items, setItems] = useState<WarehousePickerSku[]>([]);
  const [loading, setLoading] = useState(false);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  // Assign state (UNASSIGNED)
  const [assignQty, setAssignQty] = useState('1');
  const [assignLooseMode, setAssignLooseMode] = useState<'pack' | 'base'>('pack');

  // Split / Move state (IN_OTHER_WH)
  const [sourceWhId, setSourceWhId] = useState('');
  const [transferMode, setTransferMode] = useState<'SPLIT' | 'MOVE_ALL'>('SPLIT');
  const [transferQty, setTransferQty] = useState('1');
  const [submitting, setSubmitting] = useState(false);

  const loadPicker = useCallback(async () => {
    if (!open) return;
    setLoading(true);
    try {
      const res = await crmApi.searchWarehouseSkuPicker(token, warehouseId, search.trim() || undefined, category);
      setItems(res.items || []);
    } catch (err: any) {
      onError(err?.message || 'Failed to load master SKU picker');
    } finally {
      setLoading(false);
    }
  }, [open, token, warehouseId, search, category, onError]);

  useEffect(() => {
    const t = setTimeout(() => {
      void loadPicker();
    }, 150);
    return () => clearTimeout(t);
  }, [loadPicker]);

  const selectSku = (item: WarehousePickerSku) => {
    if (item.status === 'IN_THIS_WH') return;
    if (expandedId === item.productId) {
      setExpandedId(null);
      return;
    }
    setExpandedId(item.productId);
    setAssignQty('1');
    setAssignLooseMode('pack');
    setTransferMode('SPLIT');
    if (item.sources.length > 0) {
      setSourceWhId(item.sources[0].warehouseId);
      const srcQty = item.sources[0].qtyMilli / 1000;
      setTransferQty(String(item.isLoose ? Math.min(1, srcQty) : Math.min(1, Math.floor(srcQty))));
    }
  };

  const handleAssign = async (item: WarehousePickerSku) => {
    try {
      let qtyMilli = 0;
      if (item.isLoose && assignLooseMode === 'pack') {
        const packs = Math.trunc(Number(assignQty));
        if (!Number.isInteger(packs) || packs <= 0) {
          onError('Enter a valid positive integer container count.');
          return;
        }
        qtyMilli = packs * (item.packSizeMilli || 25000);
      } else {
        qtyMilli = toQtyMilli(assignQty);
        if (!item.isLoose && qtyMilli % 1000 !== 0) {
          onError('Packaged SKUs require whole number quantities.');
          return;
        }
      }
      setSubmitting(true);
      await crmApi.assignProductToWarehouse(token, warehouseId, {
        productId: item.productId,
        qtyMilli,
        idempotencyKey: `assign_${warehouseCode}_${item.sku}_${Date.now()}`,
      });
      onCompleted(`Assigned ${formatWarehouseQty(qtyMilli, item.unit, item.isLoose)} of ${item.sku} to ${warehouseCode}`);
      onClose();
    } catch (err: any) {
      onError(err?.message || 'Failed to assign SKU');
    } finally {
      setSubmitting(false);
    }
  };

  const handleTransfer = async (item: WarehousePickerSku) => {
    const src = item.sources.find((s) => s.warehouseId === sourceWhId) || item.sources[0];
    if (!src) return;
    try {
      const qtyMilli = transferMode === 'MOVE_ALL' ? src.qtyMilli : toQtyMilli(transferQty);
      if (!item.isLoose && transferMode === 'SPLIT' && qtyMilli % 1000 !== 0) {
        onError('Packaged SKUs require whole number split quantities.');
        return;
      }
      if (qtyMilli <= 0 || qtyMilli > src.qtyMilli) {
        onError(`Quantity must be between 0 and ${formatWarehouseQty(src.qtyMilli, item.unit, item.isLoose)}.`);
        return;
      }
      setSubmitting(true);
      await crmApi.transferBetweenWarehouses(token, {
        sourceWarehouseId: src.warehouseId,
        targetWarehouseId: warehouseId,
        productId: item.productId,
        qtyMilli,
        mode: transferMode,
        idempotencyKey: `split_${src.code}_${warehouseCode}_${item.sku}_${Date.now()}`,
      });
      onCompleted(
        `${transferMode === 'MOVE_ALL' ? 'Moved' : 'Split'} ${formatWarehouseQty(qtyMilli, item.unit, item.isLoose)} of ${item.sku} from ${src.code} → ${warehouseCode}`
      );
      onClose();
    } catch (err: any) {
      onError(err?.message || 'Failed to transfer stock between warehouses');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalCard
      open={open}
      onClose={onClose}
      size="md"
      icon={<PackagePlus size={20} />}
      title={`Assign Existing Product to ${warehouseCode}`}
      subtitle="Search master catalogue SKUs — assign unassigned stock or split/move from another shed in this hub"
      footerRight={
        <button type="button" className="btn btn-outline" onClick={onClose}>
          Close
        </button>
      }
    >
      <div style={{ display: 'grid', gap: 12 }}>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <div style={{ position: 'relative', flex: 1 }}>
            <Search size={14} style={{ position: 'absolute', left: 10, top: 11, color: 'var(--pos-muted)' }} />
            <input
              className="input"
              style={{ paddingLeft: 32 }}
              placeholder="Search master SKU or product name..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              autoFocus
            />
          </div>
        </div>

        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          <button
            type="button"
            className={`period-pill ${category === 'ALL' ? 'active' : ''}`}
            onClick={() => setCategory('ALL')}
          >
            All
          </button>
          {DEMO_CATEGORIES.map((c) => {
            const shortLabel =
              c.id === 'cat_pulses'
                ? 'Dal'
                : c.id === 'cat_miniket_rice'
                ? 'Rice'
                : c.id === 'cat_edible_oils'
                ? 'Oils'
                : c.id === 'cat_staples'
                ? 'Staples'
                : c.id === 'cat_basmati_kamini'
                ? 'Basmati'
                : c.name;
            return (
              <button
                key={c.id}
                type="button"
                className={`period-pill ${category === c.id ? 'active' : ''}`}
                onClick={() => setCategory(c.id)}
              >
                {shortLabel}
              </button>
            );
          })}
        </div>

        {loading && items.length === 0 ? (
          <div style={{ padding: 24, textAlign: 'center', color: 'var(--pos-muted)' }}>Loading catalogue...</div>
        ) : items.length === 0 ? (
          <div style={{ padding: 24, textAlign: 'center', color: 'var(--pos-muted)' }}>No matching SKUs found.</div>
        ) : (
          <div style={{ display: 'grid', gap: 8 }}>
            {items.map((item) => {
              const isExpanded = expandedId === item.productId;
              const src = item.sources.find((s) => s.warehouseId === sourceWhId) || item.sources[0];

              // Preview math for UNASSIGNED
              let previewAssignMilli = 0;
              if (item.status === 'UNASSIGNED' && isExpanded) {
                try {
                  previewAssignMilli =
                    item.isLoose && assignLooseMode === 'pack'
                      ? Math.max(0, Math.trunc(Number(assignQty) || 0)) * (item.packSizeMilli || 25000)
                      : toQtyMilli(assignQty || 0);
                } catch {
                  previewAssignMilli = 0;
                }
              }

              // Preview math for IN_OTHER_WH
              let previewMoveMilli = 0;
              if (item.status === 'IN_OTHER_WH' && isExpanded && src) {
                try {
                  previewMoveMilli = transferMode === 'MOVE_ALL' ? src.qtyMilli : toQtyMilli(transferQty || 0);
                } catch {
                  previewMoveMilli = 0;
                }
              }

              return (
                <div
                  key={item.productId}
                  className="modal-section-card"
                  style={{ padding: '10px 12px', display: 'grid', gap: 10 }}
                >
                  <div
                    onClick={() => selectSku(item)}
                    style={{
                      display: 'flex',
                      justifyContent: 'space-between',
                      alignItems: 'center',
                      gap: 10,
                      cursor: item.status === 'IN_THIS_WH' ? 'default' : 'pointer',
                    }}
                  >
                    <div style={{ minWidth: 0 }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                        <span className="mono" style={{ fontSize: 11.5, fontWeight: 700, padding: '2px 6px', borderRadius: 5, background: 'var(--pos-bg)', border: '1px solid var(--pos-border)' }}>
                          {item.sku}
                        </span>
                        <strong style={{ fontSize: 13, color: 'var(--pos-charcoal)' }}>{item.name}</strong>
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--pos-muted)', marginTop: 2 }} className="tabular">
                        {item.categoryName} · {formatRupees(item.ratePaise)}/{item.unit}
                      </div>
                    </div>

                    <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexShrink: 0 }}>
                      {item.status === 'UNASSIGNED' && (
                        <span className="pill badge-packed">Unassigned</span>
                      )}
                      {item.status === 'IN_OTHER_WH' && src && (
                        <span className="pill badge-preparing">
                          In {src.code} · {formatWarehouseQty(src.qtyMilli, item.unit, item.isLoose)}
                        </span>
                      )}
                      {item.status === 'IN_THIS_WH' && (
                        <>
                          <span className="pill badge-active">
                            Already in {warehouseCode} ({formatWarehouseQty(item.currentQtyMilli, item.unit, item.isLoose)})
                          </span>
                          <button
                            type="button"
                            className="btn btn-outline"
                            style={{ padding: '4px 9px', fontSize: 11.5 }}
                            onClick={(e) => {
                              e.stopPropagation();
                              onJumpToSku(item.productId);
                              onClose();
                            }}
                          >
                            Adjust qty <ArrowRight size={12} />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  {isExpanded && item.status === 'UNASSIGNED' && (
                    <div style={{ paddingTop: 8, borderTop: '1px solid var(--pos-border)', display: 'grid', gap: 8 }}>
                      {item.isLoose && (
                        <div style={{ display: 'flex', gap: 6 }}>
                          <button
                            type="button"
                            className={`period-pill ${assignLooseMode === 'pack' ? 'active' : ''}`}
                            onClick={() => setAssignLooseMode('pack')}
                          >
                            Container ({item.packLabel || 'Bag'}s)
                          </button>
                          <button
                            type="button"
                            className={`period-pill ${assignLooseMode === 'base' ? 'active' : ''}`}
                            onClick={() => setAssignLooseMode('base')}
                          >
                            Direct ({item.unit})
                          </button>
                        </div>
                      )}
                      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                        <div style={{ flex: '1 1 160px' }}>
                          <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--pos-muted)', marginBottom: 4 }}>
                            Opening Qty ({item.isLoose && assignLooseMode === 'pack' ? item.packLabel || 'Bag' : item.unit})
                          </label>
                          <input
                            className="input tabular"
                            type="number"
                            step={item.isLoose && assignLooseMode === 'base' ? '0.001' : '1'}
                            min={item.isLoose && assignLooseMode === 'base' ? '0.001' : '1'}
                            value={assignQty}
                            onChange={(e) => setAssignQty(e.target.value)}
                          />
                        </div>
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={submitting || previewAssignMilli <= 0}
                          onClick={() => void handleAssign(item)}
                        >
                          {submitting ? 'Assigning...' : `Assign ${item.sku} to ${warehouseCode}`}
                        </button>
                      </div>
                      {previewAssignMilli > 0 && (
                        <div style={{ fontSize: 11.5, color: 'var(--pos-sage)', fontWeight: 700 }} className="tabular">
                          Adding {formatWarehouseQty(previewAssignMilli, item.unit, item.isLoose)} · Value:{' '}
                          {formatRupees(computeStockValuePaise(previewAssignMilli, item.ratePaise, item.isLoose))}
                        </div>
                      )}
                    </div>
                  )}

                  {isExpanded && item.status === 'IN_OTHER_WH' && src && (
                    <div style={{ paddingTop: 8, borderTop: '1px solid var(--pos-border)', display: 'grid', gap: 8 }}>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', alignItems: 'center' }}>
                        <button
                          type="button"
                          className={`period-pill ${transferMode === 'SPLIT' ? 'active' : ''}`}
                          onClick={() => setTransferMode('SPLIT')}
                        >
                          Split Partial Qty
                        </button>
                        <button
                          type="button"
                          className={`period-pill ${transferMode === 'MOVE_ALL' ? 'active' : ''}`}
                          onClick={() => {
                            setTransferMode('MOVE_ALL');
                            setTransferQty(String(src.qtyMilli / 1000));
                          }}
                        >
                          Move All ({formatWarehouseQty(src.qtyMilli, item.unit, item.isLoose)})
                        </button>
                        {item.sources.length > 1 && (
                          <select
                            className="select"
                            style={{ width: 'auto', minWidth: 160 }}
                            value={src.warehouseId}
                            onChange={(e) => setSourceWhId(e.target.value)}
                          >
                            {item.sources.map((s) => (
                              <option key={s.warehouseId} value={s.warehouseId}>
                                From {s.code} ({formatWarehouseQty(s.qtyMilli, item.unit, item.isLoose)})
                              </option>
                            ))}
                          </select>
                        )}
                      </div>

                      <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end', flexWrap: 'wrap' }}>
                        {transferMode === 'SPLIT' && (
                          <div style={{ flex: '1 1 160px' }}>
                            <label style={{ display: 'block', fontSize: 11, fontWeight: 700, color: 'var(--pos-muted)', marginBottom: 4 }}>
                              Split Qty ({item.unit})
                            </label>
                            <input
                              className="input tabular"
                              type="number"
                              step={item.isLoose ? '0.001' : '1'}
                              min={item.isLoose ? '0.001' : '1'}
                              value={transferQty}
                              onChange={(e) => setTransferQty(e.target.value)}
                            />
                          </div>
                        )}
                        <button
                          type="button"
                          className="btn btn-primary"
                          disabled={submitting || previewMoveMilli <= 0 || previewMoveMilli > src.qtyMilli}
                          onClick={() => void handleTransfer(item)}
                        >
                          {submitting
                            ? 'Moving...'
                            : transferMode === 'MOVE_ALL'
                            ? `Move All to ${warehouseCode}`
                            : `Split to ${warehouseCode}`}
                        </button>
                      </div>

                      {previewMoveMilli > 0 && previewMoveMilli <= src.qtyMilli && (
                        <div style={{ fontSize: 11.5, color: 'var(--pos-steel)', fontWeight: 700 }} className="tabular">
                          {src.code}: {formatWarehouseQty(src.qtyMilli, item.unit, item.isLoose)} →{' '}
                          {formatWarehouseQty(src.qtyMilli - previewMoveMilli, item.unit, item.isLoose)} | {warehouseCode}: 0 →{' '}
                          {formatWarehouseQty(previewMoveMilli, item.unit, item.isLoose)}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </ModalCard>
  );
}
