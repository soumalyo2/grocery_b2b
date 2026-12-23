import { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Plus } from 'lucide-react';
import { crmApi, exportRowsToCsv, formatBaseQty, formatRupees } from '../services/api';
import { AddProductDrawer } from '../components/AddProductDrawer';
import { ManageUnitRatesDrawer } from '../components/ManageUnitRatesDrawer';
import { formatIstDateTime } from '../../../shared/utils/auditFormatter';

export function GlobalInventoryPage({ token, refreshSignal }: { token: string; refreshSignal: number }) {
  const [items, setItems] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [locationId, setLocationId] = useState('loc_kolkata');
  const [search, setSearch] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [showAddProduct, setShowAddProduct] = useState(false);
  const [unitRatesTarget, setUnitRatesTarget] = useState<any | null>(null);

  const [transferProductId, setTransferProductId] = useState('prod_012');
  const [fromLoc, setFromLoc] = useState('loc_kolkata');
  const [toLoc, setToLoc] = useState('loc_howrah');
  const [transferQty, setTransferQty] = useState('10');
  const [transferReason, setTransferReason] = useState('Inter-godown stock balancing');
  const [msg, setMsg] = useState<string | null>(null);

  const load = useCallback(() => {
    crmApi.getGodownProducts(token, { locationId, search, lowStockOnly }).then((r) => {
      setItems(r.items);
      setCategories(r.categories);
    });
  }, [token, locationId, search, lowStockOnly]);

  useEffect(() => {
    load();
  }, [load, refreshSignal]);

  const handleCorrectStock = async (item: any) => {
    const val = window.prompt(
      `Stock adjustment in ${item.salesUnit}s for ${item.name} at ${item.locationName} (e.g. 20 or -5):`
    );
    if (!val) return;
    const deltaQty = Math.trunc(Number(val));
    if (!deltaQty) return;
    const reason = window.prompt('Audit reason:') || 'Super Admin stock correction';
    await crmApi.adjustInventory(token, {
      locationId: item.locationId,
      godownProductId: item.godownProductId,
      deltaQty,
      reason,
    });
    load();
  };

  const handleTransfer = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg(null);
    try {
      await crmApi.transferStock(token, {
        fromLocationId: fromLoc,
        toLocationId: toLoc,
        productId: transferProductId,
        qty: Number(transferQty),
        reason: transferReason,
      });
      setMsg('Stock transfer completed.');
      load();
    } catch (err: any) {
      setMsg(err.message);
    }
  };

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
        <h1 style={{ fontSize: 22, fontWeight: 800 }}>Global Inventory & Stock Transfers</h1>
        <button type="button" className="btn btn-primary" onClick={() => setShowAddProduct(true)}>
          <Plus size={15} />
          Add Product
        </button>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <h3 style={{ fontSize: 14, fontWeight: 800, marginBottom: 10 }}>Inter-Godown Stock Transfer</h3>
        {msg && <div style={{ fontSize: 13, color: '#1d4ed8', marginBottom: 8 }}>{msg}</div>}
        <form onSubmit={handleTransfer} className="toolbar" style={{ marginBottom: 0 }}>
          <select className="select" value={fromLoc} onChange={(e) => setFromLoc(e.target.value)}>
            <option value="loc_kolkata">From: Kolkata Central</option>
            <option value="loc_howrah">From: Howrah Hub</option>
            <option value="loc_n24p">From: North 24 Parganas</option>
          </select>
          <select className="select" value={toLoc} onChange={(e) => setToLoc(e.target.value)}>
            <option value="loc_howrah">To: Howrah Hub</option>
            <option value="loc_kolkata">To: Kolkata Central</option>
            <option value="loc_n24p">To: North 24 Parganas</option>
          </select>
          <input className="input" value={transferProductId} onChange={(e) => setTransferProductId(e.target.value)} placeholder="Product ID (e.g. prod_012)" style={{ width: 150 }} />
          <input className="input" type="number" min="1" value={transferQty} onChange={(e) => setTransferQty(e.target.value)} style={{ width: 90 }} />
          <input className="input" value={transferReason} onChange={(e) => setTransferReason(e.target.value)} placeholder="Reason" />
          <button type="submit" className="btn btn-primary">Transfer Stock</button>
        </form>
      </div>

      <div className="toolbar">
        <select className="select" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
          <option value="loc_kolkata">Kolkata Central</option>
          <option value="loc_howrah">Howrah Hub</option>
          <option value="loc_n24p">North 24 Parganas</option>
        </select>
        <input className="input" placeholder="Search product or SKU..." value={search} onChange={(e) => setSearch(e.target.value)} />
        <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 600 }}>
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
              <th>Sales Unit</th>
              <th>Rate</th>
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
                <td>{formatRupees(item.ratePaise)}</td>
                <td>
                  <span className={item.isLowStock ? 'pill pill-low' : ''} style={{ fontWeight: 700 }}>
                    {item.availableSalesQty} {item.salesUnit}s
                  </span>
                </td>
                <td>{item.reservedSalesQty} {item.salesUnit}s</td>
                <td>
                  <button className="btn btn-outline" onClick={() => handleCorrectStock(item)}>Adjust</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {showAddProduct && (
        <AddProductDrawer
          token={token}
          categories={categories}
          onClose={() => setShowAddProduct(false)}
          onCreated={(toast) => {
            setMsg(toast);
            load();
          }}
        />
      )}
    </div>
  );
}

const SALES_UNIT_OPTIONS = ['Bag', 'Box', 'Carton', 'Crate', 'Tin', 'Bottle', 'Packet', 'Sack', 'Pouch'];
const AUDIT_REASON_CHIPS = [
  'Supplier rate revision',
  'Market adjustment',
  'Pack size change',
  'Promo price',
];
const ALL_HUBS = [
  { id: 'loc_kolkata', name: 'Kolkata Central', code: 'KOL' },
  { id: 'loc_howrah', name: 'Howrah Hub', code: 'HWH' },
  { id: 'loc_n24p', name: 'North 24 Parganas', code: 'N24' },
];

export function GlobalCatalogPage({ token, refreshSignal }: { token: string; refreshSignal: number }) {
  const [items, setItems] = useState<any[]>([]);
  const [overview, setOverview] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [history, setHistory] = useState<any[]>([]);
  const [locationId, setLocationId] = useState('loc_kolkata');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<'ALL' | 'ENABLED' | 'DISABLED'>('ALL');
  const [sortBy, setSortBy] = useState<'sku' | 'rateDesc' | 'rateAsc' | 'baseRate' | 'name'>('sku');
  const [historySearch, setHistorySearch] = useState('');
  const [editing, setEditing] = useState<any | null>(null);
  const [showAddProduct, setShowAddProduct] = useState(false);
  const [unitRatesTarget, setUnitRatesTarget] = useState<any | null>(null);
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

  const load = useCallback(() => {
    crmApi.getGodownProducts(token, { locationId, search }).then((r) => {
      setItems(r.items);
      setCategories(r.categories);
    });
    crmApi.getProductsOverview(token).then((r) => setOverview(r.products));
    crmApi.getRateHistory(token, locationId).then((r) => setHistory(r.history));
  }, [token, locationId, search]);

  useEffect(() => {
    load();
  }, [load, refreshSignal]);

  const hubMap = useMemo(
    () => new Map(overview.map((p: any) => [p.id, p.assignedHubs || []])),
    [overview]
  );

  const filteredItems = useMemo(() => {
    const list = items.filter((p) => {
      if (categoryFilter && p.categoryId !== categoryFilter) return false;
      if (statusFilter === 'ENABLED' && !p.isEnabled) return false;
      if (statusFilter === 'DISABLED' && p.isEnabled) return false;
      return true;
    });
    return [...list].sort((a, b) => {
      if (sortBy === 'rateDesc') return (b.ratePaise || 0) - (a.ratePaise || 0);
      if (sortBy === 'rateAsc') return (a.ratePaise || 0) - (b.ratePaise || 0);
      if (sortBy === 'baseRate') return (b.ratePerBaseUnitPaise || 0) - (a.ratePerBaseUnitPaise || 0);
      if (sortBy === 'name') return String(a.name).localeCompare(String(b.name));
      return String(a.sku).localeCompare(String(b.sku));
    });
  }, [items, categoryFilter, statusFilter, sortBy]);

  const filteredHistory = useMemo(() => {
    const q = historySearch.trim().toLowerCase();
    if (!q) return history;
    return history.filter(
      (h) =>
        String(h.product_name || '').toLowerCase().includes(q) ||
        String(h.sku || '').toLowerCase().includes(q) ||
        String(h.reason || '').toLowerCase().includes(q)
    );
  }, [history, historySearch]);

  const openEdit = (item: any) => {
    setEditing(item);
    setSalesUnit(item.salesUnit);
    setFactorBase(String(item.conversionFactorMillis / 1000));
    setRateRupees(String(item.ratePaise / 100));
    setMinQty(String(item.minOrderQty));
    setShipKg(String(item.shippingWeightGrams / 1000));
    setApplyAllHubs(false);
    const assigned = hubMap.get(item.productId) || [];
    const assignedSet = new Set(assigned.map((h: any) => h.locationId));
    setDrawerHubs({
      loc_kolkata: assignedSet.has('loc_kolkata'),
      loc_howrah: assignedSet.has('loc_howrah'),
      loc_n24p: assignedSet.has('loc_n24p'),
    });
    setReason('');
  };

  const saveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing || !reason.trim()) return;
    await crmApi.updateGodownProduct(token, editing.godownProductId, {
      salesUnit: salesUnit.trim(),
      conversionFactorMillis: Math.round(Number(factorBase) * 1000),
      ratePaise: Math.round(Number(rateRupees) * 100),
      minOrderQty: Math.trunc(Number(minQty)),
      shippingWeightGrams: Math.round(Number(shipKg) * 1000),
      applyToAllHubs: applyAllHubs,
      reason: reason.trim(),
    });

    // Assign any newly checked hubs inside the drawer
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
        ? `Updated ${editing.sku} rate & unit across all 3 godowns.`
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

  const handleAssignHub = async (productId: string, sku: string) => {
    const target = window.prompt(`Enter godown ID to assign ${sku} (loc_kolkata, loc_howrah, or loc_n24p):`, 'loc_howrah');
    if (!target) return;
    const stockStr = window.prompt('Initial stock quantity (packs):', '50');
    await crmApi.assignProductToHub(token, productId, {
      locationId: target.trim(),
      initialStockQty: Math.max(0, Math.trunc(Number(stockStr || 0))),
      lowStockThreshold: 15,
    });
    setToastMsg(`Assigned ${sku} to ${target.trim()}`);
    load();
  };

  const editRatePaise = Math.max(0, Math.round(Number(rateRupees || 0) * 100));
  const editFactorNum = Math.max(0.1, Number(factorBase || 1));
  const editBasePaise = Math.round(editRatePaise / editFactorNum);
  const prevBasePaise = editing?.ratePerBaseUnitPaise || 0;
  const pctDelta = prevBasePaise > 0 ? ((editBasePaise - prevBasePaise) / prevBasePaise) * 100 : 0;

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14, flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 800 }}>Godown Catalogue, Units & Pricing</h1>
          <p style={{ fontSize: 13, color: 'var(--slate)' }}>
            Configure godown-specific rates, sales units, conversion factors, and hub availability.
          </p>
        </div>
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
            <Download size={14} />
            Export CSV
          </button>
          <button type="button" className="btn btn-primary" onClick={() => setShowAddProduct(true)}>
            <Plus size={15} />
            Add Product
          </button>
        </div>
      </div>

      {toastMsg && (
        <div className="pill pill-accepted" style={{ marginBottom: 12, padding: '8px 14px', fontSize: 12.5, display: 'inline-flex', gap: 10, alignItems: 'center' }}>
          <span>{toastMsg}</span>
          <button type="button" onClick={() => setToastMsg(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', fontWeight: 800 }}>✕</button>
        </div>
      )}

      <div className="toolbar" style={{ flexWrap: 'wrap' }}>
        <select className="select" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
          <option value="loc_kolkata">Kolkata Central</option>
          <option value="loc_howrah">Howrah Hub</option>
          <option value="loc_n24p">North 24 Parganas</option>
        </select>
        <input className="input" placeholder="Search SKU or product..." value={search} onChange={(e) => setSearch(e.target.value)} style={{ minWidth: 200, flex: 1 }} />
        <select className="select" value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
          <option value="">All Categories</option>
          {categories.map((c) => (
            <option key={c.id} value={c.id}>{c.name}</option>
          ))}
        </select>
        <select className="select" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as any)}>
          <option value="ALL">All Statuses</option>
          <option value="ENABLED">Enabled</option>
          <option value="DISABLED">Disabled</option>
        </select>
        <select className="select" value={sortBy} onChange={(e) => setSortBy(e.target.value as any)}>
          <option value="sku">Sort: SKU</option>
          <option value="rateDesc">Sort: Rate High→Low</option>
          <option value="rateAsc">Sort: Rate Low→High</option>
          <option value="baseRate">Sort: Base Rate/kg</option>
          <option value="name">Sort: Product Name</option>
        </select>
        <span className="pill" style={{ background: '#e8e0d1', color: '#3b595c' }}>
          Showing {filteredItems.length} of {items.length} products
        </span>
      </div>

      <div className="card table-wrap" style={{ marginBottom: 18 }}>
        <table>
          <thead>
            <tr>
              <th>SKU</th>
              <th>Product</th>
              <th>Unit & Conversion</th>
              <th>Rate / Unit</th>
              <th>Rate / Base</th>
              <th>Assigned Hubs</th>
              <th>Status</th>
              <th>Actions</th>
            </tr>
          </thead>
          <tbody>
            {filteredItems.map((p) => {
              const hubs = hubMap.get(p.productId) || [];
              const isRecent = !!recentIds[p.godownProductId];
              const isHubExpanded = expandedHubProductId === p.productId;
              return (
                <tr key={p.godownProductId} style={isRecent ? { background: 'rgba(200, 155, 94, 0.12)' } : undefined}>
                  <td style={{ fontWeight: 700 }}>{p.sku}</td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{p.name}</div>
                    {p.variety && <div style={{ fontSize: 11, color: 'var(--slate)' }}>{p.variety}</div>}
                  </td>
                  <td>{p.salesUnit} ({formatBaseQty(p.conversionFactorMillis, p.baseUnit)})</td>
                  <td style={{ fontWeight: 800 }}>{formatRupees(p.ratePaise)}</td>
                  <td style={{ fontSize: 12, color: 'var(--slate)' }}>{formatRupees(p.ratePerBaseUnitPaise)}/{p.baseUnit}</td>
                  <td>
                    <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap', alignItems: 'center' }}>
                      {hubs.length === 3 && !isHubExpanded ? (
                        <button
                          type="button"
                          className="pill pill-accepted"
                          style={{ border: 'none', cursor: 'pointer' }}
                          title="Click to inspect individual hubs"
                          onClick={() => setExpandedHubProductId(p.productId)}
                        >
                          All 3 Hubs ▾
                        </button>
                      ) : (
                        hubs.map((h: any) => (
                          <span key={h.locationId} className="pill pill-pending" title={h.name}>{h.code}</span>
                        ))
                      )}
                      {hubs.length === 3 && isHubExpanded && (
                        <button
                          type="button"
                          className="period-pill"
                          onClick={() => setExpandedHubProductId(null)}
                        >
                          ▴
                        </button>
                      )}
                      {hubs.length < 3 && (
                        <button
                          type="button"
                          className="period-pill"
                          onClick={() => handleAssignHub(p.productId, p.sku)}
                        >
                          + Hub
                        </button>
                      )}
                    </div>
                  </td>
                  <td>
                    <span className={`pill ${p.isEnabled ? 'pill-accepted' : 'pill-rejected'}`}>
                      {p.isEnabled ? 'Enabled' : 'Disabled'}
                    </span>
                  </td>
                  <td style={{ display: 'flex', gap: 6 }}>
                    <button className="btn btn-primary" onClick={() => openEdit(p)}>Configure</button>
                    <button className="btn btn-outline" onClick={() => setUnitRatesTarget(p)}>Unit Rates</button>
                    <button className="btn btn-outline" onClick={() => toggleEnabled(p)}>
                      {p.isEnabled ? 'Disable' : 'Enable'}
                    </button>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="card table-wrap">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10, flexWrap: 'wrap', gap: 8 }}>
          <h3 style={{ fontSize: 15, fontWeight: 800 }}>Rate & Conversion History ({locationId})</h3>
          <input
            className="input"
            placeholder="Filter history by SKU, product, or reason..."
            value={historySearch}
            onChange={(e) => setHistorySearch(e.target.value)}
            style={{ minWidth: 240 }}
          />
        </div>
        {filteredHistory.length === 0 ? (
          <p style={{ fontSize: 13, color: '#64748b' }}>No rate/conversion edits recorded yet.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Timestamp (IST)</th>
                <th>SKU / Product</th>
                <th>Godown</th>
                <th>Field Changed</th>
                <th>Old → New Value</th>
                <th>Audit Reason</th>
                <th>Updated By</th>
              </tr>
            </thead>
            <tbody>
              {filteredHistory.map((h) => {
                const rateChanged = h.previous_rate_paise !== h.new_rate_paise;
                const factorChanged = h.previous_conversion_millis !== h.new_conversion_millis;
                const fieldChanged = rateChanged && factorChanged
                  ? 'Rate & Factor'
                  : rateChanged
                  ? 'Rate / Unit'
                  : factorChanged
                  ? 'Conversion Factor'
                  : 'Status / Config';
                return (
                  <tr key={h.id}>
                    <td style={{ fontSize: 12, color: '#64748b', whiteSpace: 'nowrap' }}>{formatIstDateTime(h.created_at)}</td>
                    <td>
                      <div style={{ fontWeight: 700 }}>{h.sku}</div>
                      <div style={{ fontSize: 11.5, color: 'var(--slate)' }}>{h.product_name}</div>
                    </td>
                    <td>{h.location_name}</td>
                    <td><span className="pill pill-pending">{fieldChanged}</span></td>
                    <td style={{ fontSize: 12 }}>
                      {rateChanged && (
                        <div>{formatRupees(h.previous_rate_paise)} → <strong>{formatRupees(h.new_rate_paise)}</strong></div>
                      )}
                      {factorChanged && (
                        <div>{h.previous_conversion_millis / 1000} → <strong>{h.new_conversion_millis / 1000}</strong></div>
                      )}
                      {!rateChanged && !factorChanged && <span style={{ color: 'var(--slate)' }}>Config / Visibility</span>}
                    </td>
                    <td>{h.reason}</td>
                    <td style={{ fontWeight: 600 }}>{h.actor_name}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>

      {editing && (
        <div className="drawer-backdrop" onClick={() => setEditing(null)}>
          <div className="drawer" onClick={(e) => e.stopPropagation()}>
            <h2 style={{ fontSize: 18, fontWeight: 800, marginBottom: 4 }}>Configure Godown Product</h2>
            <p style={{ fontSize: 13, color: '#64748b', marginBottom: 16 }}>
              {editing.name} ({editing.sku}) — {editing.locationName}
            </p>
            <form onSubmit={saveEdit} style={{ display: 'grid', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>Sales Unit *</label>
                <select className="select" style={{ width: '100%' }} value={salesUnit} onChange={(e) => setSalesUnit(e.target.value)} required>
                  {!SALES_UNIT_OPTIONS.includes(salesUnit) && <option value={salesUnit}>{salesUnit}</option>}
                  {SALES_UNIT_OPTIONS.map((u) => (
                    <option key={u} value={u}>{u}</option>
                  ))}
                </select>
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>Conversion Factor ({editing.baseUnit} per {salesUnit || 'unit'}) *</label>
                <input className="input" type="number" step="0.1" style={{ width: '100%' }} value={factorBase} onChange={(e) => setFactorBase(e.target.value)} required />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>Rate per Sales Unit (₹) *</label>
                <input className="input" type="number" step="0.01" style={{ width: '100%' }} value={rateRupees} onChange={(e) => setRateRupees(e.target.value)} required />
                <div className="pill pill-pending" style={{ marginTop: 6, display: 'block', textAlign: 'center' }}>
                  {editFactorNum} {editing.baseUnit} {salesUnit} · {formatRupees(editBasePaise)}/{editing.baseUnit} (Previous: {formatRupees(prevBasePaise)}/{editing.baseUnit} · {pctDelta >= 0 ? '+' : ''}{pctDelta.toFixed(1)}%)
                </div>
              </div>
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>Min Order Qty</label>
                  <input className="input" type="number" style={{ width: '100%' }} value={minQty} onChange={(e) => setMinQty(e.target.value)} required />
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>Shipping Weight (kg)</label>
                  <input className="input" type="number" step="0.1" style={{ width: '100%' }} value={shipKg} onChange={(e) => setShipKg(e.target.value)} required />
                </div>
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 700, background: 'var(--bg-base)', padding: 10, borderRadius: 10, border: '1px solid var(--border)', cursor: 'pointer' }}>
                <input type="checkbox" checked={applyAllHubs} onChange={(e) => setApplyAllHubs(e.target.checked)} />
                <span>Apply this rate & unit update to all 3 godowns (KOL, HWH, N24)</span>
              </label>

              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 6 }}>Assigned Hubs</label>
                <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap' }}>
                  {ALL_HUBS.map((h) => (
                    <label key={h.id} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700, cursor: 'pointer' }}>
                      <input
                        type="checkbox"
                        checked={!!drawerHubs[h.id]}
                        onChange={(e) => setDrawerHubs((p) => ({ ...p, [h.id]: e.target.checked }))}
                      />
                      <span>{h.code}</span>
                    </label>
                  ))}
                </div>
              </div>

              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>Audit Reason *</label>
                <input
                  className="input"
                  style={{ width: '100%' }}
                  placeholder="Enter reason for rate/unit change..."
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  required
                />
                <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 6 }}>
                  {AUDIT_REASON_CHIPS.map((chip) => (
                    <button
                      key={chip}
                      type="button"
                      className="period-pill"
                      onClick={() => setReason(chip)}
                    >
                      {chip}
                    </button>
                  ))}
                </div>
              </div>
              <div style={{ display: 'flex', gap: 10, marginTop: 6 }}>
                <button type="submit" className="btn btn-primary">Save Configuration</button>
                <button type="button" className="btn btn-outline" onClick={() => setEditing(null)}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}

      {showAddProduct && (
        <AddProductDrawer
          token={token}
          categories={categories}
          onClose={() => setShowAddProduct(false)}
          onCreated={(toast) => {
            setToastMsg(toast);
            load();
          }}
        />
      )}
      {unitRatesTarget && (
        <ManageUnitRatesDrawer
          token={token}
          product={unitRatesTarget}
          onClose={() => setUnitRatesTarget(null)}
          onSaved={(m) => setToastMsg(m)}
        />
      )}
    </div>
  );
}
