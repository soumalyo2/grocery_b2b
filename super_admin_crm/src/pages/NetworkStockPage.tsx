import { useCallback, useEffect, useState } from 'react';
import { Search, Truck } from 'lucide-react';
import { crmApi } from '../services/api';
import { ModalCard } from '../components/ModalCard';

export function NetworkStockPage({ token, refreshSignal }: { token: string; refreshSignal: number }) {
  const [godowns, setGodowns] = useState<any[]>([]);
  const [rows, setRows] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [page, setPage] = useState(1);
  const limit = 15;

  const [inTransitDrawer, setInTransitDrawer] = useState<{ sku: string; stops: any[] } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await crmApi.getNetworkStock(token, {
        search: search.trim() || undefined,
        category: category || undefined,
        page,
        limit,
      });
      setGodowns(res.godowns || []);
      setRows(res.rows || []);
      setTotal(res.total || 0);
      setCategories(res.categories || []);
    } catch {
      // ignore
    }
  }, [token, search, category, page]);

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

  useEffect(() => {
    setPage(1);
  }, [search, category]);

  const totalPages = Math.max(1, Math.ceil(total / limit));

  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="card" style={{ padding: '10px 14px', display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ position: 'relative', flex: '1 1 240px' }}>
          <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--muted)' }} />
          <input className="input" style={{ width: '100%', paddingLeft: 32 }} placeholder="Search SKU or product..." value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <select className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
          <option value="">All Categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
      </div>

      <div className="table-card">
        <div className="table-scroll">
          <table className="inv-table">
            <thead>
              <tr>
                <th>SKU &amp; PRODUCT</th>
                {godowns.map((g) => (
                  <th key={g.id} style={{ textAlign: 'right' }}>{g.code} AVAIL</th>
                ))}
                <th style={{ textAlign: 'right' }}>IN TRANSIT</th>
                <th style={{ textAlign: 'right' }}>RESERVED</th>
                <th style={{ textAlign: 'right' }}>QUARANTINE</th>
                <th style={{ textAlign: 'right' }}>TOTAL SELLABLE</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.sku}>
                  <td>
                    <div style={{ fontWeight: 700 }}>{r.name}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{r.sku} · {r.categoryName}</div>
                  </td>
                  {godowns.map((g) => {
                    const cell = r.byGodown?.[g.id];
                    return (
                      <td key={g.id} style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 600 }}>
                        {cell?.available ?? 0}
                      </td>
                    );
                  })}
                  <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                    {r.inTransitQty > 0 ? (
                      <button
                        type="button"
                        className="pill"
                        style={{ cursor: 'pointer', fontWeight: 700 }}
                        onClick={async () => {
                          const d = await crmApi.getNetworkSkuInTransit(token, r.sku);
                          setInTransitDrawer(d);
                        }}
                      >
                        {r.inTransitQty}
                      </button>
                    ) : (
                      <span style={{ color: 'var(--muted)' }}>0</span>
                    )}
                  </td>
                  <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{r.totalReservedQty}</td>
                  <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', color: r.totalQuarantineQty > 0 ? '#B44332' : 'var(--muted)' }}>
                    {r.totalQuarantineQty}
                  </td>
                  <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums', fontWeight: 800 }}>
                    {r.totalSellableQty}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="table-card-footer">
          <span>Showing {rows.length} of {total} SKUs</span>
          <div style={{ display: 'flex', gap: 6 }}>
            <button type="button" className="btn btn-outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>« Prev</button>
            <button type="button" className="btn btn-outline" disabled={page >= totalPages} onClick={() => setPage((p) => p + 1)}>Next »</button>
          </div>
        </div>
      </div>

      {inTransitDrawer && (
        <ModalCard
          open={true}
          onClose={() => setInTransitDrawer(null)}
          size="lg"
          title={`In-Transit Trucks for ${inTransitDrawer.sku}`}
          subtitle={`${inTransitDrawer.stops.length} active truck stops`}
          icon={<Truck size={18} />}
          footerRight={<button type="button" className="btn btn-outline" onClick={() => setInTransitDrawer(null)}>Close</button>}
        >
          {inTransitDrawer.stops.map((s) => (
            <div key={s.id} className="card" style={{ padding: 12, fontSize: 12.5, display: 'grid', gap: 4 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                <strong>{s.truck_code} ({s.vehicle_no}) → {s.godown_name} ({s.godown_code})</strong>
                <span className="pill">{s.status.replace(/_/g, ' ')}</span>
              </div>
              <div style={{ color: 'var(--muted)' }}>
                Planned: <strong>{s.planned_qty} {s.sales_unit}</strong> · ETA: {s.expected_arrival_date} · Batch: {s.batch_no || 'Default'}
              </div>
            </div>
          ))}
        </ModalCard>
      )}
    </div>
  );
}
