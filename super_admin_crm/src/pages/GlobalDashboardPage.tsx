import { useEffect, useMemo, useState } from 'react';
import {
  Globe,
  ShoppingBag,
  Users,
  Boxes,
  AlertTriangle,
  Clock,
  Download,
  Plus,
} from 'lucide-react';
import { crmApi, exportRowsToCsv, formatRupees } from '../services/api';
import {
  DatePeriod,
  KpiCard,
  LedgerCard,
  QuickPeriodPills,
  SkeletonRows,
  ZoneHeader,
  filterByPeriod,
} from '../components/FourZoneUI';

const HUB_COLORS: Record<string, string> = {
  loc_kolkata: '#3B595C',
  loc_howrah: '#C89B5E',
  loc_n24p: '#6E8576',
};

export function GlobalDashboardPage({
  token,
  refreshSignal,
  locationFilter,
  onChangeLocationFilter,
  onNavigate,
}: {
  token: string;
  refreshSignal: number;
  locationFilter: string;
  onChangeLocationFilter: (loc: string) => void;
  onNavigate: (tab: string) => void;
}) {
  const [data, setData] = useState<{ metrics: any; recentBookings: any[]; recentLogs: any[] } | null>(null);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [period, setPeriod] = useState<DatePeriod>('ALL');
  const [activeKpiFilter, setActiveKpiFilter] = useState<string | null>(null);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [barMetric, setBarMetric] = useState<'value' | 'count'>('value');
  const [hoveredHub, setHoveredHub] = useState<string | null>(null);
  const [hoveredBar, setHoveredBar] = useState<string | null>(null);

  const [showLowStockDrawer, setShowLowStockDrawer] = useState(false);
  const [lowStockItems, setLowStockItems] = useState<any[]>([]);
  const [showQuickAction, setShowQuickAction] = useState(false);
  const [inspectBooking, setInspectBooking] = useState<any | null>(null);

  useEffect(() => {
    setLoading(true);
    crmApi
      .getDashboard(token, locationFilter || undefined)
      .then(setData)
      .finally(() => setLoading(false));
  }, [token, locationFilter, refreshSignal]);

  const openLowStock = async () => {
    setActiveKpiFilter('LOW_STOCK');
    setShowLowStockDrawer(true);
    const res = await crmApi.getGodownProducts(token, {
      locationId: locationFilter || undefined,
      lowStockOnly: true,
    });
    setLowStockItems(res.items);
  };

  const quickRestock = async (item: any) => {
    await crmApi.adjustInventory(token, {
      locationId: item.locationId,
      godownProductId: item.godownProductId,
      deltaQty: 25,
      reason: 'Dashboard quick restock (+25 units)',
    });
    const res = await crmApi.getGodownProducts(token, {
      locationId: locationFilter || undefined,
      lowStockOnly: true,
    });
    setLowStockItems(res.items);
    const dash = await crmApi.getDashboard(token, locationFilter || undefined);
    setData(dash);
  };

  const metrics = data?.metrics;
  const recentBookings = data?.recentBookings || [];

  const filteredBookings = useMemo(() => {
    return recentBookings.filter((b: any) => {
      if (!filterByPeriod(b.createdAt, period)) return false;
      if (activeKpiFilter === 'PENDING' && b.status !== 'PENDING') return false;
      if (selectedDay && !String(b.createdAt).startsWith(selectedDay)) return false;
      if (!search.trim()) return true;
      const q = search.toLowerCase();
      return (
        b.bookingNumber.toLowerCase().includes(q) ||
        (b.shopName || b.customerName || '').toLowerCase().includes(q) ||
        b.locationName.toLowerCase().includes(q)
      );
    });
  }, [recentBookings, period, activeKpiFilter, selectedDay, search]);

  const hubShare = useMemo(() => {
    const perf = metrics?.locationPerformance || [];
    const total = perf.reduce((s: number, l: any) => s + (l.bookingValuePaise || 0), 0);
    return perf.map((l: any) => {
      const val = l.bookingValuePaise || 0;
      const pct = total > 0 ? Math.round((val / total) * 100) : Math.round(100 / Math.max(1, perf.length));
      return { ...l, val, pct, color: HUB_COLORS[l.locationId] || '#3B595C' };
    });
  }, [metrics]);

  const slaPct = useMemo(() => {
    if (!metrics || metrics.totalBookings === 0) return 100;
    const good = metrics.totalBookings - (metrics.rejectedBookings || 0);
    return Math.max(0, Math.min(100, Math.round((good / metrics.totalBookings) * 100)));
  }, [metrics]);

  if (loading && !data) {
    return (
      <div>
        <ZoneHeader icon={Globe} title="Global Ecosystem Overview" subtitle="Loading live metrics..." />
        <SkeletonRows rows={6} />
      </div>
    );
  }

  if (!metrics) return null;

  const trends = metrics.bookingTrends || [];
  const maxBar = Math.max(
    1,
    ...trends.map((t: any) => (barMetric === 'value' ? t.valuePaise || 0 : t.count || 0))
  );

  const focusedHub = hubShare.find((h: any) => h.locationId === (hoveredHub || locationFilter));

  return (
    <div>
      <ZoneHeader
        icon={Globe}
        title="Global Ecosystem Overview"
        subtitle={
          locationFilter
            ? `Scoped to ${hubShare.find((h: any) => h.locationId === locationFilter)?.locationName || locationFilter} · Period: ${period}`
            : `All 3 Godowns · ${metrics.totalBookings} total bookings · Period: ${period}`
        }
        actions={
          <>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() =>
                exportRowsToCsv(
                  'global-bookings-overview.csv',
                  ['Booking #', 'Godown', 'Customer', 'Weight (kg)', 'Grand Total (INR)', 'Status'],
                  filteredBookings.map((b: any) => [
                    b.bookingNumber,
                    b.locationName,
                    b.shopName || b.customerName,
                    ((b.totalShippingWeightGrams || 0) / 1000).toFixed(1),
                    ((b.grandTotalPaise || 0) / 100).toFixed(2),
                    b.status,
                  ])
                )
              }
            >
              <Download size={15} />
              Export CSV
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => setShowQuickAction(true)}
            >
              <Plus size={15} />
              Quick Action
            </button>
          </>
        }
      />

      {/* Zone 2: 5 Interactive KPI Drill-Down Cards */}
      <div className="kpi-grid-5">
        <KpiCard
          label="Total Customers"
          value={metrics.totalCustomers}
          icon={Users}
          sublabel="Registered B2B shops"
          actionLabel="Open directory"
          onClick={() => onNavigate('customers')}
        />
        <KpiCard
          label="Total Bookings"
          value={metrics.totalBookings}
          icon={ShoppingBag}
          sublabel={`${metrics.acceptedBookings} active · ${metrics.deliveredBookings} delivered`}
          actionLabel="Reset table filter"
          active={activeKpiFilter === null && selectedDay === null}
          onClick={() => {
            setActiveKpiFilter(null);
            setSelectedDay(null);
          }}
        />
        <KpiCard
          label="Pending Review"
          value={metrics.pendingBookings}
          icon={Clock}
          valueColor="#C89B5E"
          sublabel="Click to filter pending"
          actionLabel={activeKpiFilter === 'PENDING' ? 'Clear filter' : 'Filter table'}
          active={activeKpiFilter === 'PENDING'}
          onClick={() =>
            setActiveKpiFilter((prev) => (prev === 'PENDING' ? null : 'PENDING'))
          }
        />
        <KpiCard
          label="Inventory Value"
          value={formatRupees(metrics.inventoryValuePaise)}
          icon={Boxes}
          sublabel={`${metrics.totalSkus} enabled godown SKUs`}
          actionLabel="Manage stock"
          onClick={() => onNavigate('inventory')}
        />
        <KpiCard
          label="Low Stock Alerts"
          value={metrics.lowStockCount}
          icon={AlertTriangle}
          valueColor={metrics.lowStockCount > 0 ? '#B85446' : '#6E8576'}
          sublabel="Requires replenishment"
          actionLabel="Open restock drawer"
          active={activeKpiFilter === 'LOW_STOCK'}
          onClick={openLowStock}
        />
      </div>

      {/* Zone 3: Cross-Filtering Analytical Visualizations */}
      <div className="charts-grid-3">
        {/* Left Card: Hub Share Donut Ring Chart */}
        <div className="raised-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h3 style={{ fontSize: 14, fontWeight: 800 }}>Hub Share Breakdown</h3>
            {locationFilter && (
              <button
                type="button"
                className="period-pill active"
                onClick={() => onChangeLocationFilter('')}
              >
                Clear Hub
              </button>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
            <svg width="124" height="124" viewBox="0 0 120 120">
              <circle cx="60" cy="60" r="44" fill="none" stroke="#E8E0D1" strokeWidth="16" />
              {(() => {
                const circumference = 2 * Math.PI * 44;
                let offset = 0;
                return hubShare.map((h: any) => {
                  const dash = (h.pct / 100) * circumference;
                  const el = (
                    <circle
                      key={h.locationId}
                      cx="60"
                      cy="60"
                      r="44"
                      fill="none"
                      stroke={h.color}
                      strokeWidth={locationFilter === h.locationId ? '20' : '16'}
                      strokeDasharray={`${dash} ${circumference - dash}`}
                      strokeDashoffset={-offset}
                      transform="rotate(-90 60 60)"
                      style={{ cursor: 'pointer', transition: 'all 150ms ease' }}
                      onMouseEnter={() => setHoveredHub(h.locationId)}
                      onMouseLeave={() => setHoveredHub(null)}
                      onClick={() =>
                        onChangeLocationFilter(
                          locationFilter === h.locationId ? '' : h.locationId
                        )
                      }
                    />
                  );
                  offset += dash;
                  return el;
                });
              })()}
              <text x="60" y="56" textAnchor="middle" fontSize="13" fontWeight="800" fill="#1F2929">
                {focusedHub ? `${focusedHub.pct}%` : `${hubShare.length} Hubs`}
              </text>
              <text x="60" y="72" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="#687373">
                {focusedHub ? focusedHub.locationName.split(' ')[0] : 'Click slice'}
              </text>
            </svg>

            <div style={{ flex: 1, display: 'grid', gap: 8 }}>
              {hubShare.map((h: any) => (
                <button
                  key={h.locationId}
                  type="button"
                  className="triage-row"
                  style={{
                    padding: '6px 9px',
                    borderColor: locationFilter === h.locationId ? h.color : undefined,
                  }}
                  onMouseEnter={() => setHoveredHub(h.locationId)}
                  onMouseLeave={() => setHoveredHub(null)}
                  onClick={() =>
                    onChangeLocationFilter(
                      locationFilter === h.locationId ? '' : h.locationId
                    )
                  }
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700 }}>
                    <span style={{ width: 9, height: 9, borderRadius: 99, background: h.color }} />
                    {h.locationName}
                  </span>
                  <span className="num-col" style={{ fontSize: 11.5 }}>{formatRupees(h.val)}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Center Card: Booking & Fulfilment Volume Bar Chart */}
        <div className="raised-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12 }}>
            <h3 style={{ fontSize: 14, fontWeight: 800 }}>Booking Volume Trend</h3>
            <div style={{ display: 'flex', gap: 4 }}>
              <button
                type="button"
                className={`period-pill ${barMetric === 'value' ? 'active' : ''}`}
                onClick={() => setBarMetric('value')}
              >
                ₹ Value
              </button>
              <button
                type="button"
                className={`period-pill ${barMetric === 'count' ? 'active' : ''}`}
                onClick={() => setBarMetric('count')}
              >
                Orders
              </button>
            </div>
          </div>

          {trends.length === 0 ? (
            <div className="empty-state" style={{ padding: '24px 10px' }}>No trend bars recorded yet.</div>
          ) : (
            <div style={{ display: 'flex', alignItems: 'flex-end', gap: 8, height: 124, paddingTop: 18 }}>
              {trends.map((t: any) => {
                const raw = barMetric === 'value' ? t.valuePaise || 0 : t.count || 0;
                const hPct = Math.max(12, Math.round((raw / maxBar) * 100));
                const isSelected = selectedDay === t.day;
                return (
                  <div
                    key={t.day}
                    style={{
                      flex: 1,
                      display: 'flex',
                      flexDirection: 'column',
                      alignItems: 'center',
                      height: '100%',
                      justifyContent: 'flex-end',
                      position: 'relative',
                      cursor: 'pointer',
                    }}
                    onMouseEnter={() => setHoveredBar(t.day)}
                    onMouseLeave={() => setHoveredBar(null)}
                    onClick={() => setSelectedDay((prev) => (prev === t.day ? null : t.day))}
                  >
                    {hoveredBar === t.day && (
                      <div
                        style={{
                          position: 'absolute',
                          top: -14,
                          background: '#1F2929',
                          color: '#FFFFFF',
                          fontSize: 10,
                          fontWeight: 700,
                          padding: '2px 6px',
                          borderRadius: 6,
                          whiteSpace: 'nowrap',
                          zIndex: 5,
                        }}
                      >
                        {t.count} · {formatRupees(t.valuePaise)}
                      </div>
                    )}
                    <div
                      style={{
                        width: '100%',
                        maxWidth: 28,
                        height: `${hPct}%`,
                        borderRadius: '7px 7px 3px 3px',
                        background: isSelected ? '#C89B5E' : '#3B595C',
                        transition: 'all 150ms ease',
                      }}
                    />
                    <span style={{ fontSize: 10, color: '#687373', marginTop: 4, fontWeight: 700 }}>
                      {String(t.day).slice(5)}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Right Card: Actionable Triage Queue & SLA Compliance Gauge */}
        <div className="raised-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <h3 style={{ fontSize: 14, fontWeight: 800 }}>Triage Queue & SLA</h3>
            <span className="pill pill-accepted">{slaPct}% SLA</span>
          </div>

          <div style={{ display: 'grid', gap: 7 }}>
            <button type="button" className="triage-row" onClick={() => setActiveKpiFilter('PENDING')}>
              <span style={{ fontSize: 12.5, fontWeight: 700 }}>Pending Approvals</span>
              <span className="pill pill-pending">{metrics.pendingBookings}</span>
            </button>
            <button type="button" className="triage-row" onClick={openLowStock}>
              <span style={{ fontSize: 12.5, fontWeight: 700 }}>Low Stock SKUs</span>
              <span className="pill pill-low">{metrics.lowStockCount}</span>
            </button>
            <button type="button" className="triage-row" onClick={() => onNavigate('cancellations')}>
              <span style={{ fontSize: 12.5, fontWeight: 700 }}>Cancellation Requests</span>
              <span className="pill pill-pending">{metrics.cancellationRequests || 0}</span>
            </button>
            <button type="button" className="triage-row" onClick={() => onNavigate('complaints')}>
              <span style={{ fontSize: 12.5, fontWeight: 700 }}>Review Complaints</span>
              <span className="pill pill-accepted">Open →</span>
            </button>
          </div>
        </div>
      </div>

      {/* Unified Filter Bar */}
      <div className="filter-card">
        <div className="filter-row">
          <input
            className="input"
            placeholder="Search recent booking #, shop, or godown..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ flex: 1, minWidth: 220 }}
          />
          <select
            className="select"
            value={locationFilter}
            onChange={(e) => onChangeLocationFilter(e.target.value)}
          >
            <option value="">All Locations</option>
            <option value="loc_kolkata">Kolkata Central</option>
            <option value="loc_howrah">Howrah Hub</option>
            <option value="loc_n24p">North 24 Parganas</option>
          </select>
        </div>
        <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
          <QuickPeriodPills value={period} onChange={setPeriod} />
          {(activeKpiFilter || selectedDay) && (
            <button
              type="button"
              className="period-pill active"
              onClick={() => {
                setActiveKpiFilter(null);
                setSelectedDay(null);
              }}
            >
              Clear Active Chart/KPI Filter
            </button>
          )}
        </div>
      </div>

      {/* Zone 4: Interactive Ledgers */}
      {metrics.locationPerformance?.length > 0 && (
        <LedgerCard title="Location Performance Comparison" count={metrics.locationPerformance.length}>
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Location</th>
                  <th>Status</th>
                  <th>Total Bookings</th>
                  <th>Pending</th>
                  <th>Accepted</th>
                  <th>Rejected</th>
                  <th>Active Value</th>
                </tr>
              </thead>
              <tbody>
                {metrics.locationPerformance.map((lp: any) => (
                  <tr
                    key={lp.locationId}
                    className="clickable-row"
                    onClick={() =>
                      onChangeLocationFilter(
                        locationFilter === lp.locationId ? '' : lp.locationId
                      )
                    }
                  >
                    <td style={{ fontWeight: 700 }}>{lp.locationName}</td>
                    <td>
                      <span className={`pill ${lp.isActive ? 'pill-accepted' : 'pill-rejected'}`}>
                        {lp.isActive ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="num-col">{lp.totalBookings}</td>
                    <td className="num-col">{lp.pendingBookings}</td>
                    <td className="num-col">{lp.acceptedBookings}</td>
                    <td className="num-col">{lp.rejectedBookings}</td>
                    <td className="num-col">{formatRupees(lp.bookingValuePaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </LedgerCard>
      )}

      <LedgerCard title="Recent Global Bookings" count={filteredBookings.length}>
        {filteredBookings.length === 0 ? (
          <div className="empty-state">No recent bookings match the selected filters.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Booking #</th>
                  <th>Godown</th>
                  <th>Shop / Buyer</th>
                  <th>Weight</th>
                  <th>Total</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredBookings.map((b: any) => (
                  <tr
                    key={b.id}
                    className="clickable-row"
                    onClick={() => setInspectBooking(b)}
                  >
                    <td style={{ fontWeight: 700 }}>{b.bookingNumber}</td>
                    <td>{b.locationName}</td>
                    <td>{b.shopName || b.customerName}</td>
                    <td className="num-col">{((b.totalShippingWeightGrams || 0) / 1000).toFixed(1)} kg</td>
                    <td className="num-col">{formatRupees(b.grandTotalPaise ?? b.totalPaise ?? 0)}</td>
                    <td>
                      <span className={`pill pill-${b.status.toLowerCase()}`}>{b.status}</span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </LedgerCard>

      {showLowStockDrawer && (
        <div className="drawer-backdrop" onClick={() => setShowLowStockDrawer(false)}>
          <div className="drawer" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 14 }}>
              <h2 style={{ fontSize: 18, fontWeight: 800 }}>Low-Stock Restock Drawer</h2>
              <button className="btn btn-outline" onClick={() => setShowLowStockDrawer(false)}>Close</button>
            </div>
            {lowStockItems.length === 0 ? (
              <div className="empty-state">All SKUs are healthy!</div>
            ) : (
              <div style={{ display: 'grid', gap: 10 }}>
                {lowStockItems.map((item) => (
                  <div key={item.godownProductId} className="triage-row" style={{ cursor: 'default' }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 13 }}>{item.name} ({item.sku})</div>
                      <div style={{ fontSize: 11, color: '#687373' }}>
                        {item.locationName} · Avail: {item.availableSalesQty} {item.salesUnit}s
                      </div>
                    </div>
                    <button className="btn btn-primary" onClick={() => quickRestock(item)}>
                      +25 {item.salesUnit}s
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {showQuickAction && (
        <div className="modal-backdrop" onClick={() => setShowQuickAction(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ fontSize: 17, fontWeight: 800, marginBottom: 10 }}>Super Admin Quick Actions</h3>
            <div style={{ display: 'grid', gap: 8 }}>
              <button className="triage-row" onClick={() => { setShowQuickAction(false); onNavigate('inventory'); }}>
                <strong>Inter-Godown Stock Transfer</strong>
                <span>Open →</span>
              </button>
              <button className="triage-row" onClick={() => { setShowQuickAction(false); onNavigate('catalog'); }}>
                <strong>Update Godown Rate / Conversion Factor</strong>
                <span>Open →</span>
              </button>
              <button className="triage-row" onClick={() => { setShowQuickAction(false); onNavigate('delivery'); }}>
                <strong>Edit Delivery Charge Rules</strong>
                <span>Open →</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {inspectBooking && (
        <div className="drawer-backdrop" onClick={() => setInspectBooking(null)}>
          <div className="drawer" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 14 }}>
              <div>
                <h2 style={{ fontSize: 18, fontWeight: 800 }}>{inspectBooking.bookingNumber}</h2>
                <span className={`pill pill-${inspectBooking.status.toLowerCase()}`}>{inspectBooking.status}</span>
              </div>
              <button className="btn btn-outline" onClick={() => setInspectBooking(null)}>Close</button>
            </div>
            <div className="card" style={{ marginBottom: 12, fontSize: 13 }}>
              <div><strong>Godown:</strong> {inspectBooking.locationName}</div>
              <div><strong>Shop:</strong> {inspectBooking.shopName || inspectBooking.customerName}</div>
              <div><strong>Grand Total:</strong> {formatRupees(inspectBooking.grandTotalPaise)}</div>
            </div>
            <button className="btn btn-primary" onClick={() => { setInspectBooking(null); onNavigate('bookings'); }}>
              Manage in Bookings Module →
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
