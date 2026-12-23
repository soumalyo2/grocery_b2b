import { useCallback, useEffect, useState } from 'react';
import { crmApi, formatRupees } from '../services/api';
import type { ItemRateBaseUnit, ItemRateUnitType } from '../../../shared/types';

interface ManageUnitRatesDrawerProps {
  token: string;
  product: { productId: string; sku: string; name: string; baseUnit: string };
  onClose: () => void;
  onSaved: (msg: string) => void;
}

const UNIT_TYPES: ItemRateUnitType[] = ['BOX', 'BAG', 'KG', 'G', 'LITER', 'ML', 'PIECE'];

export function ManageUnitRatesDrawer({
  token,
  product,
  onClose,
  onSaved,
}: ManageUnitRatesDrawerProps) {
  const [rates, setRates] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState<string | null>(null);

  const [unitType, setUnitType] = useState<ItemRateUnitType>('KG');
  const [isLoose, setIsLoose] = useState(true);
  const [baseUnit, setBaseUnit] = useState<ItemRateBaseUnit>(product.baseUnit === 'L' ? 'liter' : 'kg');
  const [conversionFactor, setConversionFactor] = useState('1');
  const [priceRupees, setPriceRupees] = useState('');
  const [hsnCode, setHsnCode] = useState('');
  const [gstRate, setGstRate] = useState('0');
  const [saving, setSaving] = useState(false);

  const loadRates = useCallback(async () => {
    setLoading(true);
    try {
      const res = await crmApi.getItemRates(token, product.productId);
      setRates(res.itemRates || []);
    } catch (e: any) {
      setErr(e.message || 'Failed to load item rates');
    } finally {
      setLoading(false);
    }
  }, [token, product.productId]);

  useEffect(() => {
    void loadRates();
  }, [loadRates]);

  const handleAddRate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    const sellingPricePaise = Math.round(Number(priceRupees || 0) * 100);
    const factor = Number(conversionFactor || 0);
    if (!(factor > 0) || !(sellingPricePaise >= 0)) {
      setErr('Enter valid conversion factor and selling price');
      return;
    }

    setSaving(true);
    try {
      await crmApi.createItemRate(token, {
        productId: product.productId,
        unitType,
        isLoose,
        baseUnit,
        conversionFactor: factor,
        sellingPricePaise,
        hsnCode: hsnCode.trim() || null,
        gstRatePercent: Number(gstRate || 0),
      });
      setPriceRupees('');
      await loadRates();
      onSaved(`Added ${unitType} rate for ${product.sku}`);
    } catch (e: any) {
      setErr(e.message || 'Failed to add unit rate');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleRate = async (r: any) => {
    await crmApi.updateItemRate(token, r.id, { isActive: !r.isActive });
    await loadRates();
  };

  const handleQuickEditPrice = async (r: any) => {
    const next = window.prompt(`New selling price (₹) for ${r.unitType}:`, (r.sellingPricePaise / 100).toFixed(2));
    if (!next) return;
    const paise = Math.round(Number(next) * 100);
    if (!(paise >= 0)) return;
    await crmApi.updateItemRate(token, r.id, { sellingPricePaise: paise });
    await loadRates();
    onSaved(`Updated ${r.unitType} price for ${product.sku}`);
  };

  return (
    <div className="drawer-backdrop" onClick={onClose}>
      <div className="drawer" onClick={(e) => e.stopPropagation()} style={{ maxWidth: 540 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
          <div>
            <h3 style={{ margin: 0 }}>Manage Unit Rates (POS & Assisted)</h3>
            <div style={{ fontSize: 12, color: 'var(--slate)' }}>
              {product.sku} · {product.name}
            </div>
          </div>
          <button type="button" className="btn btn-outline" onClick={onClose}>✕</button>
        </div>

        {err && <div className="pill pill-rejected" style={{ display: 'block', padding: '8px 12px', marginBottom: 12 }}>{err}</div>}

        <div className="card" style={{ marginBottom: 16 }}>
          <h4 style={{ fontSize: 13, fontWeight: 800, marginBottom: 8 }}>Configured Unit Slabs</h4>
          {loading ? (
            <div style={{ fontSize: 12, color: 'var(--slate)' }}>Loading unit rates...</div>
          ) : rates.length === 0 ? (
            <div style={{ fontSize: 12, color: 'var(--slate)' }}>No custom POS unit rates configured yet.</div>
          ) : (
            <div style={{ display: 'grid', gap: 8 }}>
              {rates.map((r) => (
                <div
                  key={r.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    padding: '8px 10px',
                    border: '1px solid var(--border)',
                    borderRadius: 8,
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 13 }}>
                      {r.unitType} · {formatRupees(r.sellingPricePaise)}
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--slate)' }}>
                      {r.isLoose ? 'Loose' : 'Packaged'} · {r.conversionFactor} {r.baseUnit} · GST {r.gstRatePercent}%
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <button type="button" className="btn btn-outline" onClick={() => void handleQuickEditPrice(r)}>
                      Edit ₹
                    </button>
                    <button type="button" className="btn btn-outline" onClick={() => void handleToggleRate(r)}>
                      {r.isActive ? 'Disable' : 'Enable'}
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <form onSubmit={handleAddRate} className="card" style={{ display: 'grid', gap: 10 }}>
          <h4 style={{ fontSize: 13, fontWeight: 800, margin: 0 }}>Add New Unit Rate</h4>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <label style={{ display: 'block', fontSize: 11, fontWeight: 600, marginBottom: 4 }}>Unit Type</label>
              <select
                className="select"
                style={{ width: '100%' }}
                value={unitType}
                onChange={(e) => {
                  const u = e.target.value as ItemRateUnitType;
                  setUnitType(u);
                  setIsLoose(u === 'KG' || u === 'G' || u === 'LITER' || u === 'ML');
                }}
              >
                {UNIT_TYPES.map((u) => (
                  <option key={u} value={u}>{u}</option>
                ))}
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11, fontWeight: 600, marginBottom: 4 }}>Base Unit</label>
              <select
                className="select"
                style={{ width: '100%' }}
                value={baseUnit}
                onChange={(e) => setBaseUnit(e.target.value as ItemRateBaseUnit)}
              >
                <option value="box">box</option>
                <option value="kg">kg</option>
                <option value="liter">liter</option>
              </select>
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <label style={{ display: 'block', fontSize: 11, fontWeight: 600, marginBottom: 4 }}>Conversion Factor</label>
              <input
                className="input"
                type="number"
                step="0.001"
                value={conversionFactor}
                onChange={(e) => setConversionFactor(e.target.value)}
                required
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11, fontWeight: 600, marginBottom: 4 }}>Selling Price (₹)</label>
              <input
                className="input"
                type="number"
                step="0.01"
                placeholder="e.g. 120.00"
                value={priceRupees}
                onChange={(e) => setPriceRupees(e.target.value)}
                required
              />
            </div>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <label style={{ display: 'block', fontSize: 11, fontWeight: 600, marginBottom: 4 }}>HSN Code (Opt)</label>
              <input className="input" value={hsnCode} onChange={(e) => setHsnCode(e.target.value)} placeholder="Optional" />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11, fontWeight: 600, marginBottom: 4 }}>GST % (Default 0)</label>
              <input className="input" type="number" step="0.5" value={gstRate} onChange={(e) => setGstRate(e.target.value)} />
            </div>
          </div>

          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12 }}>
            <input type="checkbox" checked={isLoose} onChange={(e) => setIsLoose(e.target.checked)} />
            Loose weight/volume item (allows decimal quantities in POS)
          </label>

          <button type="submit" className="btn btn-primary" disabled={saving}>
            {saving ? 'Saving...' : 'Save Unit Rate'}
          </button>
        </form>
      </div>
    </div>
  );
}
