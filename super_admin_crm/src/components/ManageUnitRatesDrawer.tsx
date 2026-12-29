import { useCallback, useEffect, useState } from 'react';
import { crmApi } from '../services/api';
import { ModalCard } from './ModalCard';
import { fmtInrPaise } from '../utils/formatters';
import type { ItemRateBaseUnit, ItemRateUnitType } from '../../../shared/types';

interface ManageUnitRatesDrawerProps {
  token: string;
  product: { productId: string; sku: string; name: string; baseUnit: string; ratePaise?: number; factorMillis?: number };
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

  const lockedBaseUnit: ItemRateBaseUnit = product.baseUnit === 'L' ? 'liter' : 'kg';
  const [unitType, setUnitType] = useState<ItemRateUnitType>('KG');
  const [isLoose, setIsLoose] = useState(true);
  const [conversionFactor, setConversionFactor] = useState('1');
  const [priceRupees, setPriceRupees] = useState('');
  const [hsnCode, setHsnCode] = useState('');
  const [gstRate, setGstRate] = useState('0');
  const [saving, setSaving] = useState(false);

  const [editingRateId, setEditingRateId] = useState<string | null>(null);
  const [editPriceInput, setEditPriceInput] = useState('');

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

  const wholesalePerBasePaise =
    product.ratePaise && product.factorMillis
      ? Math.round(product.ratePaise / (product.factorMillis / 1000))
      : null;

  const newSlabPerBasePaise =
    Number(conversionFactor) > 0 && Number(priceRupees) > 0
      ? Math.round((Number(priceRupees) * 100) / Number(conversionFactor))
      : null;

  const handleAddRate = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    const sellingPricePaise = Math.round(Number(priceRupees || 0) * 100);
    const factor = Number(conversionFactor || 0);
    if (!(factor > 0) || !(sellingPricePaise > 0)) {
      setErr('Enter a positive conversion factor and selling price.');
      return;
    }

    setSaving(true);
    try {
      await crmApi.createItemRate(token, {
        productId: product.productId,
        unitType,
        isLoose,
        baseUnit: lockedBaseUnit,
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

  const handleSaveInlinePrice = async (r: any) => {
    const paise = Math.round(Number(editPriceInput) * 100);
    if (!(paise >= 0)) {
      setErr('Enter a valid non-negative price.');
      return;
    }
    await crmApi.updateItemRate(token, r.id, { sellingPricePaise: paise });
    setEditingRateId(null);
    await loadRates();
    onSaved(`Updated ${r.unitType} price for ${product.sku}`);
  };

  return (
    <ModalCard
      open={true}
      onClose={onClose}
      size="md"
      title="Manage Unit Rates (POS & Assisted)"
      codeBadge={product.sku}
      subtitle={`${product.name} · Global POS Unit Slabs (Tax-Exclusive Rates)`}
      footerRight={
        <button type="button" className="btn btn-outline" onClick={onClose}>
          Close
        </button>
      }
    >
      {err && <div className="field-error" style={{ fontSize: 12.5 }}>{err}</div>}

      <div className="modal-section-card" style={{ display: 'grid', gap: 8 }}>
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <h4 style={{ fontSize: 13, fontWeight: 800 }}>Configured Unit Slabs</h4>
          {wholesalePerBasePaise !== null && (
            <span className="pill badge-packed tabular" style={{ fontSize: 11 }}>
              Wholesale Ref: {fmtInrPaise(wholesalePerBasePaise)}/{lockedBaseUnit}
            </span>
          )}
        </div>

        {loading ? (
          <div style={{ fontSize: 12, color: 'var(--pos-muted)' }}>Loading unit rates...</div>
        ) : rates.length === 0 ? (
          <div style={{ fontSize: 12, color: 'var(--pos-muted)' }}>No custom POS unit rates configured yet.</div>
        ) : (
          <div style={{ display: 'grid', gap: 8 }}>
            {rates.map((r) => {
              const perBase = r.conversionFactor > 0 ? Math.round(r.sellingPricePaise / r.conversionFactor) : 0;
              return (
                <div
                  key={r.id}
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    gap: 10,
                    padding: '9px 12px',
                    border: '1px solid var(--pos-border)',
                    borderRadius: 8,
                    background: 'var(--pos-surface)',
                  }}
                >
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 13 }}>
                      {r.unitType} · <span className="tabular">{fmtInrPaise(r.sellingPricePaise)}</span>
                      <span style={{ fontSize: 11, color: 'var(--pos-muted)', marginLeft: 6 }}>
                        ({fmtInrPaise(perBase)}/{r.baseUnit})
                      </span>
                    </div>
                    <div style={{ fontSize: 11, color: 'var(--pos-muted)' }}>
                      {r.isLoose ? 'Loose' : 'Packaged'} · {r.conversionFactor} {r.baseUnit} · GST {r.gstRatePercent}%
                    </div>
                  </div>
                  <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                    {editingRateId === r.id ? (
                      <>
                        <input
                          className="input tabular"
                          type="number"
                          step="0.01"
                          style={{ width: 92, padding: '4px 8px' }}
                          value={editPriceInput}
                          onChange={(e) => setEditPriceInput(e.target.value)}
                        />
                        <button type="button" className="btn btn-primary" style={{ padding: '4px 9px', fontSize: 11.5 }} onClick={() => void handleSaveInlinePrice(r)}>
                          Save
                        </button>
                        <button type="button" className="btn btn-outline" style={{ padding: '4px 8px', fontSize: 11.5 }} onClick={() => setEditingRateId(null)}>
                          Cancel
                        </button>
                      </>
                    ) : (
                      <>
                        <button
                          type="button"
                          className="btn btn-outline"
                          style={{ padding: '4px 9px', fontSize: 11.5 }}
                          onClick={() => {
                            setEditingRateId(r.id);
                            setEditPriceInput((r.sellingPricePaise / 100).toFixed(2));
                          }}
                        >
                          Edit ₹
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline"
                          style={{ padding: '4px 9px', fontSize: 11.5 }}
                          onClick={() => void handleToggleRate(r)}
                        >
                          {r.isActive ? 'Disable' : 'Enable'}
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <form onSubmit={handleAddRate} className="modal-section-card" style={{ display: 'grid', gap: 10 }}>
        <h4 style={{ fontSize: 13, fontWeight: 800 }}>Add New Unit Rate</h4>
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Unit Type</label>
            <select
              className="select"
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
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Base Unit (Locked)</label>
            <input className="input" value={lockedBaseUnit} disabled />
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Conversion Factor ({lockedBaseUnit}) *</label>
            <input
              className="input tabular"
              type="number"
              step="0.001"
              value={conversionFactor}
              onChange={(e) => setConversionFactor(e.target.value)}
              required
            />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Selling Price (₹) *</label>
            <input
              className="input tabular"
              type="number"
              step="0.01"
              placeholder="e.g. 140.00"
              value={priceRupees}
              onChange={(e) => setPriceRupees(e.target.value)}
              required
            />
          </div>
        </div>

        {newSlabPerBasePaise !== null && wholesalePerBasePaise !== null && (
          <div
            className={`pill tabular ${newSlabPerBasePaise < wholesalePerBasePaise ? 'badge-preparing' : 'badge-active'}`}
            style={{ justifyContent: 'center', padding: '5px 10px' }}
          >
            Effective: {fmtInrPaise(newSlabPerBasePaise)}/{lockedBaseUnit}
            {newSlabPerBasePaise < wholesalePerBasePaise ? ' (Below wholesale sack rate!)' : ''}
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>HSN Code (Optional)</label>
            <input className="input mono-id" placeholder="e.g. 1006" value={hsnCode} onChange={(e) => setHsnCode(e.target.value)} />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>GST % (Optional)</label>
            <div style={{ display: 'flex', gap: 6 }}>
              <select className="select" value={gstRate} onChange={(e) => setGstRate(e.target.value)}>
                <option value="0">0% (Exempt)</option>
                <option value="5">5%</option>
                <option value="12">12%</option>
                <option value="18">18%</option>
              </select>
            </div>
          </div>
        </div>

        <button type="submit" className="btn btn-primary" disabled={saving}>
          {saving ? 'Saving...' : '+ Add Unit Rate'}
        </button>
      </form>
    </ModalCard>
  );
}
