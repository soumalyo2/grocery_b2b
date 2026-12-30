import { useState, useEffect } from 'react';
import { crmApi } from '../services/api';
import { ModalCard } from './ModalCard';
import { fmtInrPaise, pluralizeUnit } from '../utils/formatters';
import { LOOSE_CATEGORY_ID } from '../../../shared/constants/catalogue';

const HUBS = [
  { id: 'loc_kolkata', name: 'Kolkata Central', code: 'KOL' },
  { id: 'loc_howrah', name: 'Howrah Hub', code: 'HWH' },
  { id: 'loc_n24p', name: 'North 24 Parganas', code: 'N24' },
];

const UNIT_OPTIONS = ['Bag', 'Box', 'Carton', 'Crate', 'Tin', 'Bottle', 'Packet', 'Sack'];

const fieldLabelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: 11.5,
  fontWeight: 700,
  color: 'var(--pos-muted)',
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

  // Loose category fields
  const [packLabel, setPackLabel] = useState('Bag');
  const [packPriceHelper, setPackPriceHelper] = useState('');
  const [minLooseQty, setMinLooseQty] = useState('0.25');
  const [looseStep, setLooseStep] = useState('0.001');
  const [allowCustomQty, setAllowCustomQty] = useState(true);
  const [sourceProductId, setSourceProductId] = useState('');
  const [packagedOptions, setPackagedOptions] = useState<Array<{ productId: string; sku: string; name: string }>>([]);

  const isLoose = !useNewCategory && categoryId === LOOSE_CATEGORY_ID;

  useEffect(() => {
    if (!isLoose || packagedOptions.length > 0) return;
    crmApi.getGodownProducts(token, {}).then((res: any) => {
      const seen = new Map<string, { productId: string; sku: string; name: string }>();
      for (const it of res.items || []) {
        if (!it.isLoose && !seen.has(it.productId)) {
          seen.set(it.productId, { productId: it.productId, sku: it.sku, name: it.name });
        }
      }
      setPackagedOptions(Array.from(seen.values()));
    }).catch(() => {});
  }, [isLoose, packagedOptions.length, token]);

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

  const activeAllocations = HUBS.filter((h) => selectedHubs[h.id]).map((h) => {
    const stockVal = Math.max(0, Math.trunc(Number(hubStock[h.id]?.stock || 0)));
    return {
      locationId: h.id,
      initialStockQty: stockVal,
      ...(isLoose ? { initialPackCount: stockVal } : {}),
      lowStockThreshold: Math.max(0, Math.trunc(Number(hubStock[h.id]?.low || 15))),
    };
  });

  const factorNum = Math.max(0.1, Number(factorBase || 1));
  const ratePaise = Math.max(0, Math.round(Number(rateRupees || 0) * 100));
  const perBasePaise = isLoose ? ratePaise : Math.round(ratePaise / factorNum);
  const totalOpeningUnits = activeAllocations.reduce((s, a) => s + a.initialStockQty, 0);
  const totalOpeningValuePaise = isLoose
    ? totalOpeningUnits * Math.round(factorNum * ratePaise)
    : totalOpeningUnits * ratePaise;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim() || !sku.trim()) {
      setError('Product Name and SKU Code are required.');
      return;
    }
    if (activeAllocations.length === 0) {
      setError('Select at least one godown to allocate opening stock.');
      return;
    }
    setSubmitting(true);
    try {
      await crmApi.createProduct(token, {
        name: name.trim(),
        sku: sku.trim().toUpperCase(),
        categoryId: useNewCategory ? undefined : categoryId,
        newCategoryName: useNewCategory ? newCategoryName.trim() : undefined,
        imageKey,
        baseUnit,
        salesUnit: isLoose ? baseUnit : salesUnit,
        conversionFactorMillis: isLoose ? 1000 : Math.round(factorNum * 1000),
        ratePaise,
        minOrderQty: isLoose ? 1 : Math.max(1, Math.trunc(Number(minOrderQty || 1))),
        ...(isLoose
          ? {
              isLoose: true,
              packLabel: packLabel.trim() || 'Bag',
              packSizeMilli: Math.round(factorNum * 1000),
              minQtyMilli: Math.max(1, Math.round(Number(minLooseQty || 0.25) * 1000)),
              qtyStepMilli: Math.max(1, Math.round(Number(looseStep || 0.001) * 1000)),
              allowCustomQty,
              sourceProductId: sourceProductId || null,
            }
          : {}),
        hubAllocations: activeAllocations,
      });
      onCreated(`Created ${name.trim()} (${sku.trim().toUpperCase()}) across ${activeAllocations.length} hub(s)`);
    } catch (err: any) {
      setError(err.message || 'Failed to create product');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalCard
      open={true}
      onClose={onClose}
      size="lg"
      title="Add Godown-Scoped Product"
      subtitle="Only selected godowns will receive inventory and expose this SKU to buyers."
      footerRight={
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Cancel
          </button>
          <button
            type="submit"
            form="add-product-modal-form"
            className="btn btn-primary"
            disabled={submitting || activeAllocations.length === 0}
          >
            {submitting ? 'Creating & Syncing...' : 'Create Product'}
          </button>
        </div>
      }
    >
      {error && <div className="field-error" style={{ fontSize: 12.5 }}>{error}</div>}

      <form id="add-product-modal-form" onSubmit={handleSubmit} style={{ display: 'grid', gap: 14 }}>
        <div className="modal-section-card" style={{ display: 'grid', gap: 10 }}>
          <strong style={{ fontSize: 11.5, textTransform: 'uppercase', color: 'var(--pos-muted)' }}>
            A. Product Identity
          </strong>
          <div>
            <label style={fieldLabelStyle}>Product Name *</label>
            <input
              className="input"
              placeholder="e.g. Toor Dal Premium Sortex"
              value={name}
              onChange={(e) => setName(e.target.value)}
              required
            />
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div style={{ minWidth: 0 }}>
              <label style={fieldLabelStyle}>SKU Code *</label>
              <input
                className="input mono-id"
                placeholder="e.g. PUL-012"
                value={sku}
                onChange={(e) => setSku(e.target.value.toUpperCase())}
                required
              />
            </div>
            <div style={{ minWidth: 0 }}>
              <label style={fieldLabelStyle}>Product Image Preset</label>
              <select className="select" value={imageKey} onChange={(e) => setImageKey(e.target.value)}>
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
                <select className="select" style={{ flex: 1, minWidth: 0 }} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
              ) : (
                <input
                  className="input"
                  style={{ flex: 1, minWidth: 0 }}
                  placeholder="New Category Name"
                  value={newCategoryName}
                  onChange={(e) => setNewCategoryName(e.target.value)}
                  required
                />
              )}
              <button
                type="button"
                className="btn btn-outline"
                style={{ whiteSpace: 'nowrap', flexShrink: 0 }}
                onClick={() => setUseNewCategory((v) => !v)}
              >
                {useNewCategory ? 'Existing' : '+ New Cat'}
              </button>
            </div>
          </div>
        </div>

        <div className="modal-section-card" style={{ display: 'grid', gap: 10 }}>
          <strong style={{ fontSize: 11.5, textTransform: 'uppercase', color: 'var(--pos-muted)' }}>
            {isLoose ? 'B. Loose Pool & Decimal Pricing Rules' : 'B. Wholesale Pricing & Pack Rules'}
          </strong>
          {isLoose ? (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
                <div style={{ minWidth: 0 }}>
                  <label style={fieldLabelStyle}>Base Selling Unit *</label>
                  <select className="select" value={baseUnit} onChange={(e) => setBaseUnit(e.target.value as 'kg' | 'L')}>
                    <option value="kg">kg (kg / g)</option>
                    <option value="L">L (L / ml)</option>
                  </select>
                </div>
                <div style={{ minWidth: 0 }}>
                  <label style={fieldLabelStyle}>Container / Pack Label *</label>
                  <select className="select" value={packLabel} onChange={(e) => setPackLabel(e.target.value)}>
                    {['Bag', 'Tin', 'Drum', 'Sack', 'Can'].map((u) => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                  </select>
                </div>
                <div style={{ minWidth: 0 }}>
                  <label style={fieldLabelStyle}>Size per {packLabel} ({baseUnit}) *</label>
                  <input className="input tabular" type="number" step="0.1" placeholder="25" value={factorBase} onChange={(e) => setFactorBase(e.target.value)} required />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div style={{ minWidth: 0 }}>
                  <label style={fieldLabelStyle}>Rate per {baseUnit} (₹/{baseUnit}) *</label>
                  <input className="input tabular" type="number" step="0.01" placeholder="60" value={rateRupees} onChange={(e) => setRateRupees(e.target.value)} required />
                </div>
                <div style={{ minWidth: 0 }}>
                  <label style={fieldLabelStyle}>Pack Price Helper (₹/{packLabel} → auto-calc)</label>
                  <input
                    className="input tabular"
                    type="number"
                    step="0.01"
                    placeholder={`e.g. ${Math.round(factorNum * Number(rateRupees || 0))}`}
                    value={packPriceHelper}
                    onChange={(e) => {
                      const val = e.target.value;
                      setPackPriceHelper(val);
                      const num = Number(val);
                      if (Number.isFinite(num) && num > 0 && factorNum > 0) {
                        setRateRupees((num / factorNum).toFixed(2));
                      }
                    }}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10, alignItems: 'end' }}>
                <div style={{ minWidth: 0 }}>
                  <label style={fieldLabelStyle}>Min Buy Qty ({baseUnit}) *</label>
                  <input className="input tabular" type="number" step="0.05" value={minLooseQty} onChange={(e) => setMinLooseQty(e.target.value)} required />
                </div>
                <div style={{ minWidth: 0 }}>
                  <label style={fieldLabelStyle}>Step Increment</label>
                  <select className="select" value={looseStep} onChange={(e) => setLooseStep(e.target.value)}>
                    <option value="0.001">Any gram/ml (0.001)</option>
                    <option value="0.1">0.1 {baseUnit}</option>
                    <option value="0.25">0.25 {baseUnit}</option>
                    <option value="0.5">0.5 {baseUnit}</option>
                    <option value="1">1 {baseUnit}</option>
                  </select>
                </div>
                <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 600, paddingBottom: 8, cursor: 'pointer' }}>
                  <input type="checkbox" checked={allowCustomQty} onChange={(e) => setAllowCustomQty(e.target.checked)} />
                  Allow custom decimal qty
                </label>
              </div>

              <div style={{ minWidth: 0 }}>
                <label style={fieldLabelStyle}>Linked Packaged SKU (Optional — for Break Open Pack)</label>
                <select className="select" value={sourceProductId} onChange={(e) => setSourceProductId(e.target.value)}>
                  <option value="">None (Standalone Loose Pool)</option>
                  {packagedOptions.map((p) => (
                    <option key={p.productId} value={p.productId}>{p.sku} — {p.name}</option>
                  ))}
                </select>
              </div>

              <div className="pill badge-preparing tabular" style={{ justifyContent: 'center', padding: '6px 12px' }}>
                1 {packLabel} = {factorNum} {baseUnit} · {fmtInrPaise(ratePaise)}/{baseUnit} ({fmtInrPaise(Math.round(factorNum * ratePaise))}/{packLabel} eq.)
              </div>
            </>
          ) : (
            <>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
                <div style={{ minWidth: 0 }}>
                  <label style={fieldLabelStyle}>Type of Unit *</label>
                  <select className="select" value={salesUnit} onChange={(e) => setSalesUnit(e.target.value)}>
                    {UNIT_OPTIONS.map((u) => (
                      <option key={u} value={u}>{u}</option>
                    ))}
                  </select>
                </div>
                <div style={{ minWidth: 0 }}>
                  <label style={fieldLabelStyle}>Weight / Vol. Unit</label>
                  <select className="select" value={baseUnit} onChange={(e) => setBaseUnit(e.target.value as 'kg' | 'L')}>
                    <option value="kg">kg</option>
                    <option value="L">L</option>
                  </select>
                </div>
                <div style={{ minWidth: 0 }}>
                  <label style={fieldLabelStyle}>Size per Unit *</label>
                  <input className="input tabular" type="number" step="0.1" placeholder="25" value={factorBase} onChange={(e) => setFactorBase(e.target.value)} required />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div style={{ minWidth: 0 }}>
                  <label style={fieldLabelStyle}>Wholesale Price (₹ / {salesUnit}) *</label>
                  <input className="input tabular" type="number" step="0.01" placeholder="2950" value={rateRupees} onChange={(e) => setRateRupees(e.target.value)} required />
                </div>
                <div style={{ minWidth: 0 }}>
                  <label style={fieldLabelStyle}>Min. Order Qty (MOQ) *</label>
                  <input className="input tabular" type="number" min="1" placeholder="1" value={minOrderQty} onChange={(e) => setMinOrderQty(e.target.value)} required />
                </div>
              </div>

              <div className="pill badge-preparing tabular" style={{ justifyContent: 'center', padding: '6px 12px' }}>
                {factorNum} {baseUnit} {salesUnit} · {fmtInrPaise(perBasePaise)}/{baseUnit} = {fmtInrPaise(ratePaise)}/{salesUnit}
              </div>
            </>
          )}
        </div>

        <div className="modal-section-card" style={{ display: 'grid', gap: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ fontSize: 11.5, textTransform: 'uppercase', color: 'var(--pos-muted)' }}>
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
              <div key={h.id} style={{ padding: 10, borderRadius: 10, border: '1px solid var(--pos-border)', background: 'var(--pos-surface)' }}>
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
                    <div style={{ minWidth: 0 }}>
                      <label style={fieldLabelStyle}>Opening Stock ({pluralizeUnit(salesUnit)}) *</label>
                      <input
                        className="input tabular"
                        type="number"
                        min="0"
                        placeholder="100"
                        value={hubStock[h.id]?.stock || '0'}
                        onChange={(e) =>
                          setHubStock((p) => ({ ...p, [h.id]: { ...p[h.id], stock: e.target.value } }))
                        }
                      />
                    </div>
                    <div style={{ minWidth: 0 }}>
                      <label style={fieldLabelStyle}>Low-Stock Alert Qty</label>
                      <input
                        className="input tabular"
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

          <div className="pill badge-active tabular" style={{ justifyContent: 'center', padding: '6px 12px' }}>
            Adding to {activeAllocations.length} of {HUBS.length} hubs · Opening Stock Value: {fmtInrPaise(totalOpeningValuePaise)} ({totalOpeningUnits} × {fmtInrPaise(ratePaise)})
          </div>
        </div>
      </form>
    </ModalCard>
  );
}
