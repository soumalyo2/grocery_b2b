import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ArrowRightLeft, Boxes, Plus, Search, Settings, Sliders, Upload } from 'lucide-react';
import { crmApi, exportRowsToCsv, formatBaseQty } from '../services/api';
import { AddProductDrawer } from '../components/AddProductDrawer';
import { ManageUnitRatesDrawer } from '../components/ManageUnitRatesDrawer';
import { ModalCard } from '../components/ModalCard';
import { TablePagination } from '../components/TablePagination';
import { RowActionMenu } from '../components/RowActionMenu';
import { KpiCard, ZoneHeader } from '../components/FourZoneUI';
import { formatIstDateTime } from '../../../shared/utils/auditFormatter';
import { fmtInrPaise, formatUnitQty, pluralizeUnit } from '../utils/formatters';

const ALL_HUBS = [
  { id: 'loc_kolkata', name: 'Kolkata Central', code: 'KOL' },
  { id: 'loc_howrah', name: 'Howrah Hub', code: 'HWH' },
  { id: 'loc_n24p', name: 'North 24 Parganas', code: 'N24' },
];

const SALES_UNIT_OPTIONS = ['Bag', 'Box', 'Carton', 'Crate', 'Tin', 'Bottle', 'Packet', 'Sack', 'Pouch'];
const AUDIT_REASON_CHIPS = ['Supplier rate revision', 'Market adjustment', 'Pack size change', 'Promo price'];

function hubDisplayName(locId: string): string {
  return ALL_HUBS.find((h) => h.id === locId)?.name || locId;
}

export function GlobalInventoryPage({
  token,
  refreshSignal,
  locationFilter = '',
  alertsOnly = false,
}: {
  token: string;
  refreshSignal: number;
  locationFilter?: string;
  alertsOnly?: boolean;
}) {
  const [items, setItems] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [alertFilter, setAlertFilter] = useState<'ALL' | 'OOS' | 'LOW'>('ALL');
  const [lowStockOnly, setLowStockOnly] = useState(alertsOnly);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(15);

  const [showAddProduct, setShowAddProduct] = useState(false);
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [adjustTarget, setAdjustTarget] = useState<any | null>(null);
  const [adjustMode, setAdjustMode] = useState<'ADD' | 'REMOVE' | 'EXACT'>('ADD');
  const [adjustQty, setAdjustQty] = useState('10');
  const [adjustReason, setAdjustReason] = useState('');
  const [adjustNote, setAdjustNote] = useState('');
  const [adjustErr, setAdjustErr] = useState<string | null>(null);
  const [adjustSaving, setAdjustSaving] = useState(false);

  const [transferProductId, setTransferProductId] = useState('');
  const [fromLoc, setFromLoc] = useState('loc_kolkata');
  const [toLoc, setToLoc] = useState('loc_howrah');
  const [transferQty, setTransferQty] = useState('10');
  const [transferReason, setTransferReason] = useState('Inter-godown stock balancing');
  const [transferErr, setTransferErr] = useState<string | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  const effectiveLoc = alertsOnly ? '' : locationFilter;

  useEffect(() => {
    setLowStockOnly(alertsOnly);
    setPage(1);
  }, [alertsOnly]);

  const load = useCallback(() => {
    crmApi
      .getGodownProducts(token, {
        locationId: effectiveLoc || undefined,
        search,
        lowStockOnly: alertsOnly ? true : lowStockOnly,
      })
      .then((r) => {
        setItems(r.items || []);
        setCategories(r.categories || []);
        if (!transferProductId && r.items?.length) {
          setTransferProductId(r.items[0].productId);
        }
      });
  }, [token, effectiveLoc, search, lowStockOnly, alertsOnly, transferProductId]);

  useEffect(() => {
    load();
  }, [load, refreshSignal]);

  useEffect(() => {
    setPage(1);
  }, [effectiveLoc, search, lowStockOnly, alertFilter]);

  const filteredItems = useMemo(() => {
    let list = items;
    if (alertsOnly) {
      list = list.filter((it) => it.isLowStock || (it.availableSalesQty ?? 0) <= 0);
      if (alertFilter === 'OOS') list = list.filter((it) => (it.availableSalesQty ?? 0) <= 0);
      if (alertFilter === 'LOW') list = list.filter((it) => (it.availableSalesQty ?? 0) > 0 && it.isLowStock);
    }
    return list;
  }, [items, alertsOnly, alertFilter]);

  const paged = useMemo(() => filteredItems.slice((page - 1) * limit, page * limit), [filteredItems, page, limit]);

  const openAdjustModal = (item: any) => {
    setAdjustTarget(item);
    setAdjustMode('ADD');
    setAdjustQty('10');
    setAdjustReason('');
    setAdjustNote('');
    setAdjustErr(null);
  };

  const computedDelta = useMemo(() => {
    if (!adjustTarget) return 0;
    const raw = Math.max(0, Math.trunc(Number(adjustQty || 0)));
    const curr = Number(adjustTarget.availableSalesQty ?? 0);
    if (adjustMode === 'ADD') return raw;
    if (adjustMode === 'REMOVE') return -Math.min(curr, raw);
    return raw - curr;
  }, [adjustTarget, adjustMode, adjustQty]);

  const handleSaveAdjust = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!adjustTarget) return;
    setAdjustErr(null);
    if (computedDelta === 0) {
      setAdjustErr('Quantity change cannot be 0.');
      return;
    }
    if (adjustReason.trim().length < 3) {
      setAdjustErr('Please enter an audit reason (min 3 characters).');
      return;
    }
    setAdjustSaving(true);
    try {
      await crmApi.adjustInventory(token, {
        locationId: adjustTarget.locationId,
        godownProductId: adjustTarget.godownProductId,
        deltaQty: computedDelta,
        reason: `${adjustReason.trim()}${adjustNote.trim() ? ` — ${adjustNote.trim()}` : ''}`,
      });
      setMsg(`Updated ${adjustTarget.sku} stock at ${adjustTarget.locationName}.`);
      setAdjustTarget(null);
      load();
    } catch (err: any) {
      setAdjustErr(err.message || 'Failed to adjust stock');
    } finally {
      setAdjustSaving(false);
    }
  };

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    setTransferErr(null);
    if (fromLoc === toLoc) {
      setTransferErr('Source and destination godowns must be different.');
      return;
    }
    if (!(Number(transferQty) > 0)) {
      setTransferErr('Transfer quantity must be greater than 0.');
      return;
    }
    if (transferReason.trim().length < 3) {
      setTransferErr('Please enter a transfer reason.');
      return;
    }
    try {
      await crmApi.transferStock(token, {
        fromLocationId: fromLoc,
        toLocationId: toLoc,
        productId: transferProductId,
        qty: Number(transferQty),
        reason: transferReason.trim(),
      });
      setMsg('Inter-godown stock transfer completed.');
      setShowTransferModal(false);
      load();
    } catch (err: any) {
      setTransferErr(err.message || 'Transfer failed');
    }
  };

  const oosCount = items.filter((it) => (it.availableSalesQty ?? 0) <= 0).length;
  const lowCount = items.filter((it) => (it.availableSalesQty ?? 0) > 0 && it.isLowStock).length;

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <ZoneHeader
        icon={alertsOnly ? AlertTriangle : Boxes}
        title={alertsOnly ? 'Stock Alerts' : 'Global Inventory & Stock Transfers'}
        subtitle={
          alertsOnly
            ? 'SKUs at or below low-stock threshold across all godowns requiring replenishment.'
            : 'Manage godown stock levels, unit conversions, and inter-godown transfers.'
        }
        actions={
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() =>
                exportRowsToCsv(
                  alertsOnly ? 'stock-alerts.csv' : 'global-inventory.csv',
                  ['SKU', 'Product', 'Godown', 'Unit', 'Available', 'Reserved', 'Rate (INR)'],
                  filteredItems.map((it) => [
                    it.sku,
                    it.name,
                    it.locationName,
                    it.salesUnit,
                    it.availableSalesQty,
                    it.reservedSalesQty,
                    ((it.ratePaise || 0) / 100).toFixed(2),
                  ])
                )
              }
            >
              <Upload size={15} /> Export CSV
            </button>
            <button type="button" className="btn btn-outline" onClick={() => { setTransferErr(null); setShowTransferModal(true); }}>
              <ArrowRightLeft size={14} /> Transfer Stock
            </button>
            {!alertsOnly && (
              <button type="button" className="btn btn-primary" onClick={() => setShowAddProduct(true)}>
                <Plus size={15} /> Add Product
              </button>
            )}
          </div>
        }
      />

      {msg && (
        <div className="modal-section-card" style={{ borderColor: 'var(--pos-sage)', color: 'var(--pos-sage)', fontWeight: 700, display: 'flex', justifyContent: 'space-between' }}>
          <span>{msg}</span>
          <button type="button" className="btn btn-outline" style={{ padding: '2px 8px', fontSize: 11 }} onClick={() => setMsg(null)}>Dismiss</button>
        </div>
      )}

      {alertsOnly && (
        <div className="kpi-grid-3">
          <KpiCard label="Total Alerts" value={items.length} icon={AlertTriangle} valueColor="var(--pos-due)" sublabel="Across all godowns" />
          <KpiCard label="Out of Stock" value={oosCount} icon={AlertTriangle} valueColor="var(--pos-due)" sublabel="Zero sellable units" />
          <KpiCard label="Low Stock" value={lowCount} icon={AlertTriangle} valueColor="var(--pos-ochre)" sublabel="At or below threshold" />
        </div>
      )}

      <div className="card" style={{ padding: '12px 14px', display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <div style={{ position: 'relative', flex: '1 1 240px' }}>
          <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--pos-muted)' }} />
          <input
            className="input"
            style={{ paddingLeft: 32 }}
            placeholder="Search product or SKU..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        {alertsOnly ? (
          <div style={{ display: 'flex', gap: 6 }}>
            {[
              { id: 'ALL', label: `All Alerts (${items.length})` },
              { id: 'OOS', label: `Out of Stock (${oosCount})` },
              { id: 'LOW', label: `Low Stock (${lowCount})` },
            ].map((p) => (
              <button
                key={p.id}
                type="button"
                className={`period-pill ${alertFilter === p.id ? 'active' : ''}`}
                onClick={() => setAlertFilter(p.id as any)}
              >
                {p.label}
              </button>
            ))}
          </div>
        ) : (
          <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}>
            <input type="checkbox" checked={lowStockOnly} onChange={(e) => setLowStockOnly(e.target.checked)} />
            Low Stock Only
          </label>
        )}
      </div>

      <div className="table-card">
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>SKU</th>
                <th>Product</th>
                {(alertsOnly || !effectiveLoc) && <th>Godown</th>}
                <th>Sales Unit</th>
                <th className="num-col">Rate</th>
                <th className="num-col">Available</th>
                {alertsOnly && <th className="num-col">Min Threshold</th>}
                <th className="num-col">Reserved</th>
                <th className="num-col">Action</th>
              </tr>
            </thead>
            <tbody>
              {paged.map((item) => {
                const avail = Number(item.availableSalesQty ?? 0);
                const isOos = avail <= 0;
                const isLow = avail > 0 && item.isLowStock;
                return (
                  <tr key={item.godownProductId}>
                    <td className="mono-id" style={{ fontWeight: 700 }}>{item.sku}</td>
                    <td style={{ fontWeight: 600 }}>{item.name}</td>
                    {(alertsOnly || !effectiveLoc) && <td>{item.locationName}</td>}
                    <td style={{ color: 'var(--pos-muted)' }}>
                      {item.salesUnit} ({formatBaseQty(item.conversionFactorMillis, item.baseUnit)})
                    </td>
                    <td className="num-col">
                      <div>{fmtInrPaise(item.ratePaise)}</div>
                      {item.ratePerBaseUnitPaise > 0 && (
                        <div style={{ fontSize: 10.5, color: 'var(--pos-muted)' }}>
                          {fmtInrPaise(item.ratePerBaseUnitPaise)}/{item.baseUnit}
                        </div>
                      )}
                    </td>
                    <td className="num-col">
                      <span
                        className={`pill ${isOos ? 'badge-due' : isLow ? 'badge-preparing' : 'badge-active'}`}
                        style={{ fontWeight: 700 }}
                      >
                        {formatUnitQty(avail, item.salesUnit)}
                      </span>
                    </td>
                    {alertsOnly && (
                      <td className="num-col" style={{ color: 'var(--pos-muted)' }}>
                        {formatUnitQty(item.lowStockThreshold ?? 15, item.salesUnit)}
                      </td>
                    )}
                    <td className="num-col" style={{ color: item.reservedSalesQty > 0 ? 'var(--pos-ochre)' : 'var(--pos-muted)', fontWeight: item.reservedSalesQty > 0 ? 700 : 500 }}>
                      {formatUnitQty(item.reservedSalesQty || 0, item.salesUnit)}
                    </td>
                    <td className="num-col">
                      <button type="button" className="btn btn-outline" onClick={() => openAdjustModal(item)}>
                        <Sliders size={13} /> Adjust
                      </button>
                    </td>
                  </tr>
                );
              })}
              {paged.length === 0 && (
                <tr>
                  <td colSpan={8} style={{ textAlign: 'center', padding: 32, color: 'var(--pos-muted)' }}>
                    {alertsOnly ? 'No low-stock or out-of-stock alerts across any godown.' : 'No inventory items match your filters.'}
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <TablePagination
          total={filteredItems.length}
          page={page}
          limit={limit}
          onPageChange={setPage}
          onLimitChange={setLimit}
          itemLabel="SKUs"
        />
      </div>

      {showAddProduct && (
        <AddProductDrawer
          token={token}
          categories={categories}
          onClose={() => setShowAddProduct(false)}
          onCreated={(toast) => {
            setMsg(toast);
            setShowAddProduct(false);
            load();
          }}
        />
      )}

      {/* Stock Adjustment ModalCard (replaces window.prompt) */}
      <ModalCard
        open={Boolean(adjustTarget)}
        onClose={() => setAdjustTarget(null)}
        size="lg"
        title={`Update Stock — ${adjustTarget?.name || ''}`}
        codeBadge={adjustTarget?.sku}
        subtitle={
          adjustTarget
            ? `${adjustTarget.locationName} · ${adjustTarget.salesUnit} (${formatBaseQty(adjustTarget.conversionFactorMillis, adjustTarget.baseUnit)})`
            : undefined
        }
        footerLeft={
          adjustTarget && (
            <button
              type="button"
              className="btn btn-outline"
              style={{ color: 'var(--pos-due)', borderColor: 'rgba(180,67,50,0.35)' }}
              onClick={() => {
                setAdjustMode('EXACT');
                setAdjustQty('0');
                if (!adjustReason) setAdjustReason('Stock cleared to zero');
              }}
            >
              Clear Stock (Set to 0)
            </button>
          )
        }
        footerRight={
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-outline" onClick={() => setAdjustTarget(null)}>Cancel</button>
            <button type="submit" form="adjust-stock-form" className="btn btn-primary" disabled={adjustSaving}>
              {adjustSaving ? 'Saving...' : 'Save Stock Update'}
            </button>
          </div>
        }
      >
        {adjustTarget && (
          <form id="adjust-stock-form" onSubmit={handleSaveAdjust} style={{ display: 'grid', gap: 14 }}>
            <div className="kpi-grid-4">
              <div className="kpi-card">
                <div className="kpi-label">Available</div>
                <div className="kpi-value">{formatUnitQty(adjustTarget.availableSalesQty, adjustTarget.salesUnit)}</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Reserved</div>
                <div className="kpi-value">{formatUnitQty(adjustTarget.reservedSalesQty || 0, adjustTarget.salesUnit)}</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Unit Rate</div>
                <div className="kpi-value">{fmtInrPaise(adjustTarget.ratePaise)}</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Available Value</div>
                <div className="kpi-value">{fmtInrPaise((adjustTarget.availableSalesQty || 0) * (adjustTarget.ratePaise || 0))}</div>
              </div>
            </div>

            {adjustErr && <div className="field-error">{adjustErr}</div>}

            <div className="modal-section-card" style={{ display: 'grid', gap: 10 }}>
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                {(
                  [
                    { id: 'ADD', label: '+ Add Stock' },
                    { id: 'REMOVE', label: '- Remove Stock' },
                    { id: 'EXACT', label: '= Set Exact Count' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    className={`period-pill ${adjustMode === m.id ? 'active' : ''}`}
                    onClick={() => setAdjustMode(m.id)}
                  >
                    {m.label}
                  </button>
                ))}
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 2fr', gap: 10 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>
                    {adjustMode === 'EXACT' ? `New Count (${pluralizeUnit(adjustTarget.salesUnit)}) *` : `Quantity (${pluralizeUnit(adjustTarget.salesUnit)}) *`}
                  </label>
                  <input
                    className="input tabular"
                    type="number"
                    min="0"
                    value={adjustQty}
                    onChange={(e) => setAdjustQty(e.target.value)}
                    required
                  />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Reason *</label>
                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginBottom: 6 }}>
                    {['Cycle count', 'Damaged write-off', 'Supplier return'].map((chip) => (
                      <button key={chip} type="button" className="period-pill" style={{ padding: '2px 8px', fontSize: 10.5 }} onClick={() => setAdjustReason(chip)}>
                        {chip}
                      </button>
                    ))}
                  </div>
                  <input
                    className="input"
                    placeholder="e.g., Physical cycle count correction"
                    value={adjustReason}
                    onChange={(e) => setAdjustReason(e.target.value)}
                    required
                  />
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Note (Optional)</label>
                <input className="input" placeholder="Additional audit context..." value={adjustNote} onChange={(e) => setAdjustNote(e.target.value)} />
              </div>

              <div className="pill badge-packed tabular" style={{ justifyContent: 'center', padding: '6px 12px' }}>
                Preview: {formatUnitQty(adjustTarget.availableSalesQty, adjustTarget.salesUnit)} →{' '}
                {formatUnitQty(adjustTarget.availableSalesQty + computedDelta, adjustTarget.salesUnit)} (
                {computedDelta >= 0 ? `+${computedDelta}` : computedDelta} {pluralizeUnit(adjustTarget.salesUnit)})
              </div>
            </div>
          </form>
        )}
      </ModalCard>

      {/* Inter-Godown Stock Transfer ModalCard */}
      <ModalCard
        open={showTransferModal}
        onClose={() => setShowTransferModal(false)}
        size="md"
        title="Inter-Godown Stock Transfer"
        subtitle="Move sellable stock cleanly between active godowns."
        footerRight={
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-outline" onClick={() => setShowTransferModal(false)}>Cancel</button>
            <button type="submit" form="transfer-stock-form" className="btn btn-primary">Confirm Transfer</button>
          </div>
        }
      >
        <form id="transfer-stock-form" onSubmit={handleTransfer} style={{ display: 'grid', gap: 12 }}>
          {transferErr && <div className="field-error">{transferErr}</div>}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>From Godown</label>
              <select className="select" value={fromLoc} onChange={(e) => setFromLoc(e.target.value)}>
                {ALL_HUBS.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>To Godown</label>
              <select className="select" value={toLoc} onChange={(e) => setToLoc(e.target.value)}>
                {ALL_HUBS.map((h) => <option key={h.id} value={h.id}>{h.name}</option>)}
              </select>
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 10 }}>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Product *</label>
              <select className="select" value={transferProductId} onChange={(e) => setTransferProductId(e.target.value)}>
                {items.map((it) => (
                  <option key={it.productId} value={it.productId}>
                    {it.sku} — {it.name} ({it.availableSalesQty} avail)
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Quantity *</label>
              <input className="input tabular" type="number" min="1" value={transferQty} onChange={(e) => setTransferQty(e.target.value)} required />
            </div>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Audit Reason *</label>
            <input className="input" value={transferReason} onChange={(e) => setTransferReason(e.target.value)} required />
          </div>
        </form>
      </ModalCard>
    </div>
  );
}

export function GlobalCatalogPage({
  token,
  refreshSignal,
  locationFilter = '',
}: {
  token: string;
  refreshSignal: number;
  locationFilter?: string;
}) {
  const [items, setItems] = useState<any[]>([]);
  const [overview, setOverview] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [history, setHistory] = useState<any[]>([]);
  const [localLocationId] = useState('loc_kolkata');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ENABLED' | 'DISABLED'>('ALL');
  const [sortBy, setSortBy] = useState<'sku' | 'rateDesc' | 'rateAsc' | 'baseRate' | 'name'>('sku');
  const [historySearch, setHistorySearch] = useState('');

  const [catPage, setCatPage] = useState(1);
  const [catLimit, setCatLimit] = useState(15);
  const [histPage, setHistPage] = useState(1);
  const [histLimit, setHistLimit] = useState(10);

  const [editing, setEditing] = useState<any | null>(null);
  const [showAddProduct, setShowAddProduct] = useState(false);
  const [unitRatesTarget, setUnitRatesTarget] = useState<any | null>(null);
  const [assignHubTarget, setAssignHubTarget] = useState<any | null>(null);
  const [assignLocId, setAssignLocId] = useState('loc_howrah');
  const [assignStockQty, setAssignStockQty] = useState('50');

  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [recentIds, setRecentIds] = useState<Record<string, boolean>>({});
  const [expandedHubProductId, setExpandedHubProductId] = useState<string | null>(null);

  const [salesUnit, setSalesUnit] = useState('Bag');
  const [factorBase, setFactorBase] = useState('');
  const [rateRupees, setRateRupees] = useState('');
  const [minQty, setMinQty] = useState('');
  const [shipKg, setShipKg] = useState('');
  const [applyAllHubs, setApplyAllHubs] = useState(false);
  const [drawerHubs, setDrawerHubs] = useState<Record<string, boolean>>({});
  const [reason, setReason] = useState('');
  const [configError, setConfigError] = useState<string | null>(null);

  const locationId = locationFilter || localLocationId;

  const load = useCallback(() => {
    crmApi.getGodownProducts(token, { locationId, search }).then((r) => {
      setItems(r.items || []);
      setCategories(r.categories || []);
    });
    crmApi.getProductsOverview(token).then((r) => setOverview(r.products || []));
    crmApi.getRateHistory(token, locationId).then((r) => setHistory(r.history || []));
  }, [token, locationId, search]);

  useEffect(() => {
    load();
  }, [load, refreshSignal]);

  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToastMsg(null), 4000);
    return () => clearTimeout(t);
  }, [toastMsg]);

  useEffect(() => {
    setCatPage(1);
  }, [locationId, search, categoryFilter, statusFilter, sortBy]);

  useEffect(() => {
    setHistPage(1);
  }, [locationId, historySearch]);

  const hubMap = useMemo(() => {
    const m = new Map<string, any[]>();
    overview.forEach((p: any) => m.set(p.id, p.assignedHubs || p.hubs || []));
    return m;
  }, [overview]);

  const filteredItems = useMemo(() => {
    return items
      .filter((p) => {
        if (categoryFilter && p.categoryId !== categoryFilter) return false;
        if (statusFilter === 'ENABLED' && !p.isEnabled) return false;
        if (statusFilter === 'DISABLED' && p.isEnabled) return false;
        return true;
      })
      .sort((a, b) => {
        if (sortBy === 'rateDesc') return (b.ratePaise || 0) - (a.ratePaise || 0);
        if (sortBy === 'rateAsc') return (a.ratePaise || 0) - (b.ratePaise || 0);
        if (sortBy === 'baseRate') return (b.ratePerBaseUnitPaise || 0) - (a.ratePerBaseUnitPaise || 0);
        if (sortBy === 'name') return String(a.name).localeCompare(String(b.name));
        return String(a.sku).localeCompare(String(b.sku));
      });
  }, [items, categoryFilter, statusFilter, sortBy]);

  const pagedItems = useMemo(
    () => filteredItems.slice((catPage - 1) * catLimit, catPage * catLimit),
    [filteredItems, catPage, catLimit]
  );

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return history;
    return history.filter(
      (h) =>
        String(h.sku || '').toLowerCase().includes(q) ||
        String(h.productName || '').toLowerCase().includes(q) ||
        String(h.reason || '').toLowerCase().includes(q)
    );
  }, [history, historySearch]);

  const pagedHistory = useMemo(
    () => filteredHistory.slice((histPage - 1) * histLimit, histPage * histLimit),
    [filteredHistory, histPage, histLimit]
  );

  const startEdit = (item: any) => {
    setEditing(item);
    setSalesUnit(item.salesUnit || 'Bag');
    setFactorBase(String((item.conversionFactorMillis || 1000) / 1000));
    setRateRupees(String((item.ratePaise || 0) / 100));
    setMinQty(String(item.minOrderQty || 1));
    setShipKg(String((item.shippingWeightGrams || 1000) / 1000));
    setApplyAllHubs(false);
    setConfigError(null);
    const assignedSet = new Set((hubMap.get(item.productId) || []).map((h: any) => h.locationId));
    setDrawerHubs({
      loc_kolkata: assignedSet.has('loc_kolkata'),
      loc_howrah: assignedSet.has('loc_howrah'),
      loc_n24p: assignedSet.has('loc_n24p'),
    });
    setReason('');
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    if (!reason.trim()) {
      setConfigError('Audit reason is required before saving changes.');
      return;
    }
    setConfigError(null);
    await crmApi.updateGodownProduct(token, editing.godownProductId, {
      salesUnit: salesUnit.trim(),
      conversionFactorMillis: Math.round(Number(factorBase) * 1000),
      ratePaise: Math.round(Number(rateRupees) * 100),
      minOrderQty: Math.trunc(Number(minQty)),
      shippingWeightGrams: Math.round(Number(shipKg) * 1000),
      applyToAllHubs: applyAllHubs,
      reason: reason.trim(),
    });

    const prevAssigned = new Set((hubMap.get(editing.productId) || []).map((h: any) => h.locationId));
    for (const h of ALL_HUBS) {
      if (drawerHubs[h.id] && !prevAssigned.has(h.id)) {
        await crmApi.assignProductToHub(token, editing.productId, {
          locationId: h.id,
          initialStockQty: 50,
          lowStockThreshold: 15,
        });
      }
    }

    setRecentIds((prev) => ({ ...prev, [editing.godownProductId]: true }));
    setToastMsg(
      applyAllHubs
        ? `Updated ${editing.sku} rate & unit across all ${ALL_HUBS.length} godowns.`
        : `Updated ${editing.sku} configuration for ${editing.locationName}.`
    );
    setEditing(null);
    load();
  };

  const toggleEnabled = async (item: any) => {
    const nextEnabled = !item.isEnabled;
    await crmApi.updateGodownProduct(token, item.godownProductId, {
      isEnabled: nextEnabled,
      reason: nextEnabled ? 'Enabled product at hub' : 'Disabled product at hub',
    });
    setRecentIds((prev) => ({ ...prev, [item.godownProductId]: true }));
    setToastMsg(`${item.sku} (${item.name}) ${nextEnabled ? 'enabled' : 'disabled'} at ${item.locationName}.`);
    load();
  };

  const handleConfirmAssignHub = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!assignHubTarget) return;
    await crmApi.assignProductToHub(token, assignHubTarget.productId, {
      locationId: assignLocId,
      initialStockQty: Math.max(0, Math.trunc(Number(assignStockQty || 0))),
      lowStockThreshold: 15,
    });
    setToastMsg(`Assigned ${assignHubTarget.sku} to ${hubDisplayName(assignLocId)}`);
    setAssignHubTarget(null);
    load();
  };

  const editRatePaise = Math.max(0, Math.round(Number(rateRupees || 0) * 100));
  const editFactorNum = Math.max(0.1, Number(factorBase || 1));
  const editBasePaise = Math.round(editRatePaise / editFactorNum);
  const prevBasePaise = editing?.ratePerBaseUnitPaise || 0;
  const pctDelta = prevBasePaise > 0 ? ((editBasePaise - prevBasePaise) / prevBasePaise) * 100 : 0;

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      {toastMsg && (
        <div
          style={{
            position: 'fixed',
            bottom: 20,
            right: 20,
            zIndex: 1200,
            background: 'var(--pos-navy)',
            color: '#FFFFFF',
            padding: '10px 16px',
            borderRadius: 10,
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          {toastMsg}
        </div>
      )}

      <ZoneHeader
        icon={Settings}
        title="Godown Catalogue, Units & Pricing"
        subtitle="Configure godown-specific rates, sales units, conversion factors, and hub availability."
        actions={
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() =>
                exportRowsToCsv(
                  `catalogue-${locationId}.csv`,
                  ['SKU', 'Product', 'Unit', 'Conversion', 'Rate (INR)', 'Rate/Base (INR)', 'Status'],
                  filteredItems.map((p) => [
                    p.sku,
                    p.name,
                    p.salesUnit,
                    formatBaseQty(p.conversionFactorMillis, p.baseUnit),
                    (p.ratePaise / 100).toFixed(2),
                    (p.ratePerBaseUnitPaise / 100).toFixed(2),
                    p.isEnabled ? 'Enabled' : 'Disabled',
                  ])
                )
              }
            >
              <Upload size={15} /> Export CSV
            </button>
            <button type="button" className="btn btn-primary" onClick={() => setShowAddProduct(true)}>
              <Plus size={15} /> Add Product
            </button>
          </div>
        }
      />

      <div className="card" style={{ padding: '12px 14px', display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <input
          className="input"
          style={{ flex: '1 1 200px' }}
          placeholder="Search product or SKU..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select className="select" style={{ width: 'auto', minWidth: 160 }} value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
          <option value="">All Categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <select className="select" style={{ width: 'auto', minWidth: 120 }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as any)}>
          <option value="ALL">All Status</option>
          <option value="ENABLED">Enabled</option>
          <option value="DISABLED">Disabled</option>
        </select>
        <select className="select" style={{ width: 'auto', minWidth: 155 }} value={sortBy} onChange={(e) => setSortBy(e.target.value as any)}>
          <option value="sku">Sort: SKU</option>
          <option value="rateDesc">Rate High → Low</option>
          <option value="rateAsc">Rate Low → High</option>
          <option value="baseRate">Base Rate / kg</option>
          <option value="name">Product Name</option>
        </select>
        <span className="pill badge-packed tabular">
          Showing {filteredItems.length} of {items.length} products
        </span>
      </div>

      <div className="table-card">
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>SKU</th>
                <th>Product</th>
                <th>Sales Unit</th>
                <th className="num-col">Rate</th>
                <th className="num-col">Rate / Base</th>
                <th>Assigned Hubs</th>
                <th>Status</th>
                <th className="num-col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {pagedItems.map((item) => {
                const hubs = hubMap.get(item.productId) || [];
                const isAll = hubs.length >= 3;
                return (
                  <tr
                    key={item.godownProductId}
                    style={{ background: recentIds[item.godownProductId] ? 'rgba(200, 146, 65, 0.08)' : undefined }}
                  >
                    <td className="mono-id" style={{ fontWeight: 700 }}>{item.sku}</td>
                    <td style={{ fontWeight: 600 }}>{item.name}</td>
                    <td style={{ color: 'var(--pos-muted)' }}>
                      {item.salesUnit} ({formatBaseQty(item.conversionFactorMillis, item.baseUnit)})
                    </td>
                    <td className="num-col" style={{ fontWeight: 700 }}>{fmtInrPaise(item.ratePaise)}</td>
                    <td className="num-col" style={{ color: 'var(--pos-muted)' }}>
                      {fmtInrPaise(item.ratePerBaseUnitPaise)}/{item.baseUnit}
                    </td>
                    <td>
                      <button
                        type="button"
                        className={`pill ${isAll ? 'badge-active' : 'badge-preparing'}`}
                        style={{ border: 'none', cursor: 'pointer' }}
                        onClick={() => setExpandedHubProductId((prev) => (prev === item.productId ? null : item.productId))}
                      >
                        {isAll ? 'All 3 Hubs' : `${hubs.length} Hub(s)`}
                      </button>
                      {expandedHubProductId === item.productId && (
                        <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', marginTop: 4 }}>
                          {hubs.map((h: any) => (
                            <span key={h.locationId} className="pill" style={{ fontSize: 10 }}>
                              {h.code || h.locationCode}
                            </span>
                          ))}
                          {!isAll && (
                            <button
                              type="button"
                              className="pill badge-packed"
                              style={{ border: 'none', cursor: 'pointer', fontSize: 10 }}
                              onClick={() => {
                                const missing = ALL_HUBS.find((ah) => !hubs.some((h: any) => h.locationId === ah.id));
                                setAssignLocId(missing?.id || 'loc_howrah');
                                setAssignStockQty('50');
                                setAssignHubTarget(item);
                              }}
                            >
                              + Hub
                            </button>
                          )}
                        </div>
                      )}
                    </td>
                    <td>
                      <span className={`pill ${item.isEnabled ? 'badge-active' : 'badge-due'}`}>
                        {item.isEnabled ? 'Enabled' : 'Disabled'}
                      </span>
                    </td>
                    <td className="num-col">
                      <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                        <button type="button" className="btn btn-outline" onClick={() => startEdit(item)}>
                          Configure
                        </button>
                        <RowActionMenu
                          items={[
                            {
                              label: 'Unit Rates (POS)',
                              onClick: () =>
                                setUnitRatesTarget({
                                  productId: item.productId,
                                  sku: item.sku,
                                  name: item.name,
                                  baseUnit: item.baseUnit,
                                  ratePaise: item.ratePaise,
                                  factorMillis: item.conversionFactorMillis,
                                }),
                            },
                            {
                              label: item.isEnabled ? 'Disable at Hub' : 'Enable at Hub',
                              danger: item.isEnabled,
                              onClick: () => void toggleEnabled(item),
                            },
                          ]}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <TablePagination
          total={filteredItems.length}
          page={catPage}
          limit={catLimit}
          onPageChange={setCatPage}
          onLimitChange={setCatLimit}
          itemLabel="products"
        />
      </div>

      {/* Rate & Conversion History */}
      <div className="table-card">
        <div style={{ padding: '12px 16px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 10, borderBottom: '1px solid var(--pos-border)' }}>
          <div>
            <h3 style={{ fontSize: 14, fontWeight: 800 }}>Rate & Conversion History — {hubDisplayName(locationId)}</h3>
            <div style={{ fontSize: 11.5, color: 'var(--pos-muted)' }}>Audit log of pricing, unit conversions, and visibility updates</div>
          </div>
          <input
            className="input"
            style={{ width: 250 }}
            placeholder="Filter by SKU, product, or reason..."
            value={historySearch}
            onChange={(e) => setHistorySearch(e.target.value)}
          />
        </div>
        <div className="table-scroll" style={{ maxHeight: 300 }}>
          <table>
            <thead>
              <tr>
                <th>Time (IST)</th>
                <th>Product</th>
                <th>Old → New</th>
                <th>Reason</th>
              </tr>
            </thead>
            <tbody>
              {pagedHistory.map((h) => (
                <tr key={h.id}>
                  <td className="tabular" style={{ fontSize: 12, color: 'var(--pos-muted)' }}>{formatIstDateTime(h.createdAt)}</td>
                  <td>
                    <span className="mono-id" style={{ fontWeight: 700 }}>{h.sku}</span> · {h.productName}
                  </td>
                  <td className="tabular" style={{ fontSize: 12 }}>
                    {h.oldRatePaise != null && h.newRatePaise != null
                      ? `${fmtInrPaise(h.oldRatePaise)} → ${fmtInrPaise(h.newRatePaise)}`
                      : h.changeSummary || 'Updated configuration'}
                  </td>
                  <td style={{ fontSize: 12 }}>{h.reason || '—'}</td>
                </tr>
              ))}
              {pagedHistory.length === 0 && (
                <tr>
                  <td colSpan={4} style={{ textAlign: 'center', padding: 24, color: 'var(--pos-muted)' }}>
                    No rate or conversion history matches your filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <TablePagination
          total={filteredHistory.length}
          page={histPage}
          limit={histLimit}
          onPageChange={setHistPage}
          onLimitChange={setHistLimit}
          itemLabel="history entries"
        />
      </div>

      {/* Configure Godown Product ModalCard */}
      <ModalCard
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        size="md"
        title={`Configure ${editing?.name || 'Product'}`}
        codeBadge={editing?.sku}
        subtitle={editing ? `Hub: ${editing.locationName}` : undefined}
        footerRight={
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-outline" onClick={() => setEditing(null)}>Cancel</button>
            <button type="submit" form="config-godown-product-form" className="btn btn-primary">Save Configuration</button>
          </div>
        }
      >
        {editing && (
          <form id="config-godown-product-form" onSubmit={saveEdit} noValidate style={{ display: 'grid', gap: 12 }}>
            {configError && <div className="field-error">{configError}</div>}

            <div className="modal-section-card" style={{ display: 'grid', gap: 10 }}>
              <strong style={{ fontSize: 11.5, textTransform: 'uppercase', color: 'var(--pos-muted)' }}>Unit & Pricing</strong>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Sales Unit</label>
                  <select className="select" value={salesUnit} onChange={(e) => setSalesUnit(e.target.value)}>
                    {SALES_UNIT_OPTIONS.map((u) => <option key={u} value={u}>{u}</option>)}
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>
                    Conversion Factor ({editing.baseUnit} / {salesUnit})
                  </label>
                  <input className="input tabular" type="number" step="0.1" value={factorBase} onChange={(e) => setFactorBase(e.target.value)} />
                  {Number(factorBase) !== (editing.conversionFactorMillis || 1000) / 1000 && (
                    <div style={{ fontSize: 11, color: '#9A6D27', marginTop: 2 }}>
                      ⚠ Changing conversion factor affects stock unit calculations.
                    </div>
                  )}
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>
                  Rate per {salesUnit} (₹)
                </label>
                <input className="input tabular" type="number" step="0.01" value={rateRupees} onChange={(e) => setRateRupees(e.target.value)} />
                <div className="pill badge-packed tabular" style={{ marginTop: 6 }}>
                  {editFactorNum} {editing.baseUnit} {salesUnit} · {fmtInrPaise(editBasePaise)}/{editing.baseUnit}
                  {prevBasePaise > 0 && ` (Previous: ${fmtInrPaise(prevBasePaise)}/${editing.baseUnit} · ${pctDelta >= 0 ? '+' : ''}${pctDelta.toFixed(1)}%)`}
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>
                    Min Order Qty ({pluralizeUnit(salesUnit)})
                  </label>
                  <input className="input tabular" type="number" min="1" value={minQty} onChange={(e) => setMinQty(e.target.value)} />
                </div>
                <div>
                  <label
                    style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}
                    title="Total shipping weight including outer packaging, used for delivery slab calculation"
                  >
                    Shipping Weight (kg)
                  </label>
                  <input className="input tabular" type="number" step="0.1" value={shipKg} onChange={(e) => setShipKg(e.target.value)} />
                </div>
              </div>
            </div>

            <div className="modal-section-card" style={{ display: 'grid', gap: 10 }}>
              <strong style={{ fontSize: 11.5, textTransform: 'uppercase', color: 'var(--pos-muted)' }}>Rate Propagation & Hub Availability</strong>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}>
                <input type="checkbox" checked={applyAllHubs} onChange={(e) => setApplyAllHubs(e.target.checked)} />
                <span>Apply this rate & unit update to all {ALL_HUBS.length} godowns ({ALL_HUBS.map((h) => h.code).join(', ')})</span>
              </label>

              <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                {ALL_HUBS.map((h) => (
                  <label key={h.id} style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, cursor: 'pointer' }}>
                    <input
                      type="checkbox"
                      checked={Boolean(drawerHubs[h.id])}
                      onChange={(e) => setDrawerHubs((p) => ({ ...p, [h.id]: e.target.checked }))}
                    />
                    <span>{h.name} ({h.code})</span>
                  </label>
                ))}
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Audit Reason *</label>
                <div style={{ display: 'flex', gap: 5, flexWrap: 'wrap', marginBottom: 6 }}>
                  {AUDIT_REASON_CHIPS.map((c) => (
                    <button key={c} type="button" className="period-pill" onClick={() => { setReason(c); setConfigError(null); }}>
                      {c}
                    </button>
                  ))}
                </div>
                <input
                  className="input"
                  placeholder="Reason for configuration update..."
                  value={reason}
                  onChange={(e) => {
                    setReason(e.target.value);
                    setConfigError(null);
                  }}
                />
              </div>
            </div>
          </form>
        )}
      </ModalCard>

      {/* Assign Hub ModalCard (replaces window.prompt) */}
      <ModalCard
        open={Boolean(assignHubTarget)}
        onClose={() => setAssignHubTarget(null)}
        size="sm"
        title={`Assign ${assignHubTarget?.sku || ''} to Godown`}
        subtitle={assignHubTarget?.name}
        footerRight={
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-outline" onClick={() => setAssignHubTarget(null)}>Cancel</button>
            <button type="submit" form="assign-hub-form" className="btn btn-primary">Assign Hub</button>
          </div>
        }
      >
        <form id="assign-hub-form" onSubmit={handleConfirmAssignHub} style={{ display: 'grid', gap: 10 }}>
          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Target Godown</label>
            <select className="select" value={assignLocId} onChange={(e) => setAssignLocId(e.target.value)}>
              {ALL_HUBS.map((h) => <option key={h.id} value={h.id}>{h.name} ({h.code})</option>)}
            </select>
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Opening Stock (packs)</label>
            <input className="input tabular" type="number" min="0" value={assignStockQty} onChange={(e) => setAssignStockQty(e.target.value)} />
          </div>
        </form>
      </ModalCard>

      {showAddProduct && (
        <AddProductDrawer
          token={token}
          categories={categories}
          onClose={() => setShowAddProduct(false)}
          onCreated={(toast) => {
            setToastMsg(toast);
            setShowAddProduct(false);
            load();
          }}
        />
      )}

      {unitRatesTarget && (
        <ManageUnitRatesDrawer
          token={token}
          product={unitRatesTarget}
          onClose={() => setUnitRatesTarget(null)}
          onSaved={(toast) => {
            setToastMsg(toast);
            load();
          }}
        />
      )}
    </div>
  );
}
