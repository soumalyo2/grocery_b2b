import { useEffect, useState } from 'react';
import { AlertTriangle, Boxes, Clock, PackagePlus, Trash2 } from 'lucide-react';
import { adminApi, exportRowsToCsv, formatRupees } from '../services/api';
import { DetailModal } from './DetailModal';
import { formatUnitQty } from '../utils/unitFormat';

const SALES_UNIT_OPTIONS = ['Bag', 'Sack', 'Tin', 'Carton', 'Piece', 'Box', 'Crate', 'Bottle', 'Packet', 'Pouch'];
const ADJUST_REASONS = [
  'New Purchase / Received from Supplier',
  'Damaged / Spoiled',
  'Manual Count Correction',
  'Return from Customer',
  'Cleared / Reset Stock',
  'Other (specify in note)',
];

export function ProductStockDetailModal({
  token,
  item,
  categories,
  location,
  isSuperAdmin,
  initialEditMode = false,
  onClose,
  onSuccess,
}: {
  token: string;
  item: any;
  categories: { id: string; name: string }[];
  location: { id: string; name: string; code: string };
  isSuperAdmin: boolean;
  initialEditMode?: boolean;
  onClose: () => void;
  onSuccess: (msg: string) => void;
}) {
  const [editMode, setEditMode] = useState(initialEditMode);
  const [editName, setEditName] = useState(item.name);
  const [editCatId, setEditCatId] = useState(item.categoryId);
  const [editUnit, setEditUnit] = useState(item.salesUnit);
  const [editWeight, setEditWeight] = useState(String(item.unitWeightKg ?? item.conversionFactorMillis / 1000));
  const [editRate, setEditRate] = useState(String((item.ratePaise / 100).toFixed(2)));
  const [editReorder, setEditReorder] = useState(String(item.lowStockThreshold ?? 15));
  const [confirmUnitWarn, setConfirmUnitWarn] = useState(false);

  const [mode, setMode] = useState<'add' | 'remove' | 'set_exact'>('add');
  const [qtyStr, setQtyStr] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');

  const [clearConfirm, setClearConfirm] = useState(false);
  const [clearReason, setClearReason] = useState('Cleared / Reset Stock');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const avail = item.availableSalesQty ?? 0;
  const reserved = item.reservedSalesQty ?? 0;
  const totalOnHand = avail + reserved;
  const availableValuePaise = avail * (item.ratePaise ?? 0);
  const totalValueInclReservedPaise = totalOnHand * (item.ratePaise ?? 0);

  const parsedQty = qtyStr.trim() === '' ? null : Number(qtyStr);
  const isWholePositive =
    parsedQty !== null && Number.isInteger(parsedQty) && (mode === 'set_exact' ? parsedQty >= 0 : parsedQty > 0);

  let previewNextAvail = avail;
  let previewDelta = 0;
  let qtyBlockedReason: string | null = null;

  if (parsedQty !== null) {
    if (!Number.isInteger(parsedQty) || parsedQty < 0) {
      qtyBlockedReason = 'Enter a whole non-negative number';
    } else if (mode === 'add') {
      previewDelta = parsedQty;
      previewNextAvail = avail + parsedQty;
    } else if (mode === 'remove') {
      if (parsedQty > avail) {
        qtyBlockedReason = `Cannot remove ${parsedQty}; only ${formatUnitQty(avail, item.salesUnit)} available`;
      } else {
        previewDelta = -parsedQty;
        previewNextAvail = avail - parsedQty;
      }
    } else {
      if (parsedQty < reserved) {
        qtyBlockedReason = `Physical count (${parsedQty}) cannot be below reserved (${formatUnitQty(reserved, item.salesUnit)})`;
      } else {
        previewNextAvail = parsedQty - reserved;
        previewDelta = previewNextAvail - avail;
      }
    }
  }

  const isOtherReason = reason === 'Other (specify in note)';
  const canSubmitStock =
    !submitting &&
    isWholePositive &&
    !qtyBlockedReason &&
    Boolean(reason) &&
    (!isOtherReason || note.trim().length >= 2);

  const handleSaveDetails = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const weightNum = Number(editWeight);
    const rateNum = Number(editRate);
    const reorderNum = Math.trunc(Number(editReorder));
    if (!(weightNum > 0) || !(rateNum > 0) || reorderNum < 0) {
      setError('Unit weight and rate must be > 0, reorder level >= 0');
      return;
    }
    const unitChanged =
      editUnit !== item.salesUnit || Math.abs(weightNum - Number(item.unitWeightKg || 0)) > 0.001;
    if (unitChanged && totalOnHand > 0 && !confirmUnitWarn) {
      setConfirmUnitWarn(true);
      return;
    }

    setSubmitting(true);
    try {
      await adminApi.patchSkuDetails(token, item.sku, location.id, {
        ...(isSuperAdmin ? { product_name: editName.trim(), category: editCatId } : {}),
        sales_unit: editUnit,
        unit_weight_kg: weightNum,
        godown_rate: rateNum,
        reorder_level: reorderNum,
        reason: 'Updated product & unit details',
      });
      onSuccess(`Updated ${item.sku} details`);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to update details');
    } finally {
      setSubmitting(false);
    }
  };

  const handleUpdateStock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmitStock || parsedQty === null) return;
    setError(null);
    setSubmitting(true);
    try {
      await adminApi.adjustSkuStock(token, item.sku, location.id, {
        mode,
        quantity: parsedQty,
        reason,
        note: note.trim() || undefined,
      });
      onSuccess(
        `Updated ${item.sku}: ${formatUnitQty(avail, item.salesUnit)} → ${formatUnitQty(previewNextAvail, item.salesUnit)}`
      );
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to update stock');
    } finally {
      setSubmitting(false);
    }
  };

  const handleClearStock = async () => {
    setError(null);
    setSubmitting(true);
    try {
      await adminApi.clearSkuStock(token, item.sku, location.id, {
        reason: clearReason,
        note: note.trim() || 'Cleared available stock to 0',
      });
      onSuccess(`Cleared available stock for ${item.sku} to 0`);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to clear stock');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDeleteSku = async () => {
    setError(null);
    setSubmitting(true);
    try {
      await adminApi.deleteSku(token, item.sku, location.id);
      onSuccess(`Archived ${item.sku} (${item.name})`);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to archive product');
    } finally {
      setSubmitting(false);
    }
  };

  const badgeText = item.isOutOfStock ? 'Out of Stock' : item.isLowStock ? 'Low Stock' : 'In Stock';
  const badgeClass = item.isOutOfStock
    ? 'pill badge-due'
    : item.isLowStock
    ? 'pill badge-preparing'
    : 'pill badge-active';

  const unitLower = (item.salesUnit || 'unit').toLowerCase();

  return (
    <DetailModal
      open={true}
      onClose={onClose}
      title={item.name}
      subtitle={`${item.salesUnit} (${item.unitWeightKg} ${item.baseUnit}) · ${location.name}`}
      metaLine={`SKU: ${item.sku}`}
      badgeText={badgeText}
      badgeClassName={badgeClass}
      icon={<Boxes size={20} />}
      maxWidth={780}
      kpis={[
        {
          label: 'AVAILABLE',
          value: formatUnitQty(avail, item.salesUnit),
          valueColor: item.isOutOfStock ? 'var(--pos-due)' : item.isLowStock ? '#9A6D27' : 'var(--pos-sage)',
        },
        {
          label: 'RESERVED',
          value: formatUnitQty(reserved, item.salesUnit),
        },
        {
          label: 'UNIT RATE',
          value: formatRupees(item.ratePaise),
        },
        {
          label: 'AVAILABLE VALUE',
          value: formatRupees(availableValuePaise),
          title: reserved > 0 ? `Total incl. reserved: ${formatRupees(totalValueInclReservedPaise)}` : undefined,
        },
      ]}
    >
      {reserved > 0 && (
        <div style={{ fontSize: 11.5, color: 'var(--pos-muted)', textAlign: 'right', marginTop: -8 }}>
          Total incl. reserved: <strong className="tabular">{formatRupees(totalValueInclReservedPaise)}</strong>
        </div>
      )}

      {error && (
        <div className="pill badge-due" style={{ display: 'block', padding: '10px 12px', borderRadius: 10 }}>
          {error}
        </div>
      )}

      {/* B. Product & Unit Details Card */}
      <div className="card" style={{ padding: '16px 18px' }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
          <strong style={{ fontSize: 13, color: 'var(--pos-navy)' }}>Product &amp; Unit Details</strong>
          <button
            type="button"
            className="btn btn-outline"
            style={{ padding: '5px 10px', fontSize: 11.5 }}
            onClick={() => {
              setEditMode((v) => !v);
              setConfirmUnitWarn(false);
            }}
          >
            {editMode ? 'Cancel Edit' : 'Edit Details'}
          </button>
        </div>

        {!editMode ? (
          <div className="profile-info-grid">
            <div>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--pos-muted)' }}>SKU (LOCKED)</div>
              <div style={{ fontSize: 12.5, fontWeight: 700 }}>{item.sku}</div>
            </div>
            <div>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--pos-muted)' }}>CATEGORY</div>
              <div style={{ fontSize: 12.5, fontWeight: 600 }}>{item.categoryName}</div>
            </div>
            <div>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--pos-muted)' }}>SALES UNIT</div>
              <div style={{ fontSize: 12.5, fontWeight: 600 }}>{item.salesUnit}</div>
            </div>
            <div>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--pos-muted)' }}>UNIT WEIGHT ({item.baseUnit})</div>
              <div className="tabular" style={{ fontSize: 12.5, fontWeight: 600 }}>{item.unitWeightKg} {item.baseUnit}</div>
            </div>
            <div>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--pos-muted)' }}>REORDER LEVEL</div>
              <div className="tabular" style={{ fontSize: 12.5, fontWeight: 600 }}>{formatUnitQty(item.lowStockThreshold, item.salesUnit)}</div>
            </div>
            <div>
              <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--pos-muted)' }}>GODOWN / HUB</div>
              <div style={{ fontSize: 12.5, fontWeight: 600 }}>{location.name}</div>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSaveDetails} style={{ display: 'grid', gap: 10 }}>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, marginBottom: 4 }}>SKU (Locked)</label>
                <input className="input" style={{ width: '100%', opacity: 0.65 }} value={item.sku} disabled />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, marginBottom: 4 }}>Product Name</label>
                <input
                  className="input"
                  style={{ width: '100%' }}
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  disabled={!isSuperAdmin}
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, marginBottom: 4 }}>Category</label>
                <select
                  className="select"
                  style={{ width: '100%' }}
                  value={editCatId}
                  onChange={(e) => setEditCatId(e.target.value)}
                  disabled={!isSuperAdmin}
                >
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              </div>
            </div>

            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: 10 }}>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, marginBottom: 4 }}>Sales Unit</label>
                <select className="select" style={{ width: '100%' }} value={editUnit} onChange={(e) => setEditUnit(e.target.value)}>
                  {SALES_UNIT_OPTIONS.map((u) => (
                    <option key={u} value={u}>{u}</option>
                  ))}
                </select>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, marginBottom: 4 }}>Unit Weight ({item.baseUnit})</label>
                <input className="input" type="number" step="0.1" style={{ width: '100%' }} value={editWeight} onChange={(e) => setEditWeight(e.target.value)} required />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, marginBottom: 4 }}>Unit Rate (₹)</label>
                <input className="input" type="number" step="0.01" style={{ width: '100%' }} value={editRate} onChange={(e) => setEditRate(e.target.value)} required />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 11, fontWeight: 700, marginBottom: 4 }}>Low Stock Alert</label>
                <input className="input" type="number" min="0" style={{ width: '100%' }} value={editReorder} onChange={(e) => setEditReorder(e.target.value)} required />
              </div>
            </div>

            {confirmUnitWarn && (
              <div className="pill badge-preparing" style={{ display: 'block', padding: '8px 12px', borderRadius: 8 }}>
                Warning: Changing Sales Unit or Unit Weight while {formatUnitQty(totalOnHand, item.salesUnit)} are on hand will rescale pack display. Click Save Details again to confirm.
              </div>
            )}

            <div>
              <button type="submit" className="btn btn-primary" disabled={submitting}>
                {submitting ? 'Saving...' : confirmUnitWarn ? 'Confirm & Save Details' : 'Save Details'}
              </button>
            </div>
          </form>
        )}
      </div>

      {/* C. Update Stock Card (No Delta terminology!) */}
      <div className="card" style={{ padding: '16px 18px' }}>
        <strong style={{ display: 'block', fontSize: 13, color: 'var(--pos-navy)', marginBottom: 12 }}>
          Update Stock
        </strong>

        <form onSubmit={handleUpdateStock} style={{ display: 'grid', gap: 12 }}>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            {(
              [
                { id: 'add', label: '+ Add Stock' },
                { id: 'remove', label: '- Remove Stock' },
                { id: 'set_exact', label: '= Set Exact Count' },
              ] as const
            ).map((btn) => {
              const active = mode === btn.id;
              return (
                <button
                  key={btn.id}
                  type="button"
                  onClick={() => {
                    setMode(btn.id);
                    setQtyStr('');
                  }}
                  style={{
                    flex: '1 1 140px',
                    padding: '8px 12px',
                    borderRadius: 10,
                    fontSize: 12.5,
                    fontWeight: 700,
                    cursor: 'pointer',
                    border: active ? '1px solid var(--pos-navy)' : '1px solid var(--pos-border)',
                    background: active ? 'var(--pos-navy)' : 'var(--pos-bg)',
                    color: active ? '#FFFFFF' : 'var(--pos-charcoal)',
                  }}
                >
                  {btn.label}
                </button>
              );
            })}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>
                {mode === 'add'
                  ? `How many ${unitLower}s to add?`
                  : mode === 'remove'
                  ? `How many ${unitLower}s to remove?`
                  : `What is the exact physical count on hand (incl. reserved)?`}
              </label>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <input
                  className="input tabular"
                  type="number"
                  min={mode === 'set_exact' ? 0 : 1}
                  step="1"
                  style={{ flex: 1 }}
                  placeholder="Enter whole number..."
                  value={qtyStr}
                  onChange={(e) => setQtyStr(e.target.value)}
                />
                <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--pos-muted)' }}>{item.salesUnit}s</span>
              </div>
            </div>

            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>
                Reason *
              </label>
              <select className="select" style={{ width: '100%' }} value={reason} onChange={(e) => setReason(e.target.value)} required>
                <option value="">Select reason...</option>
                {ADJUST_REASONS.map((r) => (
                  <option key={r} value={r}>{r}</option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>
              Note {isOtherReason ? '(Required for Other) *' : '(Optional)'}
            </label>
            <input
              className="input"
              style={{ width: '100%' }}
              placeholder="e.g. Invoice #104, 2 torn bags"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              required={isOtherReason}
            />
          </div>

          {qtyBlockedReason ? (
            <div className="pill badge-due" style={{ display: 'block', padding: '8px 12px', borderRadius: 10 }}>
              {qtyBlockedReason}
            </div>
          ) : isWholePositive ? (
            <div className="pill badge-active tabular" style={{ justifyContent: 'center', padding: '8px 12px', borderRadius: 10 }}>
              Preview: {formatUnitQty(avail, item.salesUnit)} ──► {formatUnitQty(previewNextAvail, item.salesUnit)} (
              {previewDelta >= 0 ? '+' : ''}
              {formatUnitQty(previewDelta, item.salesUnit)})
            </div>
          ) : null}

          <div>
            <button type="submit" className="btn btn-primary" disabled={!canSubmitStock}>
              {submitting ? 'Updating...' : 'Update Stock'}
            </button>
          </div>
        </form>
      </div>

      {/* D. Modal Danger Zone */}
      <div
        className="card"
        style={{
          padding: '14px 18px',
          borderColor: 'rgba(180, 67, 50, 0.28)',
          background: 'rgba(180, 67, 50, 0.03)',
          display: 'grid',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 800, color: 'var(--pos-due)' }}>
          <AlertTriangle size={15} />
          Danger Zone
        </div>

        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
          {!clearConfirm ? (
            <button
              type="button"
              className="btn btn-outline"
              style={{ borderColor: 'var(--pos-due)', color: 'var(--pos-due)' }}
              onClick={() => setClearConfirm(true)}
            >
              Clear Stock (Set to 0)
            </button>
          ) : (
            <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
              <input
                className="input"
                style={{ width: 220 }}
                value={clearReason}
                onChange={(e) => setClearReason(e.target.value)}
                placeholder="Reason..."
              />
              <button type="button" className="btn btn-danger" disabled={submitting} onClick={() => void handleClearStock()}>
                Confirm Clear to 0
              </button>
              <button type="button" className="btn btn-outline" onClick={() => setClearConfirm(false)}>
                Cancel
              </button>
            </div>
          )}

          {isSuperAdmin && (
            <button
              type="button"
              className="btn btn-danger"
              disabled={submitting || reserved > 0}
              title={
                reserved > 0
                  ? `Cannot delete ${item.sku} — ${formatUnitQty(reserved, item.salesUnit)} is reserved for an active order.`
                  : 'Archive this product from godown catalog'
              }
              onClick={() => void handleDeleteSku()}
            >
              <Trash2 size={14} />
              Delete Product
            </button>
          )}
        </div>
        {isSuperAdmin && reserved > 0 && (
          <div style={{ fontSize: 11.5, color: 'var(--pos-due)' }}>
            Cannot delete {item.sku} — {formatUnitQty(reserved, item.salesUnit)} is reserved for an active order. Fulfill or cancel that order first.
          </div>
        )}
      </div>
    </DetailModal>
  );
}

export function ReceiveStockModal({
  token,
  items,
  location,
  onClose,
  onSuccess,
}: {
  token: string;
  items: any[];
  location: { id: string; name: string; code: string };
  onClose: () => void;
  onSuccess: (msg: string) => void;
}) {
  const [sku, setSku] = useState(items[0]?.sku || '');
  const [qty, setQty] = useState('');
  const [unitMode, setUnitMode] = useState<'pack' | 'base'>('pack');
  const [batchNo, setBatchNo] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const selected = items.find((i) => i.sku === sku);
  const isLoose = Boolean(selected?.isLoose);
  const packLabel = selected?.packLabel || 'Bag';
  const packSizeBase = Number(((selected?.packSizeMilli || 25000) / 1000).toFixed(3));
  const currentAvail = selected?.availableSalesQty ?? 0;
  const parsedNum = Number(qty);
  const parsedQty = isLoose && unitMode === 'base' ? parsedNum : Math.trunc(parsedNum);
  const unitLabel = isLoose ? (unitMode === 'pack' ? packLabel : selected?.baseUnit || 'kg') : (selected?.salesUnit || 'Unit');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = isLoose && unitMode === 'base' ? Number(qty) : Math.trunc(Number(qty));
    if (!sku || !Number.isFinite(num) || !(num > 0)) {
      setError('Select a SKU and enter a positive quantity');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      await adminApi.receiveStock(token, location.id, {
        sku,
        quantity: num,
        unit_mode: isLoose ? unitMode : undefined,
        reason: 'New Purchase / Received from Supplier',
        note: note.trim() || undefined,
        batch_no: batchNo.trim() || undefined,
        expiry_date: expiryDate || undefined,
      });
      const addedText = isLoose && unitMode === 'pack'
        ? `${num} ${packLabel} (+${(num * packSizeBase).toFixed(3)} ${selected?.baseUnit})`
        : formatUnitQty(num, unitLabel);
      onSuccess(`Received +${addedText} for ${sku}`);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to receive stock');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <DetailModal
      open={true}
      onClose={onClose}
      title="Receive Stock (GRN)"
      subtitle={`Record supplier stock-in for ${location.name} (${location.code})`}
      badgeText="GRN Stock-In"
      badgeClassName="pill badge-active"
      icon={<PackagePlus size={20} />}
      maxWidth={640}
      footerActions={
        <button type="submit" form="receive-stock-form" className="btn btn-primary" disabled={submitting}>
          {submitting ? 'Recording...' : 'Confirm Receive Stock'}
        </button>
      }
    >
      {error && (
        <div className="pill badge-due" style={{ display: 'block', padding: '8px 12px' }}>
          {error}
        </div>
      )}
      <form id="receive-stock-form" onSubmit={handleSubmit} className="card" style={{ padding: '16px 18px', display: 'grid', gap: 12 }}>
        <div>
          <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Product / SKU *</label>
          <select className="select" style={{ width: '100%' }} value={sku} onChange={(e) => setSku(e.target.value)}>
            {items.map((it) => (
              <option key={it.sku} value={it.sku}>
                {it.sku} — {it.name} (Avail: {formatUnitQty(it.availableSalesQty, it.salesUnit)})
              </option>
            ))}
          </select>
        </div>

        {isLoose && (
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: '8px 10px', borderRadius: 8, background: 'var(--pos-bg)', border: '1px solid var(--pos-border)' }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--pos-charcoal)' }}>
              Loose Pool Input Mode (1 {packLabel} = {packSizeBase} {selected?.baseUnit})
            </span>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className={`period-pill ${unitMode === 'pack' ? 'active' : ''}`}
                onClick={() => setUnitMode('pack')}
              >
                Add by {packLabel}s
              </button>
              <button
                type="button"
                className={`period-pill ${unitMode === 'base' ? 'active' : ''}`}
                onClick={() => setUnitMode('base')}
              >
                Add direct {selected?.baseUnit}
              </button>
            </div>
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>
              Quantity ({unitLabel}) *
            </label>
            <input
              className="input"
              type="number"
              min={isLoose && unitMode === 'base' ? '0.001' : '1'}
              step={isLoose && unitMode === 'base' ? '0.001' : '1'}
              style={{ width: '100%' }}
              value={qty}
              onChange={(e) => setQty(e.target.value)}
              required
            />
          </div>
          <div>
            <label
              style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}
              title="Used for oldest-expiry-first picking"
            >
              Batch No (optional) <span style={{ color: '#666B75', fontWeight: 500 }} title="Used for oldest-expiry-first picking">ⓘ</span>
            </label>
            <input
              className="input"
              style={{ width: '100%' }}
              placeholder="e.g. B-402"
              title="Used for oldest-expiry-first picking"
              value={batchNo}
              onChange={(e) => setBatchNo(e.target.value)}
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>
              Expiry Date (optional)
            </label>
            <input className="input" type="date" style={{ width: '100%' }} value={expiryDate} onChange={(e) => setExpiryDate(e.target.value)} />
            <div style={{ fontSize: 11, color: '#666B75', marginTop: 3 }}>Format: DD / MM / YYYY</div>
          </div>
        </div>

        {selected && qty.trim() !== '' && Number.isFinite(parsedQty) && parsedQty > 0 && (
          <div
            style={{
              padding: '8px 12px',
              borderRadius: 8,
              background: '#ECF5EE',
              border: '1px solid #C3DEC9',
              fontSize: 12.5,
              fontWeight: 700,
              color: '#2D6A3E',
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            Preview: {formatUnitQty(currentAvail, unitLabel)} → {formatUnitQty(currentAvail + parsedQty, unitLabel)} (+{formatUnitQty(parsedQty, unitLabel)})
          </div>
        )}

        <div>
          <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Supplier / GRN Note</label>
          <input className="input" style={{ width: '100%' }} placeholder="e.g. Supplier Bill #408" value={note} onChange={(e) => setNote(e.target.value)} />
        </div>
      </form>
    </DetailModal>
  );
}

export function ClearWholeTableModal({
  token,
  items,
  location,
  initialMode = 'stock_only',
  onClose,
  onCleared,
}: {
  token: string;
  items: any[];
  location: { id: string; name: string; code: string };
  initialMode?: 'stock_only' | 'archive_products';
  onClose: () => void;
  onCleared: (msg: string) => void;
}) {
  const [mode, setMode] = useState<'stock_only' | 'archive_products'>(initialMode);
  const [backupDownloaded, setBackupDownloaded] = useState(false);
  const [confirmText, setConfirmText] = useState('');
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const expectedPhrase =
    mode === 'stock_only'
      ? `CLEAR ${location.code.toUpperCase()} STOCK`
      : `DELETE ${location.code.toUpperCase()} INVENTORY`;
  const isConfirmed =
    backupDownloaded &&
    confirmText.trim().toUpperCase() === expectedPhrase &&
    reason.trim().length >= 2;

  const handleDownloadBackup = () => {
    exportRowsToCsv(
      `backup-${location.code}-${new Date().toISOString().slice(0, 10)}.csv`,
      ['SKU', 'Product', 'Unit', 'Rate (INR)', 'Available', 'Reserved'],
      items.map((i) => [
        i.sku,
        i.name,
        i.salesUnit,
        (i.ratePaise / 100).toFixed(2),
        i.availableSalesQty,
        i.reservedSalesQty,
      ])
    );
    setBackupDownloaded(true);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isConfirmed) return;
    setSubmitting(true);
    setError(null);
    try {
      const res =
        mode === 'archive_products'
          ? await adminApi.deleteAllGodown(token, {
              godown_id: location.id,
              confirm_text: confirmText.trim(),
              reason: reason.trim(),
              note: note.trim() || undefined,
            })
          : await adminApi.clearAllGodown(token, {
              godown_id: location.id,
              mode: 'stock_only',
              confirm_text: confirmText.trim(),
              reason: reason.trim(),
              note: note.trim() || undefined,
            });
      const skipMsg =
        res.skippedSkus.length > 0
          ? ` (${res.skippedSkus.length} skipped due to active reservations: ${res.skippedSkus.join(', ')})`
          : '';
      onCleared(
        `${mode === 'archive_products' ? 'Archived' : 'Cleared'} ${res.clearedCount} SKUs in ${location.name}${skipMsg}`
      );
      onClose();
    } catch (err: any) {
      setError(err.message || 'Operation failed');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <DetailModal
      open={true}
      onClose={onClose}
      title={mode === 'archive_products' ? `Delete Hub Inventory (${location.code})` : `Clear All Stock (${location.code})`}
      subtitle={`Scoped strictly to ${location.name} (${location.code})`}
      badgeText="Hub Destructive Action"
      badgeClassName="pill badge-due"
      icon={<AlertTriangle size={20} />}
      maxWidth={680}
      footerActions={
        <button
          type="submit"
          form="clear-whole-form"
          className="btn btn-danger"
          disabled={!isConfirmed || submitting}
        >
          {submitting
            ? 'Processing...'
            : mode === 'archive_products'
            ? `Delete ${location.code} Inventory`
            : `Clear ${location.code} Stock`}
        </button>
      }
    >
      {error && (
        <div className="pill badge-due" style={{ display: 'block', padding: '10px 12px' }}>
          {error}
        </div>
      )}
      <div
        style={{
          padding: '10px 14px',
          borderRadius: 10,
          background: '#FDF0EE',
          border: '1px solid #F2CBC4',
          color: '#B44332',
          fontSize: 12.5,
        }}
      >
        <strong>Affects ONLY {location.name} ({location.code}). Other godowns are untouched.</strong>
      </div>
      <form id="clear-whole-form" onSubmit={handleSubmit} className="card" style={{ padding: '16px 18px', display: 'grid', gap: 14 }}>
        <div style={{ display: 'grid', gap: 8 }}>
          <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, cursor: 'pointer', fontSize: 12.5 }}>
            <input
              type="radio"
              checked={mode === 'stock_only'}
              onChange={() => {
                setMode('stock_only');
                setConfirmText('');
              }}
            />
            <span>
              <strong>Clear All Stock ({location.code}):</strong> Sets <code>available_qty = 0</code> for every active SKU in this godown only; keeps product rows, prices, and active reserved stock intact.
            </span>
          </label>
          <label style={{ display: 'flex', alignItems: 'flex-start', gap: 8, cursor: 'pointer', fontSize: 12.5 }}>
            <input
              type="radio"
              checked={mode === 'archive_products'}
              onChange={() => {
                setMode('archive_products');
                setConfirmText('');
              }}
            />
            <span>
              <strong>Delete Hub Inventory ({location.code}):</strong> Soft-deletes/archives every SKU in this godown where <code>reserved_qty = 0</code> (skips reserved SKUs). Recoverable via View / Restore Archived.
            </span>
          </label>
        </div>

        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, padding: 10, borderRadius: 10, background: 'var(--pos-bg)', border: '1px solid var(--pos-border)' }}>
          <span style={{ fontSize: 12 }}>
            <strong>Step 1 (Required):</strong> Download CSV backup before proceeding ({items.length} SKUs)
          </span>
          <button type="button" className="btn btn-outline" onClick={handleDownloadBackup}>
            {backupDownloaded ? 'Backup Downloaded ✓' : 'Download CSV Backup'}
          </button>
        </div>

        <div>
          <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>
            Step 2: Type <code>{expectedPhrase}</code> to confirm *
          </label>
          <input
            className="input"
            style={{ width: '100%' }}
            value={confirmText}
            onChange={(e) => setConfirmText(e.target.value)}
            placeholder={expectedPhrase}
            required
          />
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Reason *</label>
            <input className="input" style={{ width: '100%' }} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Annual stock reset" required />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Optional Note</label>
            <input className="input" style={{ width: '100%' }} value={note} onChange={(e) => setNote(e.target.value)} placeholder="Optional audit note" />
          </div>
        </div>
      </form>
    </DetailModal>
  );
}

export function ReservationsPopoverModal({
  token,
  item,
  location,
  onClose,
}: {
  token: string;
  item: any;
  location: { id: string; name: string; code: string };
  onClose: () => void;
}) {
  const [data, setData] = useState<{ holds: any[]; batches: any[] }>({ holds: [], batches: [] });
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    adminApi
      .getSkuReservations(token, item.sku, location.id)
      .then((res) => setData({ holds: res.holds || [], batches: res.batches || [] }))
      .catch(() => {})
      .finally(() => setLoading(false));
  }, [token, item.sku, location.id]);

  const totalPhysical = (item.availableSalesQty ?? 0) + (item.reservedSalesQty ?? 0);

  return (
    <DetailModal
      open={true}
      onClose={onClose}
      title={`${item.name} (${item.sku})`}
      subtitle={`Active Reservations & FEFO Batches · ${location.name}`}
      badgeText={`Reserved: ${formatUnitQty(item.reservedSalesQty, item.salesUnit)}`}
      badgeClassName="pill badge-preparing"
      icon={<Clock size={20} />}
      maxWidth={700}
      kpis={[
        { label: 'AVAILABLE', value: formatUnitQty(item.availableSalesQty, item.salesUnit) },
        { label: 'RESERVED', value: formatUnitQty(item.reservedSalesQty, item.salesUnit), valueColor: '#9A6D27' },
        { label: 'PHYSICAL ON HAND', value: formatUnitQty(totalPhysical, item.salesUnit) },
        { label: 'ACTIVE HOLDS', value: String(data.holds.length) },
      ]}
    >
      <div className="card" style={{ padding: '16px 18px' }}>
        <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--pos-navy)', marginBottom: 10 }}>
          Pending Orders Holding Stock
        </div>
        {loading ? (
          <div style={{ fontSize: 12.5, color: 'var(--pos-muted)' }}>Loading active holds...</div>
        ) : data.holds.length === 0 ? (
          <div style={{ fontSize: 12.5, color: 'var(--pos-muted)' }}>No active order reservations found.</div>
        ) : (
          <div style={{ display: 'grid', gap: 8 }}>
            {data.holds.map((h) => (
              <div
                key={h.bookingId}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: 'var(--pos-bg)',
                  border: '1px solid var(--pos-border)',
                  fontSize: 12.5,
                }}
              >
                <div>
                  <div style={{ fontWeight: 700 }}>{h.bookingNumber} · {h.buyerName}</div>
                  <div style={{ fontSize: 11, color: 'var(--pos-muted)' }}>
                    Status: {h.status}
                    {h.holdExpiresAt ? ` · Hold expires ${new Date(h.holdExpiresAt).toLocaleString('en-IN')}` : ''}
                  </div>
                </div>
                <span className="pill badge-preparing tabular">{formatUnitQty(h.qty, h.salesUnit)}</span>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="card" style={{ padding: '16px 18px' }}>
        <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--pos-navy)', marginBottom: 10 }}>
          FEFO Batches ({data.batches.length})
        </div>
        {data.batches.length === 0 ? (
          <div style={{ fontSize: 12.5, color: 'var(--pos-muted)' }}>No batch-tracked lots recorded yet.</div>
        ) : (
          <div style={{ display: 'grid', gap: 8 }}>
            {data.batches.map((b) => (
              <div
                key={b.id}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  padding: '8px 12px',
                  borderRadius: 8,
                  background: 'var(--pos-bg)',
                  border: '1px solid var(--pos-border)',
                  fontSize: 12,
                }}
              >
                <span>
                  <strong>Batch {b.batchNo}</strong>
                  {b.expiryDate ? ` · Exp: ${b.expiryDate}` : ''}
                </span>
                <strong className="tabular">{formatUnitQty(b.qty, item.salesUnit)}</strong>
              </div>
            ))}
          </div>
        )}
      </div>
    </DetailModal>
  );
}

export function BreakOpenPackModal({
  token,
  looseItem,
  sourceItem,
  location,
  onClose,
  onSuccess,
}: {
  token: string;
  looseItem: any;
  sourceItem: any | null;
  location: { id: string; name: string; code: string };
  onClose: () => void;
  onSuccess: (msg: string) => void;
}) {
  const [packCount, setPackCount] = useState('1');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const count = Math.trunc(Number(packCount || 0));
  const packLabel = looseItem.packLabel || 'Bag';
  const packSizeBase = Number(((looseItem.packSizeMilli || 25000) / 1000).toFixed(3));
  const addedBase = count > 0 ? Number((count * packSizeBase).toFixed(3)) : 0;
  const srcAvail = Number(sourceItem?.availableSalesQty ?? 0);
  const looseAvail = Number(looseItem.availableSalesQty ?? 0);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!Number.isInteger(count) || count <= 0) {
      setError('Enter a valid positive integer pack count.');
      return;
    }
    if (sourceItem && count > srcAvail) {
      setError(`Only ${srcAvail} ${packLabel}(s) available in packaged SKU ${sourceItem.sku}.`);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await adminApi.breakPack(token, location.id, {
        looseProductId: looseItem.productId,
        packCount: count,
        idempotencyKey: `bp_${location.code}_${looseItem.sku}_${Date.now()}`,
      });
      onSuccess(
        `Broke open ${count} ${packLabel}(s) → +${(res.addedMilli / 1000).toFixed(3)} ${looseItem.baseUnit} added to ${looseItem.sku}`
      );
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to break open pack');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <DetailModal
      open={true}
      onClose={onClose}
      title="Break Open Pack → Loose Pool"
      subtitle={`${looseItem.sku} — ${looseItem.name} (${location.name} · ${location.code})`}
      badgeText="Pack-to-Loose"
      badgeClassName="pill badge-active"
      icon={<PackagePlus size={20} />}
      maxWidth={560}
      footerActions={
        <button type="submit" form="break-pack-form" className="btn btn-primary" disabled={submitting || !sourceItem}>
          {submitting ? 'Transferring...' : 'Confirm Break Open Pack'}
        </button>
      }
    >
      {error && (
        <div className="pill badge-due" style={{ display: 'block', padding: '8px 12px' }}>
          {error}
        </div>
      )}
      <form id="break-pack-form" onSubmit={handleSubmit} className="card" style={{ padding: '16px 18px', display: 'grid', gap: 12 }}>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <div style={{ padding: '10px 12px', borderRadius: 8, background: 'var(--pos-bg)', border: '1px solid var(--pos-border)' }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--pos-muted)' }}>Packaged Source SKU</div>
            <div style={{ fontSize: 13, fontWeight: 800, marginTop: 2 }}>
              {sourceItem ? `${sourceItem.sku} — ${sourceItem.name}` : 'Source SKU not found in hub'}
            </div>
            <div style={{ fontSize: 12, color: 'var(--pos-sage)', fontWeight: 700, marginTop: 4 }} className="tabular">
              Available: {sourceItem ? `${srcAvail} ${packLabel}(s)` : '—'}
            </div>
          </div>
          <div style={{ padding: '10px 12px', borderRadius: 8, background: 'var(--pos-bg)', border: '1px solid var(--pos-border)' }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--pos-muted)' }}>Target Loose Pool</div>
            <div style={{ fontSize: 13, fontWeight: 800, marginTop: 2 }}>{looseItem.sku} — {looseItem.name}</div>
            <div style={{ fontSize: 12, color: 'var(--pos-steel)', fontWeight: 700, marginTop: 4 }} className="tabular">
              Current Pool: {looseAvail.toFixed(3)} {looseItem.baseUnit}
            </div>
          </div>
        </div>

        <div>
          <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>
            Number of {packLabel}s to Break Open (1 {packLabel} = {packSizeBase} {looseItem.baseUnit}) *
          </label>
          <input
            className="input tabular"
            type="number"
            min="1"
            step="1"
            value={packCount}
            onChange={(e) => setPackCount(e.target.value)}
            required
          />
        </div>

        {count > 0 && (
          <div style={{ padding: '10px 12px', borderRadius: 8, background: '#ECF5EE', border: '1px solid #C3DEC9', fontSize: 12.5, fontWeight: 700, color: '#2D6A3E' }} className="tabular">
            Preview: Packaged {srcAvail} → {Math.max(0, srcAvail - count)} {packLabel}(s) · Loose Pool {looseAvail.toFixed(3)} → {(looseAvail + addedBase).toFixed(3)} {looseItem.baseUnit} (+{addedBase.toFixed(3)} {looseItem.baseUnit})
          </div>
        )}
      </form>
    </DetailModal>
  );
}
