import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Banknote,
  Boxes,
  Clock,
  Globe,
  Plus,
  ShoppingBag,
  Truck,
  Upload,
  Users,
} from 'lucide-react';
import { crmApi, exportRowsToCsv } from '../services/api';
import {
  DatePeriod,
  KpiCard,
  LedgerCard,
  QuickPeriodPills,
  SkeletonRows,
  ZoneHeader,
  filterByPeriod,
} from '../components/FourZoneUI';
import { ModalCard } from '../components/ModalCard';
import {
  BOOKING_STATUS_META,
  fmtDayMonthShort,
  fmtInrPaise,
  formatWeightKg,
} from '../utils/formatters';

const HUB_COLORS: Record<string, string> = {
  loc_kolkata: '#1A2E40',
  loc_howrah: '#C89241',
  loc_n24p: '#5D7260',
};

function fillTrendGaps(rows: any[]): any[] {
  if (!rows || rows.length === 0) return [];
  const map = new Map<string, any>();
  rows.forEach((r) => map.set(r.day, r));
  const sortedDays = [...map.keys()].sort();
  const start = new Date(`${sortedDays[0]}T00:00:00Z`);
  const end = new Date(`${sortedDays[sortedDays.length - 1]}T00:00:00Z`);
  const filled: any[] = [];
  for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) {
    const key = d.toISOString().slice(0, 10);
    filled.push(map.get(key) || { day: key, count: 0, valuePaise: 0 });
  }
  return filled.slice(-14);
}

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

  const [showQuickAction, setShowQuickAction] = useState(false);
  const [inspectBooking, setInspectBooking] = useState<any | null>(null);

  useEffect(() => {
    setLoading(true);
    crmApi
      .getDashboard(token, locationFilter || undefined)
      .then(setData)
      .finally(() => setLoading(false));
  }, [token, locationFilter, refreshSignal]);

  const metrics = data?.metrics;

  const hubShare = useMemo(() => {
    const perfs = metrics?.locationPerformance || [];
    const total = perfs.reduce((s: number, l: any) => s + (l.bookingValuePaise || 0), 0) || 1;
    return perfs.map((l: any) => ({
      ...l,
      val: l.bookingValuePaise || 0,
      pct: Math.round(((l.bookingValuePaise || 0) / total) * 100),
      color: HUB_COLORS[l.locationId] || '#4B6B88',
    }));
  }, [metrics]);

  const trends = useMemo(() => fillTrendGaps(metrics?.bookingTrends || []), [metrics]);
  const maxBar = useMemo(() => {
    if (trends.length === 0) return 1;
    return Math.max(
      1,
      ...trends.map((t: any) => (barMetric === 'value' ? t.valuePaise || 0 : t.count || 0))
    );
  }, [trends, barMetric]);

  const filteredBookings = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (data?.recentBookings || []).filter((b: any) => {
      if (!filterByPeriod(b.createdAt, period)) return false;
      if (activeKpiFilter === 'PENDING' && b.status !== 'PENDING') return false;
      if (selectedDay && String(b.createdAt || '').slice(0, 10) !== selectedDay) return false;
      if (
        q &&
        !String(b.bookingNumber || '').toLowerCase().includes(q) &&
        !String(b.shopName || b.customerName || '').toLowerCase().includes(q) &&
        !String(b.locationName || '').toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [data, search, period, activeKpiFilter, selectedDay]);

  if (loading && !metrics) {
    return (
      <div className="card" style={{ padding: 20 }}>
        <SkeletonRows rows={5} />
      </div>
    );
  }

  if (!metrics) return null;

  const focusedHub = hubShare.find((h: any) => h.locationId === hoveredHub) || null;
  const totalNonRejected = Math.max(
    1,
    (metrics.totalBookings || 0) - (metrics.rejectedBookings || 0) - (metrics.cancelledBookings || 0)
  );
  const slaPct = Math.min(
    100,
    Math.round(
      (((metrics.deliveredBookings || 0) + (metrics.acceptedBookings || 0)) / totalNonRejected) * 100
    )
  );

  const hasTableFilter = Boolean(activeKpiFilter || selectedDay || period !== 'ALL' || search.trim());

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <ZoneHeader
        icon={Globe}
        title="Global Ecosystem Overview"
        subtitle={
          locationFilter
            ? `Scoped to ${hubShare.find((h: any) => h.locationId === locationFilter)?.locationName || 'Selected Hub'} · Period: ${period}`
            : `All 3 Godowns · ${metrics.totalBookings} total bookings · Active Value: ${fmtInrPaise(metrics.activeBookingValuePaise)}`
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
                    BOOKING_STATUS_META[b.status]?.label || b.status,
                  ])
                )
              }
            >
              <Upload size={15} />
              Export CSV
            </button>
            <button type="button" className="btn btn-primary" onClick={() => setShowQuickAction(true)}>
              <Plus size={15} />
              Quick Action
            </button>
          </>
        }
      />

      {/* Primary KPI Strip */}
      <div className="kpi-grid-5">
        <KpiCard
          label="Total Customers"
          value={metrics.totalCustomers}
          icon={Users}
          sublabel="Registered B2B shops"
          actionLabel="Open directory →"
          onClick={() => onNavigate('customers')}
        />
        <KpiCard
          label="Total Bookings"
          value={metrics.totalBookings}
          icon={ShoppingBag}
          sublabel={`${metrics.acceptedBookings} active · ${metrics.deliveredBookings} delivered · ${(metrics.rejectedBookings || 0) + (metrics.cancelledBookings || 0)} closed`}
          actionLabel={hasTableFilter ? 'Reset filters' : 'View all →'}
          onClick={() => {
            if (hasTableFilter) {
              setActiveKpiFilter(null);
              setSelectedDay(null);
              setPeriod('ALL');
              setSearch('');
            } else {
              onNavigate('bookings');
            }
          }}
        />
        <KpiCard
          label="Pending Review"
          value={metrics.pendingBookings}
          icon={Clock}
          valueColor="var(--pos-ochre)"
          sublabel="Awaiting hub acceptance"
          actionLabel={activeKpiFilter === 'PENDING' ? 'Clear filter' : 'Filter table'}
          active={activeKpiFilter === 'PENDING'}
          onClick={() => setActiveKpiFilter((prev) => (prev === 'PENDING' ? null : 'PENDING'))}
        />
        <KpiCard
          label="Inventory Value"
          value={fmtInrPaise(metrics.inventoryValuePaise)}
          icon={Boxes}
          sublabel={`${metrics.totalSkus} enabled godown SKUs`}
          actionLabel="Manage stock →"
          onClick={() => onNavigate('inventory')}
        />
        <KpiCard
          label="Low Stock Alerts"
          value={metrics.lowStockCount}
          icon={AlertTriangle}
          valueColor={metrics.lowStockCount > 0 ? 'var(--pos-due)' : 'var(--pos-sage)'}
          sublabel="Requires replenishment"
          actionLabel="View alerts →"
          onClick={() => onNavigate('stock_conflicts')}
        />
      </div>

      {/* Network Distribution & Credit KPIs */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))', gap: 12 }}>
        <button
          type="button"
          className="kpi-card"
          style={{ textAlign: 'left', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
          onClick={() => onNavigate('truck_loads')}
        >
          <div>
            <div className="kpi-label">In Transit Trucks</div>
            <div className="kpi-value">{metrics.inTransitTrucks ?? 0}</div>
            <div className="kpi-sub">Active split-delivery dispatches</div>
          </div>
          <Truck size={20} color="var(--pos-steel)" />
        </button>
        <button
          type="button"
          className="kpi-card"
          style={{ textAlign: 'left', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
          onClick={() => onNavigate('claims')}
        >
          <div>
            <div className="kpi-label">Open Discrepancies / Claims</div>
            <div className="kpi-value" style={{ color: (metrics.openDiscrepancies ?? 0) > 0 ? 'var(--pos-due)' : 'var(--pos-sage)' }}>
              {metrics.openDiscrepancies ?? 0}
            </div>
            <div className="kpi-sub">Shortage, damage & recount tasks</div>
          </div>
          <AlertTriangle size={20} color={(metrics.openDiscrepancies ?? 0) > 0 ? 'var(--pos-due)' : 'var(--pos-sage)'} />
        </button>
        <button
          type="button"
          className="kpi-card"
          style={{ textAlign: 'left', cursor: 'pointer', display: 'flex', alignItems: 'center', justifyContent: 'space-between' }}
          onClick={() => onNavigate('customers')}
        >
          <div>
            <div className="kpi-label">Total Pending Dues (₹)</div>
            <div className="kpi-value" style={{ color: (metrics.totalPendingDuesPaise ?? 0) > 0 ? 'var(--pos-due)' : 'var(--pos-sage)' }}>
              {fmtInrPaise(metrics.totalPendingDuesPaise ?? 0)}
            </div>
            <div className="kpi-sub">Across all registered B2B accounts</div>
          </div>
          <Banknote size={20} color="var(--pos-ochre)" />
        </button>
      </div>

      {/* Charts & Triage */}
      <div className="charts-grid-3">
        {/* Hub Share Donut */}
        <div className="raised-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <h3 style={{ fontSize: 14, fontWeight: 800 }}>Hub Share Breakdown</h3>
            {locationFilter && (
              <button type="button" className="period-pill active" onClick={() => onChangeLocationFilter('')}>
                Clear Hub
              </button>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 14 }}>
            <svg width="116" height="116" viewBox="0 0 120 120">
              <circle cx="60" cy="60" r="44" fill="none" stroke="var(--pos-border)" strokeWidth="16" />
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
                      onClick={() => onChangeLocationFilter(locationFilter === h.locationId ? '' : h.locationId)}
                    />
                  );
                  offset += dash;
                  return el;
                });
              })()}
              <text x="60" y="56" textAnchor="middle" fontSize="13" fontWeight="800" fill="var(--pos-charcoal)">
                {focusedHub ? `${focusedHub.pct}%` : `${hubShare.length} Hubs`}
              </text>
              <text x="60" y="72" textAnchor="middle" fontSize="9.5" fontWeight="700" fill="var(--pos-muted)">
                {focusedHub ? focusedHub.locationName.split(' ')[0] : 'Click slice'}
              </text>
            </svg>

            <div style={{ flex: 1, display: 'grid', gap: 6 }}>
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
                  onClick={() => onChangeLocationFilter(locationFilter === h.locationId ? '' : h.locationId)}
                >
                  <span style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, fontWeight: 700 }}>
                    <span style={{ width: 9, height: 9, borderRadius: 99, background: h.color }} />
                    {h.locationName}
                  </span>
                  <span className="num-col tabular" style={{ fontSize: 11.5 }}>{fmtInrPaise(h.val)}</span>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Booking Volume Trend (Continuous DD/MM axis with zero-gap fill & Y-axis scale) */}
        <div className="raised-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <div>
              <h3 style={{ fontSize: 14, fontWeight: 800 }}>Booking Volume Trend</h3>
              <div style={{ fontSize: 11, color: 'var(--pos-muted)' }}>
                {barMetric === 'value' ? 'Daily order value (₹)' : 'Daily order count'}
              </div>
            </div>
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
            <div className="empty-state" style={{ padding: '24px 10px' }}>No trend data recorded yet.</div>
          ) : (
            <div style={{ display: 'flex', gap: 8, alignItems: 'stretch', height: 132, paddingTop: 14 }}>
              {/* Y-Axis Scale */}
              <div
                className="tabular"
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: 'space-between',
                  fontSize: 10,
                  color: 'var(--pos-muted)',
                  paddingBottom: 18,
                  textAlign: 'right',
                  minWidth: 42,
                }}
              >
                <span>{barMetric === 'value' ? `₹${Math.round(maxBar / 100000)}k` : maxBar}</span>
                <span>{barMetric === 'value' ? `₹${Math.round(maxBar / 200000)}k` : Math.round(maxBar / 2)}</span>
                <span>{barMetric === 'value' ? '₹0' : '0'}</span>
              </div>

              <div style={{ flex: 1, display: 'flex', alignItems: 'flex-end', gap: 6 }}>
                {trends.map((t: any) => {
                  const raw = barMetric === 'value' ? t.valuePaise || 0 : t.count || 0;
                  const hPct = raw === 0 ? 4 : Math.max(12, Math.round((raw / maxBar) * 100));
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
                          className="tabular"
                          style={{
                            position: 'absolute',
                            top: -16,
                            background: 'var(--pos-navy)',
                            color: '#FFFFFF',
                            fontSize: 10,
                            fontWeight: 700,
                            padding: '2px 6px',
                            borderRadius: 6,
                            whiteSpace: 'nowrap',
                            zIndex: 5,
                          }}
                        >
                          {fmtDayMonthShort(t.day)}: {t.count} · {fmtInrPaise(t.valuePaise)}
                        </div>
                      )}
                      <div
                        style={{
                          width: '100%',
                          maxWidth: 24,
                          height: `${hPct}%`,
                          borderRadius: '6px 6px 2px 2px',
                          background:
                            raw === 0
                              ? 'var(--pos-border)'
                              : isSelected
                              ? 'var(--pos-ochre)'
                              : 'var(--pos-steel)',
                          transition: 'all 150ms ease',
                        }}
                      />
                      <span className="tabular" style={{ fontSize: 9.5, color: 'var(--pos-muted)', marginTop: 4, fontWeight: 700 }}>
                        {fmtDayMonthShort(t.day)}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Triage Queue & SLA */}
        <div className="raised-card">
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
            <h3 style={{ fontSize: 14, fontWeight: 800 }}>Triage Queue & SLA</h3>
            <span
              className="pill badge-active tabular"
              title="SLA = (Delivered + Active Accepted Bookings) / Total Non-Rejected & Non-Cancelled Bookings"
            >
              {slaPct}% SLA
            </span>
          </div>

          <div style={{ display: 'grid', gap: 7 }}>
            <button type="button" className="triage-row" onClick={() => setActiveKpiFilter('PENDING')}>
              <span style={{ fontSize: 12.5, fontWeight: 700 }}>Pending Approvals</span>
              <span className="pill badge-preparing tabular">{metrics.pendingBookings}</span>
            </button>
            <button type="button" className="triage-row" onClick={() => onNavigate('stock_conflicts')}>
              <span style={{ fontSize: 12.5, fontWeight: 700 }}>Low Stock SKUs</span>
              <span className="pill badge-due tabular">{metrics.lowStockCount}</span>
            </button>
            <button type="button" className="triage-row" onClick={() => onNavigate('cancellations')}>
              <span style={{ fontSize: 12.5, fontWeight: 700 }}>Cancellation Requests</span>
              <span className="pill badge-preparing tabular">{metrics.cancellationRequests || 0}</span>
            </button>
            <button type="button" className="triage-row" onClick={() => onNavigate('complaints')}>
              <span style={{ fontSize: 12.5, fontWeight: 700 }}>Review Complaints</span>
              <span className="pill badge-packed">Open →</span>
            </button>
          </div>
        </div>
      </div>

      {/* Filter Bar */}
      <div className="filter-card">
        <div className="filter-row">
          <input
            className="input"
            placeholder="Search recent booking #, shop, or godown..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ flex: 1, minWidth: 220 }}
          />
          <QuickPeriodPills value={period} onChange={setPeriod} />
          {hasTableFilter && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                setActiveKpiFilter(null);
                setSelectedDay(null);
                setPeriod('ALL');
                setSearch('');
              }}
            >
              Clear Filters
            </button>
          )}
        </div>
      </div>

      {/* Location Performance Comparison (Transparent Sum) */}
      {metrics.locationPerformance?.length > 0 && (
        <LedgerCard title="Location Performance Comparison" count={metrics.locationPerformance.length}>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Godown</th>
                  <th>Status</th>
                  <th className="num-col">Total</th>
                  <th className="num-col">Pending</th>
                  <th className="num-col">Active</th>
                  <th className="num-col">Delivered</th>
                  <th className="num-col">Rejected</th>
                  <th className="num-col">Cancelled</th>
                  <th className="num-col">Active Value</th>
                </tr>
              </thead>
              <tbody>
                {metrics.locationPerformance.map((lp: any) => (
                  <tr
                    key={lp.locationId}
                    className="clickable-row"
                    onClick={() => onChangeLocationFilter(locationFilter === lp.locationId ? '' : lp.locationId)}
                  >
                    <td style={{ fontWeight: 700 }}>{lp.locationName}</td>
                    <td>
                      <span className={`pill ${lp.isActive ? 'badge-active' : 'badge-due'}`}>
                        {lp.isActive ? 'Active' : 'Inactive'}
                      </span>
                    </td>
                    <td className="num-col">{lp.totalBookings}</td>
                    <td className="num-col">{lp.pendingBookings}</td>
                    <td className="num-col">{lp.acceptedBookings}</td>
                    <td className="num-col">{lp.deliveredBookings ?? 0}</td>
                    <td className="num-col">{lp.rejectedBookings}</td>
                    <td className="num-col">{lp.cancelledBookings ?? 0}</td>
                    <td className="num-col">{fmtInrPaise(lp.bookingValuePaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </LedgerCard>
      )}

      {/* Recent Global Bookings */}
      <LedgerCard title="Recent Global Bookings" count={filteredBookings.length}>
        {filteredBookings.length === 0 ? (
          <div className="empty-state">No recent bookings match the selected filters.</div>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Booking #</th>
                  <th>Godown</th>
                  <th>Shop / Buyer</th>
                  <th className="num-col">Weight</th>
                  <th className="num-col">Total</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredBookings.map((b: any) => {
                  const meta = BOOKING_STATUS_META[b.status] || { label: b.status, badgeClass: 'badge-muted' };
                  return (
                    <tr key={b.id} className="clickable-row" onClick={() => setInspectBooking(b)}>
                      <td className="mono-id" style={{ fontWeight: 700 }}>{b.bookingNumber}</td>
                      <td>{b.locationName}</td>
                      <td>{b.shopName || b.customerName}</td>
                      <td className="num-col">{formatWeightKg(b.totalShippingWeightGrams || 0, true)}</td>
                      <td className="num-col">{fmtInrPaise(b.grandTotalPaise ?? b.totalPaise ?? 0)}</td>
                      <td>
                        <span className={`pill ${meta.badgeClass}`}>{meta.label}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </LedgerCard>

      <ModalCard
        open={showQuickAction}
        onClose={() => setShowQuickAction(false)}
        size="sm"
        title="Super Admin Quick Actions"
        subtitle="Jump directly to network operations"
      >
        <div style={{ display: 'grid', gap: 8 }}>
          <button
            type="button"
            className="triage-row"
            onClick={() => {
              setShowQuickAction(false);
              onNavigate('inventory');
            }}
          >
            <strong>Inter-Godown Stock Transfer</strong>
            <span>Open →</span>
          </button>
          <button
            type="button"
            className="triage-row"
            onClick={() => {
              setShowQuickAction(false);
              onNavigate('catalog');
            }}
          >
            <strong>Update Godown Rate / Unit Rules</strong>
            <span>Open →</span>
          </button>
          <button
            type="button"
            className="triage-row"
            onClick={() => {
              setShowQuickAction(false);
              onNavigate('delivery');
            }}
          >
            <strong>Edit Delivery Charge Rules</strong>
            <span>Open →</span>
          </button>
        </div>
      </ModalCard>

      <ModalCard
        open={Boolean(inspectBooking)}
        onClose={() => setInspectBooking(null)}
        size="md"
        title={inspectBooking?.bookingNumber || 'Booking Detail'}
        statusPill={
          inspectBooking ? (
            <span className={`pill ${(BOOKING_STATUS_META[inspectBooking.status] || { badgeClass: 'badge-muted' }).badgeClass}`}>
              {(BOOKING_STATUS_META[inspectBooking.status] || { label: inspectBooking.status }).label}
            </span>
          ) : undefined
        }
        footerRight={
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-outline" onClick={() => setInspectBooking(null)}>
              Close
            </button>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => {
                setInspectBooking(null);
                onNavigate('bookings');
              }}
            >
              Manage in All Bookings →
            </button>
          </div>
        }
      >
        {inspectBooking && (
          <div className="modal-section-card" style={{ display: 'grid', gap: 8, fontSize: 13 }}>
            <div><strong>Godown:</strong> {inspectBooking.locationName}</div>
            <div><strong>Shop / Buyer:</strong> {inspectBooking.shopName || inspectBooking.customerName}</div>
            <div><strong>Weight:</strong> {formatWeightKg(inspectBooking.totalShippingWeightGrams || 0, true)}</div>
            <div><strong>Grand Total:</strong> <span className="tabular">{fmtInrPaise(inspectBooking.grandTotalPaise)}</span></div>
          </div>
        )}
      </ModalCard>
    </div>
  );
}
