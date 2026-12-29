import { useCallback, useEffect, useMemo, useState } from 'react';
import { Boxes, Search, Truck, Upload } from 'lucide-react';
import { crmApi, exportRowsToCsv } from '../services/api';
import { ModalCard } from '../components/ModalCard';
import { TablePagination } from '../components/TablePagination';
import { KpiCard, ZoneHeader } from '../components/FourZoneUI';
import { fmtDateIn, TRUCK_STATUS_META } from '../utils/formatters';

function shortCategory(name?: string): string {
  if (!name) return '—';
  const lower = name.toLowerCase();
  if (lower.includes('miniket') || lower.includes('jeerakati') || lower.includes('ratna')) return 'Rice';
  if (lower.includes('basmati')) return 'Basmati & Kamini';
  if (lower.includes('potato') || lower.includes('onion') || lower.includes('atta')) return 'Staples';
  return name;
}

export function NetworkStockPage({ token, refreshSignal }: { token: string; refreshSignal: number }) {
  const [godowns, setGodowns] = useState<any[]>([]);
  const [rows, setRows] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [category, setCategory] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'IN_TRANSIT' | 'QUARANTINE' | 'LOW_OR_OOS'>('ALL');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(15);

  const [inTransitModal, setInTransitModal] = useState<{ sku: string; stops: any[] } | null>(null);
  const [reservedModal, setReservedModal] = useState<any | null>(null);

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
  }, [token, search, category, page, limit]);

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

  useEffect(() => {
    setPage(1);
  }, [search, category, statusFilter]);

  const filteredRows = useMemo(() => {
    if (statusFilter === 'ALL') return rows;
    if (statusFilter === 'IN_TRANSIT') return rows.filter((r) => (r.inTransitQty || 0) > 0);
    if (statusFilter === 'QUARANTINE') return rows.filter((r) => (r.totalQuarantineQty || 0) > 0);
    return rows.filter((r) =>
      godowns.some((g) => (r.byGodown?.[g.id]?.available ?? 0) <= 15)
    );
  }, [rows, statusFilter, godowns]);

  const kpis = useMemo(() => {
    const totalSellable = rows.reduce((s, r) => s + (r.totalSellableQty || 0), 0);
    const totalTransit = rows.reduce((s, r) => s + (r.inTransitQty || 0), 0);
    const totalReserved = rows.reduce((s, r) => s + (r.totalReservedQty || 0), 0);
    const totalQuarantine = rows.reduce((s, r) => s + (r.totalQuarantineQty || 0), 0);
    const stockouts = rows.reduce(
      (s, r) => s + godowns.filter((g) => (r.byGodown?.[g.id]?.available ?? 0) <= 0).length,
      0
    );
    return { totalSellable, totalTransit, totalReserved, totalQuarantine, stockouts };
  }, [rows, godowns]);

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <ZoneHeader
        icon={Boxes}
        title="Network Stock Matrix"
        subtitle="Cross-godown sellable availability, in-transit truck allocations, reserved holds, and quarantine stock."
        actions={
          <button
            type="button"
            className="btn btn-outline"
            onClick={() =>
              exportRowsToCsv(
                'network-stock-matrix.csv',
                ['SKU', 'Product', 'Unit', ...godowns.map((g) => `${g.code} Avail`), 'In Transit', 'Reserved', 'Quarantine', 'Total Sellable'],
                filteredRows.map((r) => [
                  r.sku,
                  r.name,
                  r.salesUnit || 'Bag',
                  ...godowns.map((g) => r.byGodown?.[g.id]?.available ?? 0),
                  r.inTransitQty || 0,
                  r.totalReservedQty || 0,
                  r.totalQuarantineQty || 0,
                  r.totalSellableQty || 0,
                ])
              )
            }
          >
            <Upload size={15} /> Export CSV
          </button>
        }
      />

      <div className="kpi-grid-5">
        <KpiCard label="Total Sellable" value={kpis.totalSellable.toLocaleString('en-IN')} icon={Boxes} sublabel="Across visible SKUs" />
        <KpiCard label="In Transit" value={kpis.totalTransit.toLocaleString('en-IN')} icon={Truck} valueColor="var(--pos-steel)" sublabel="Allocated on active trucks" />
        <KpiCard label="Reserved" value={kpis.totalReserved.toLocaleString('en-IN')} icon={Boxes} valueColor="var(--pos-ochre)" sublabel="Held for open orders" />
        <KpiCard label="Quarantine" value={kpis.totalQuarantine.toLocaleString('en-IN')} icon={Boxes} valueColor={kpis.totalQuarantine > 0 ? 'var(--pos-due)' : 'var(--pos-muted)'} sublabel="Damaged / under hold" />
        <KpiCard label="Hub Stockouts" value={kpis.stockouts} icon={Boxes} valueColor={kpis.stockouts > 0 ? 'var(--pos-due)' : 'var(--pos-sage)'} sublabel="Zero-stock cells" />
      </div>

      <div className="card" style={{ padding: '12px 14px', display: 'grid', gap: 10 }}>
        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
          <div style={{ position: 'relative', flex: '1 1 240px' }}>
            <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--pos-muted)' }} />
            <input
              className="input"
              style={{ paddingLeft: 32 }}
              placeholder="Search SKU or product..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select className="select" style={{ width: 'auto', minWidth: 190 }} value={category} onChange={(e) => setCategory(e.target.value)}>
            <option value="">All Categories</option>
            {categories.map((c) => (
              <option key={c.id} value={c.id}>{shortCategory(c.name)}</option>
            ))}
          </select>
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {[
            { id: 'ALL', label: 'All SKUs' },
            { id: 'IN_TRANSIT', label: 'In Transit' },
            { id: 'QUARANTINE', label: 'Has Quarantine' },
            { id: 'LOW_OR_OOS', label: 'Low / Out in Any Hub' },
          ].map((f) => (
            <button
              key={f.id}
              type="button"
              className={`period-pill ${statusFilter === f.id ? 'active' : ''}`}
              onClick={() => setStatusFilter(f.id as any)}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      <div className="table-card">
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>SKU & Product</th>
                <th>Unit</th>
                {godowns.map((g) => (
                  <th key={g.id} className="num-col">{g.code} Avail</th>
                ))}
                <th className="num-col">In Transit</th>
                <th className="num-col">Reserved</th>
                <th className="num-col">Quarantine</th>
                <th className="num-col">Total Sellable</th>
              </tr>
            </thead>
            <tbody>
              {filteredRows.map((r) => (
                <tr key={r.sku}>
                  <td>
                    <div style={{ fontWeight: 700 }}>{r.name}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--pos-muted)' }} title={r.categoryName}>
                      <span className="mono-id">{r.sku}</span> · {shortCategory(r.categoryName)}
                    </div>
                  </td>
                  <td style={{ fontSize: 12, color: 'var(--pos-muted)' }}>
                    {r.salesUnit || 'Bag'}{r.unitWeightKg ? ` (${r.unitWeightKg} kg)` : ''}
                  </td>
                  {godowns.map((g) => {
                    const avail = r.byGodown?.[g.id]?.available ?? 0;
                    const color =
                      avail <= 0 ? 'var(--pos-due)' : avail <= 15 ? '#9A6D27' : 'var(--pos-charcoal)';
                    return (
                      <td
                        key={g.id}
                        className="num-col"
                        style={{ fontWeight: avail <= 15 ? 800 : 600, color }}
                      >
                        {avail}
                      </td>
                    );
                  })}
                  <td className="num-col">
                    {r.inTransitQty > 0 ? (
                      <button
                        type="button"
                        className="pill badge-transit"
                        style={{ border: 'none', cursor: 'pointer', fontWeight: 700 }}
                        onClick={async () => {
                          const d = await crmApi.getNetworkSkuInTransit(token, r.sku);
                          setInTransitModal(d);
                        }}
                      >
                        {r.inTransitQty}
                      </button>
                    ) : (
                      <span style={{ color: 'var(--pos-muted)' }}>0</span>
                    )}
                  </td>
                  <td className="num-col">
                    {r.totalReservedQty > 0 ? (
                      <button
                        type="button"
                        className="pill badge-preparing"
                        style={{ border: 'none', cursor: 'pointer', fontWeight: 700 }}
                        onClick={() => setReservedModal(r)}
                      >
                        {r.totalReservedQty}
                      </button>
                    ) : (
                      <span style={{ color: 'var(--pos-muted)' }}>0</span>
                    )}
                  </td>
                  <td className="num-col" style={{ color: r.totalQuarantineQty > 0 ? 'var(--pos-due)' : 'var(--pos-muted)', fontWeight: r.totalQuarantineQty > 0 ? 700 : 500 }}>
                    {r.totalQuarantineQty}
                  </td>
                  <td className="num-col" style={{ fontWeight: 800 }}>
                    {r.totalSellableQty}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <TablePagination
          total={statusFilter === 'ALL' ? total : filteredRows.length}
          page={page}
          limit={limit}
          onPageChange={setPage}
          onLimitChange={setLimit}
          itemLabel="SKUs"
        />
      </div>

      <ModalCard
        open={Boolean(inTransitModal)}
        onClose={() => setInTransitModal(null)}
        size="lg"
        title={`In-Transit Trucks — ${inTransitModal?.sku || ''}`}
        subtitle={`${inTransitModal?.stops?.length || 0} active truck stops`}
        icon={<Truck size={18} />}
        footerRight={
          <button type="button" className="btn btn-outline" onClick={() => setInTransitModal(null)}>
            Close
          </button>
        }
      >
        {(inTransitModal?.stops || []).map((s) => {
          const meta = TRUCK_STATUS_META[s.status] || { label: s.status, badgeClass: 'badge-muted' };
          return (
            <div key={s.id} className="modal-section-card" style={{ fontSize: 12.5, display: 'grid', gap: 4 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <strong>
                  <span className="mono-id">{s.truck_code}</span> ({s.vehicle_no}) → {s.godown_name} ({s.godown_code})
                </strong>
                <span className={`pill ${meta.badgeClass}`}>{meta.label}</span>
              </div>
              <div style={{ color: 'var(--pos-muted)' }}>
                Planned: <strong>{s.planned_qty} {s.sales_unit}</strong> · ETA: {fmtDateIn(s.expected_arrival_date)} · Batch: {s.batch_no || 'Default'}
              </div>
            </div>
          );
        })}
      </ModalCard>

      <ModalCard
        open={Boolean(reservedModal)}
        onClose={() => setReservedModal(null)}
        size="sm"
        title={`Reserved Stock — ${reservedModal?.name || ''}`}
        codeBadge={reservedModal?.sku}
        subtitle={`Total Reserved: ${reservedModal?.totalReservedQty || 0} units across open orders`}
        footerRight={
          <button type="button" className="btn btn-outline" onClick={() => setReservedModal(null)}>
            Close
          </button>
        }
      >
        {reservedModal && (
          <div className="modal-section-card" style={{ display: 'grid', gap: 8, fontSize: 13 }}>
            {godowns.map((g) => {
              const resQty = reservedModal.byGodown?.[g.id]?.reserved ?? 0;
              return (
                <div key={g.id} style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <span>{g.name} ({g.code})</span>
                  <strong className="tabular">{resQty} units held</strong>
                </div>
              );
            })}
          </div>
        )}
      </ModalCard>
    </div>
  );
}
