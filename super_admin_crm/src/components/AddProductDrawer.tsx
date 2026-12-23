import { useState } from 'react';
import { crmApi, formatRupees } from '../services/api';

const HUBS = [
  { id: 'loc_kolkata', name: 'Kolkata Central', code: 'KOL' },
  { id: 'loc_howrah', name: 'Howrah Hub', code: 'HWH' },
  { id: 'loc_n24p', name: 'North 24 Parganas', code: 'N24' },
];

const UNIT_OPTIONS = ['Bag', 'Box', 'Carton', 'Crate', 'Tin', 'Bottle', 'Packet', 'Sack'];

const fieldLabelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: 11,
  fontWeight: 700,
  color: 'var(--slate)',
  marginBottom: 4,
};

export function AddProductDrawer({
  token,
  categories,
  onClose,
  onCreated,
}: {
  token: string;
  categories: { id: string; name: string }[];
  onClose: () => void;
  onCreated: (msg: string) => void;
}) {
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [categoryId, setCategoryId] = useState(categories[0]?.id || 'cat_pulses');
  const [useNewCategory, setUseNewCategory] = useState(false);
  const [newCategoryName, setNewCategoryName] = useState('');
  const [imageKey, setImageKey] = useState('pulses');

  const [salesUnit, setSalesUnit] = useState('Bag');
  const [baseUnit, setBaseUnit] = useState<'kg' | 'L'>('kg');
  const [factorBase, setFactorBase] = useState('25');
  const [rateRupees, setRateRupees] = useState('2950');
  const [minOrderQty, setMinOrderQty] = useState('1');

  const [selectedHubs, setSelectedHubs] = useState<Record<string, boolean>>({
    loc_kolkata: true,
    loc_howrah: true,
    loc_n24p: true,
  });
  const [hubStock, setHubStock] = useState<Record<string, { stock: string; low: string }>>({
    loc_kolkata: { stock: '100', low: '15' },
    loc_howrah: { stock: '100', low: '15' },
    loc_n24p: { stock: '100', low: '15' },
  });

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeAllocations = HUBS.filter((h) => selectedHubs[h.id]).map((h) => ({
    locationId: h.id,
    initialStockQty: Math.max(0, Math.trunc(Number(hubStock[h.id]?.stock || 0))),
    lowStockThreshold: Math.max(0, Math.trunc(Number(hubStock[h.id]?.low || 15))),
  }));

  const ratePaise = Math.max(0, Math.round(Number(rateRupees || 0) * 100));
  const factorNum = Math.max(0.1, Number(factorBase || 1));
  const perBasePaise = Math.round(ratePaise / factorNum);
  const totalOpeningUnits = activeAllocations.reduce((s, a) => s + a.initialStockQty, 0);
  const totalOpeningValuePaise = totalOpeningUnits * ratePaise;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (activeAllocations.length === 0) {
      setError('Select at least one target godown.');
      return;
    }
    setError(null);
    setSubmitting(true);
    try {
      const idempotencyKey = `sa_prod_${sku.trim().toUpperCase()}_${Date.now()}`;
      const res = await crmApi.createProduct(token, {
        sku: sku.trim().toUpperCase(),
        name: name.trim(),
        categoryId: useNewCategory ? undefined : categoryId,
        newCategoryName: useNewCategory ? newCategoryName.trim() : undefined,
        salesUnit: salesUnit.trim(),
        baseUnit,
        conversionFactorMillis: Math.round(factorNum * 1000),
        ratePaise,
        minOrderQty: Math.max(1, Math.trunc(Number(minOrderQty || 1))),
        imageKey,
        idempotencyKey,
        allocations: activeAllocations,
      });
      onCreated(`SKU ${res.sku} added and synced across ${res.items.length} hub(s).`);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to create product');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <div className="drawer" onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <div>
            <h2 style={{ fontSize: 18, fontWeight: 800 }}>+ Add Godown-Scoped Product</h2>
            <p style={{ fontSize: 12, color: 'var(--slate)' }}>
              Only selected godowns will receive inventory and expose this SKU to buyers.
            </p>
          </div>
          <button type="button" className="btn btn-outline" onClick={onClose}>Close</button>
        </div>

        {error && (
          <div style={{ background: 'var(--terracotta-soft)', color: 'var(--terracotta)', padding: 10, borderRadius: 10, fontSize: 12.5, fontWeight: 700, marginBottom: 12 }}>
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} style={{ display: 'grid', gap: 14 }}>
          <div className="card" style={{ display: 'grid', gap: 10 }}>
            <strong style={{ fontSize: 12, textTransform: 'uppercase', color: 'var(--slate)' }}>
              A. Product Identity
            </strong>
            <div>
              <label style={fieldLabelStyle}>Product Name *</label>
              <input
                className="input"
                style={{ width: '100%' }}
                placeholder="e.g. Toor Dal Premium Sortex"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
              />
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div>
                <label style={fieldLabelStyle}>SKU Code *</label>
                <input
                  className="input"
                  style={{ width: '100%' }}
                  placeholder="e.g. PUL-012"
                  value={sku}
                  onChange={(e) => setSku(e.target.value.toUpperCase())}
                  required
                />
              </div>
              <div>
                <label style={fieldLabelStyle}>Product Image Preset</label>
                <select className="select" style={{ width: '100%' }} value={imageKey} onChange={(e) => setImageKey(e.target.value)}>
                  <option value="pulses">Pulses Photo</option>
                  <option value="rice_miniket">Miniket Rice Photo</option>
                  <option value="rice_basmati">Basmati Rice Photo</option>
                  <option value="oil">Edible Oil Photo</option>
                  <option value="staples">Staples Photo</option>
                </select>
              </div>
            </div>
            <div>
              <label style={fieldLabelStyle}>Category *</label>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                {!useNewCategory ? (
                  <select className="select" style={{ flex: 1 }} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                    {categories.map((c) => (
                      <option key={c.id} value={c.id}>{c.name}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    className="input"
                    style={{ flex: 1 }}
                    placeholder="New Category Name"
                    value={newCategoryName}
                    onChange={(e) => setNewCategoryName(e.target.value)}
                    required
                  />
                )}
                <button
                  type="button"
                  className="btn btn-outline"
                  onClick={() => setUseNewCategory((v) => !v)}
                >
                  {useNewCategory ? 'Existing' : '+ New Cat'}
                </button>
              </div>
            </div>
          </div>

          <div className="card" style={{ display: 'grid', gap: 10 }}>
            <strong style={{ fontSize: 12, textTransform: 'uppercase', color: 'var(--slate)' }}>
              B. Wholesale Pricing & Pack Rules
            </strong>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 8 }}>
              <div>
                <label style={fieldLabelStyle}>Type of Unit *</label>
                <select className="select" style={{ width: '100%' }} value={salesUnit} onChange={(e) => setSalesUnit(e.target.value)}>
                  {UNIT_OPTIONS.map((u) => (
                    <option key={u} value={u}>{u}</option>
                  ))}
                </select>
              </div>
              <div>
                <label style={fieldLabelStyle}>Weight / Vol. Unit</label>
                <select className="select" style={{ width: '100%' }} value={baseUnit} onChange={(e) => setBaseUnit(e.target.value as 'kg' | 'L')}>
                  <option value="kg">kg</option>
                  <option value="L">L</option>
                </select>
              </div>
              <div>
                <label style={fieldLabelStyle}>Size per Unit *</label>
                <input className="input" style={{ width: '100%' }} type="number" step="0.1" placeholder="25" value={factorBase} onChange={(e) => setFactorBase(e.target.value)} required />
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
              <div>
                <label style={fieldLabelStyle}>Wholesale Price (₹ / {salesUnit}) *</label>
                <input className="input" style={{ width: '100%' }} type="number" step="0.01" placeholder="2950" value={rateRupees} onChange={(e) => setRateRupees(e.target.value)} required />
              </div>
              <div>
                <label style={fieldLabelStyle}>Min. Order Qty (MOQ) *</label>
                <input className="input" style={{ width: '100%' }} type="number" min="1" placeholder="1" value={minOrderQty} onChange={(e) => setMinOrderQty(e.target.value)} required />
              </div>
            </div>
            <div className="pill pill-pending" style={{ textAlign: 'center' }}>
              {factorNum} {baseUnit} {salesUnit} · {formatRupees(perBasePaise)}/{baseUnit} = {formatRupees(ratePaise)}/{salesUnit}
            </div>
          </div>

          <div className="card" style={{ display: 'grid', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong style={{ fontSize: 12, textTransform: 'uppercase', color: 'var(--slate)' }}>
                C. Target Godown Allocation
              </strong>
              <div style={{ display: 'flex', gap: 6 }}>
                <button
                  type="button"
                  className="period-pill"
                  onClick={() => setSelectedHubs({ loc_kolkata: true, loc_howrah: true, loc_n24p: true })}
                >
                  Select All
                </button>
                <button
                  type="button"
                  className="period-pill"
                  onClick={() => setSelectedHubs({ loc_kolkata: false, loc_howrah: false, loc_n24p: false })}
                >
                  Clear
                </button>
              </div>
            </div>

            {HUBS.map((h) => {
              const checked = !!selectedHubs[h.id];
              return (
                <div key={h.id} style={{ padding: 10, borderRadius: 10, border: '1px solid var(--border)', background: 'var(--bg-base)' }}>
                  <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={(e) => setSelectedHubs((p) => ({ ...p, [h.id]: e.target.checked }))}
                    />
                    <span>{h.name} ({h.code})</span>
                  </label>
                  {checked && (
                    <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8, marginTop: 8 }}>
                      <div>
                        <label style={fieldLabelStyle}>Opening Stock ({salesUnit}s) *</label>
                        <input
                          className="input"
                          style={{ width: '100%' }}
                          type="number"
                          min="0"
                          placeholder="100"
                          value={hubStock[h.id]?.stock || '0'}
                          onChange={(e) =>
                            setHubStock((p) => ({ ...p, [h.id]: { ...p[h.id], stock: e.target.value } }))
                          }
                        />
                      </div>
                      <div>
                        <label style={fieldLabelStyle}>Low-Stock Alert Qty</label>
                        <input
                          className="input"
                          style={{ width: '100%' }}
                          type="number"
                          min="0"
                          placeholder="15"
                          value={hubStock[h.id]?.low || '15'}
                          onChange={(e) =>
                            setHubStock((p) => ({ ...p, [h.id]: { ...p[h.id], low: e.target.value } }))
                          }
                        />
                      </div>
                    </div>
                  )}
                </div>
              );
            })}

            <div className="pill pill-accepted" style={{ textAlign: 'center' }}>
              Adding to {activeAllocations.length} of 3 hubs · Opening Stock Value: {formatRupees(totalOpeningValuePaise)} ({totalOpeningUnits} × {formatRupees(ratePaise)})
            </div>
          </div>

          <button
            type="submit"
            className="btn btn-primary"
            style={{ justifyContent: 'center', padding: '12px' }}
            disabled={submitting || activeAllocations.length === 0}
          >
            {submitting ? 'Creating & Syncing...' : 'Create & Sync Product'}
          </button>
        </form>
      </div>
    </div>
  );
}
