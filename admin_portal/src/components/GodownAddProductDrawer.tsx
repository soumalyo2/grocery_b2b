import { useState } from 'react';
import { Plus } from 'lucide-react';
import { adminApi, formatRupees } from '../services/api';
import { DetailModal } from './DetailModal';

const UNIT_OPTIONS = ['Bag', 'Box', 'Carton', 'Crate', 'Tin', 'Bottle', 'Packet', 'Sack'];

const fieldLabelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: 11,
  fontWeight: 700,
  color: 'var(--pos-muted)',
  marginBottom: 4,
};

export function GodownAddProductDrawer({
  token,
  location,
  categories,
  onClose,
  onCreated,
}: {
  token: string;
  location: { id: string; name: string; code: string };
  categories: { id: string; name: string }[];
  onClose: () => void;
  onCreated: (msg: string) => void;
}) {
  const [name, setName] = useState('');
  const [sku, setSku] = useState('');
  const [categoryId, setCategoryId] = useState(categories[0]?.id || 'cat_pulses');
  const [salesUnit, setSalesUnit] = useState('Bag');
  const [baseUnit, setBaseUnit] = useState<'kg' | 'L'>('kg');
  const [factorBase, setFactorBase] = useState('25');
  const [rateRupees, setRateRupees] = useState('2950');
  const [minOrderQty, setMinOrderQty] = useState('1');
  const [initialStockQty, setInitialStockQty] = useState('100');
  const [lowStockThreshold, setLowStockThreshold] = useState('15');
  const [imageKey, setImageKey] = useState('pulses');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const ratePaise = Math.max(0, Math.round(Number(rateRupees || 0) * 100));
  const factorNum = Math.max(0.1, Number(factorBase || 1));
  const perBasePaise = Math.round(ratePaise / factorNum);
  const stockNum = Math.max(0, Math.trunc(Number(initialStockQty || 0)));
  const openingValuePaise = ratePaise * stockNum;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      const idempotencyKey = `hub_${location.code}_${sku.trim().toUpperCase()}_${Date.now()}`;
      const res = await adminApi.createProduct(token, {
        sku: sku.trim().toUpperCase(),
        name: name.trim(),
        categoryId,
        salesUnit: salesUnit.trim(),
        baseUnit,
        conversionFactorMillis: Math.round(Math.max(0.1, Number(factorBase || 1)) * 1000),
        ratePaise,
        minOrderQty: Math.max(1, Math.trunc(Number(minOrderQty || 1))),
        imageKey,
        idempotencyKey,
        allocations: [
          {
            locationId: location.id,
            initialStockQty: stockNum,
            lowStockThreshold: Math.max(0, Math.trunc(Number(lowStockThreshold || 15))),
          },
        ],
      });
      onCreated(`SKU ${res.sku} added to ${location.name}`);
      onClose();
    } catch (err: any) {
      setError(err.message || 'Failed to add product');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <DetailModal
      open={true}
      onClose={onClose}
      title="Add Product to Hub"
      subtitle={`This product will only appear in ${location.name} (${location.code}) catalog and inventory`}
      badgeText={`${location.name} • ${location.code}`}
      badgeClassName="pill badge-packed"
      icon={<Plus size={20} />}
      maxWidth={780}
      kpis={[
        { label: 'SKU CODE', value: sku.trim() || '—', compact: true },
        { label: 'UNIT & SIZE', value: `${salesUnit} (${factorNum} ${baseUnit})` },
        { label: 'WHOLESALE RATE', value: `${formatRupees(ratePaise)} / ${salesUnit}` },
        { label: 'OPENING VALUE', value: formatRupees(openingValuePaise), valueColor: 'var(--pos-sage)' },
      ]}
      footerActions={
        <button
          type="submit"
          form="godown-add-product-form"
          className="btn btn-primary"
          disabled={submitting}
        >
          {submitting ? 'Creating...' : `Add Product to ${location.code}`}
        </button>
      }
    >
      {error && (
        <div className="pill badge-due" style={{ display: 'block', padding: '10px 12px', borderRadius: 10 }}>
          {error}
        </div>
      )}

      <form id="godown-add-product-form" onSubmit={handleSubmit} style={{ display: 'grid', gap: 14 }}>
        <div className="card" style={{ padding: '16px 18px', display: 'grid', gap: 10 }}>
          <strong style={{ fontSize: 12, textTransform: 'uppercase', color: 'var(--pos-navy)', letterSpacing: '0.06em' }}>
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
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
            <div>
              <label style={fieldLabelStyle}>SKU Code *</label>
              <input
                className="input"
                style={{ width: '100%' }}
                placeholder="e.g. PUL-099"
                value={sku}
                onChange={(e) => setSku(e.target.value.toUpperCase())}
                required
              />
            </div>
            <div>
              <label style={fieldLabelStyle}>Product Image Preset</label>
              <select className="select" style={{ width: '100%' }} value={imageKey} onChange={(e) => setImageKey(e.target.value)}>
                <option value="pulses">Pulses Photo</option>
                <option value="rice_miniket">Miniket Rice</option>
                <option value="rice_basmati">Basmati Rice</option>
                <option value="oil">Edible Oil</option>
                <option value="staples">Staples</option>
              </select>
            </div>
            <div>
              <label style={fieldLabelStyle}>Category *</label>
              <select className="select" style={{ width: '100%' }} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div className="card" style={{ padding: '16px 18px', display: 'grid', gap: 10 }}>
          <strong style={{ fontSize: 12, textTransform: 'uppercase', color: 'var(--pos-navy)', letterSpacing: '0.06em' }}>
            B. Wholesale Pricing &amp; Pack Rules
          </strong>
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 10 }}>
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

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <label style={fieldLabelStyle}>Wholesale Price (₹ / {salesUnit}) *</label>
              <input className="input" style={{ width: '100%' }} type="number" step="0.01" placeholder="2950" value={rateRupees} onChange={(e) => setRateRupees(e.target.value)} required />
            </div>
            <div>
              <label style={fieldLabelStyle}>Min. Order Qty (MOQ) *</label>
              <input className="input" style={{ width: '100%' }} type="number" min="1" placeholder="1" value={minOrderQty} onChange={(e) => setMinOrderQty(e.target.value)} required />
            </div>
          </div>

          <div className="pill badge-preparing tabular" style={{ justifyContent: 'center', padding: '7px 12px', borderRadius: 10 }}>
            {factorNum} {baseUnit} {salesUnit} • {formatRupees(perBasePaise)}/{baseUnit} = {formatRupees(ratePaise)}/{salesUnit}
          </div>
        </div>

        <div className="card" style={{ padding: '16px 18px', display: 'grid', gap: 10 }}>
          <strong style={{ fontSize: 12, textTransform: 'uppercase', color: 'var(--pos-navy)', letterSpacing: '0.06em' }}>
            C. Hub Opening Stock ({location.name} {location.code})
          </strong>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <label style={fieldLabelStyle}>Opening Stock ({salesUnit}s) *</label>
              <input className="input" style={{ width: '100%' }} type="number" min="0" placeholder="100" value={initialStockQty} onChange={(e) => setInitialStockQty(e.target.value)} required />
            </div>
            <div>
              <label style={fieldLabelStyle}>Low-Stock Alert Qty</label>
              <input className="input" style={{ width: '100%' }} type="number" min="0" placeholder="15" value={lowStockThreshold} onChange={(e) => setLowStockThreshold(e.target.value)} required />
            </div>
          </div>

          <div className="pill badge-active tabular" style={{ justifyContent: 'center', padding: '8px 12px', borderRadius: 10 }}>
            Opening Stock Value: {formatRupees(openingValuePaise)} ({stockNum} × {formatRupees(ratePaise)})
          </div>
        </div>
      </form>
    </DetailModal>
  );
}
