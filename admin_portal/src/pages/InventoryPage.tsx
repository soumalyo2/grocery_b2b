import { useCallback, useEffect, useState } from 'react';
import { Boxes, Plus } from 'lucide-react';
import { adminApi, formatBaseQty, formatRupees } from '../services/api';
import { GodownAddProductDrawer } from '../components/GodownAddProductDrawer';
import { DetailModal } from '../components/DetailModal';

interface Props {
  token: string;
  location: { id: string; name: string; code: string } | null;
  refreshSignal: number;
  onDataChanged: () => void;
}

export function InventoryPage({ token, location, refreshSignal, onDataChanged }: Props) {
  const [items, setItems] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [ledger, setLedger] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);

  const [adjustTarget, setAdjustTarget] = useState<any | null>(null);
  const [deltaQty, setDeltaQty] = useState('');
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [showAdd, setShowAdd] = useState(false);
  const [tab, setTab] = useState<'stock' | 'ledger'>('stock');

  const load = useCallback(async () => {
    try {
      const [invRes, ledRes] = await Promise.all([
        adminApi.getInventory(token, { search, categoryId, lowStockOnly }),
        adminApi.getLedger(token),
      ]);
      setItems(invRes.items);
      setCategories(invRes.categories);
      setLedger(ledRes.ledger);
    } catch (err: any) {
      setError(err.message);
    }
  }, [token, search, categoryId, lowStockOnly]);

  useEffect(() => {
    load();
  }, [load, refreshSignal]);

  const handleAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;
    setError(null);
    const num = Math.trunc(Number(deltaQty));
    if (!num) {
      setError('Enter a non-zero integer adjustment in sales units');
      return;
    }
    try {
      await adminApi.adjustInventory(token, {
        godownProductId: adjustTarget.godownProductId,
        deltaQty: num,
        reason: reason.trim(),
      });
      setAdjustTarget(null);
      setDeltaQty('');
      setReason('');
      await load();
      onDataChanged();
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <h1 style={{ fontSize: 22, fontWeight: 800 }}>Godown Inventory</h1>
        <div style={{ display: 'flex', gap: 8 }}>
          {location && (
            <button type="button" className="btn btn-primary" onClick={() => setShowAdd(true)}>
              <Plus size={15} />
              Add Product
            </button>
          )}
          <button className={`btn ${tab === 'stock' ? 'btn-primary' : 'btn-outline'}`} onClick={() => setTab('stock')}>
            Stock ({items.length})
          </button>
          <button className={`btn ${tab === 'ledger' ? 'btn-primary' : 'btn-outline'}`} onClick={() => setTab('ledger')}>
            Ledger ({ledger.length})
          </button>
        </div>
      </div>

      {toast && <div className="pill pill-accepted" style={{ marginBottom: 12, padding: '8px 14px' }}>{toast}</div>}
      {error && <div style={{ color: '#f87171', marginBottom: 12, fontSize: 13 }}>{error}</div>}

      {tab === 'stock' ? (
        <>
          <div className="toolbar">
            <input className="input" placeholder="Search product or SKU..." value={search} onChange={(e) => setSearch(e.target.value)} style={{ minWidth: 220 }} />
            <select className="select" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
              <option value="">All Categories</option>
              {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
              <input type="checkbox" checked={lowStockOnly} onChange={(e) => setLowStockOnly(e.target.checked)} />
              Low Stock Only
            </label>
          </div>

          <div className="card table-wrap">
            <table>
              <thead>
                <tr>
                  <th>SKU</th>
                  <th>Product</th>
                  <th>Sales Unit & Conv.</th>
                  <th>Godown Rate</th>
                  <th>Available</th>
                  <th>Reserved</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.godownProductId}>
                    <td style={{ fontWeight: 700 }}>{item.sku}</td>
                    <td>{item.name}</td>
                    <td>{item.salesUnit} ({formatBaseQty(item.conversionFactorMillis, item.baseUnit)})</td>
                    <td style={{ fontWeight: 700 }}>{formatRupees(item.ratePaise)}</td>
                    <td>
                      <span className={item.isLowStock ? 'pill pill-low' : ''} style={{ fontWeight: 700 }}>
                        {item.availableSalesQty} {item.salesUnit}s
                      </span>
                    </td>
                    <td>{item.reservedSalesQty} {item.salesUnit}s</td>
                    <td>
                      <button className="btn btn-outline" onClick={() => { setAdjustTarget(item); setDeltaQty(''); setReason(''); }}>
                        Adjust Stock
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : (
        <div className="card table-wrap">
          <table>
            <thead>
              <tr>
                <th>Time</th>
                <th>Product</th>
                <th>Type</th>
                <th>Delta</th>
                <th>After Avail</th>
                <th>Actor</th>
                <th>Reason</th>
              </tr>
            </thead>
            <tbody>
              {ledger.map((l) => (
                <tr key={l.id}>
                  <td style={{ fontSize: 12, color: 'var(--muted)' }}>{new Date(l.createdAt).toLocaleString('en-IN')}</td>
                  <td>{l.productName}</td>
                  <td><span className="pill pill-pending">{l.changeType}</span></td>
                  <td style={{ fontWeight: 700, color: l.deltaAvailableQty >= 0 ? '#34d399' : '#f87171' }}>
                    {l.deltaAvailableQty >= 0 ? '+' : ''}{l.deltaAvailableQty} {l.salesUnit}s
                  </td>
                  <td>{l.afterAvailableQty} {l.salesUnit}s</td>
                  <td>{l.actorName}</td>
                  <td style={{ fontSize: 12 }}>{l.reason}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {adjustTarget && (
        <DetailModal
          open={Boolean(adjustTarget)}
          onClose={() => setAdjustTarget(null)}
          title={adjustTarget.name}
          subtitle={`${adjustTarget.salesUnit} (${formatBaseQty(adjustTarget.conversionFactorMillis, adjustTarget.baseUnit)}) · ${location?.name || 'Godown'}`}
          metaLine={`SKU: ${adjustTarget.sku}`}
          badgeText={adjustTarget.isLowStock ? 'Low Stock' : 'In Stock'}
          badgeClassName={adjustTarget.isLowStock ? 'pill badge-alert' : 'pill badge-active'}
          icon={<Boxes size={20} />}
          kpis={[
            {
              label: 'AVAILABLE',
              value: `${adjustTarget.availableSalesQty} ${adjustTarget.salesUnit}s`,
              valueColor: adjustTarget.isLowStock ? 'var(--pos-due)' : 'var(--pos-sage)',
            },
            {
              label: 'RESERVED',
              value: `${adjustTarget.reservedSalesQty ?? 0} ${adjustTarget.salesUnit}s`,
            },
            {
              label: 'UNIT RATE',
              value: formatRupees(adjustTarget.ratePaise ?? 0),
            },
            {
              label: 'INVENTORY VALUE',
              value: formatRupees((adjustTarget.availableSalesQty || 0) * (adjustTarget.ratePaise || 0)),
            },
          ]}
          footerActions={
            <button type="submit" form="adjust-stock-form" className="btn btn-primary">
              Save Stock Adjustment
            </button>
          }
        >
          <div className="card" style={{ padding: '16px 18px' }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--pos-navy)', marginBottom: 10 }}>
              Product &amp; Unit Details
            </div>
            <div className="profile-info-grid">
              <div>
                <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--pos-muted)' }}>SKU</div>
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>{adjustTarget.sku}</div>
              </div>
              <div>
                <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--pos-muted)' }}>SALES UNIT</div>
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>{adjustTarget.salesUnit}</div>
              </div>
              <div>
                <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--pos-muted)' }}>GODOWN / HUB</div>
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>{location?.name || '—'}</div>
              </div>
            </div>
          </div>

          <div className="card" style={{ padding: '16px 18px' }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--pos-navy)', marginBottom: 10 }}>
              Restock / Adjust Stock
            </div>
            <form id="adjust-stock-form" onSubmit={handleAdjust} style={{ display: 'grid', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
                  Delta ({adjustTarget.salesUnit}s, negative to deduct)
                </label>
                <input
                  className="input"
                  type="number"
                  style={{ width: '100%' }}
                  value={deltaQty}
                  onChange={(e) => setDeltaQty(e.target.value)}
                  required
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
                  Audit Reason
                </label>
                <input
                  className="input"
                  style={{ width: '100%' }}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  required
                />
              </div>
            </form>
          </div>
        </DetailModal>
      )}

      {showAdd && location && (
        <GodownAddProductDrawer
          token={token}
          location={location}
          categories={categories}
          onClose={() => setShowAdd(false)}
          onCreated={(msg) => {
            setToast(msg);
            load();
            onDataChanged();
          }}
        />
      )}
    </div>
  );
}
