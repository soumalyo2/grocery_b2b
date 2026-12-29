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
import { BookingVolumeTrendCard, HubShareCard } from '../components/DashboardCharts';
import {
  BOOKING_STATUS_META,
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

  const closedCount = (metrics.rejectedBookings || 0) + (metrics.cancelledBookings || 0);
  const closedValuePaise = Math.max(
    0,
    (metrics.totalBookingValuePaise ?? metrics.activeBookingValuePaise ?? 0) - (metrics.activeBookingValuePaise ?? 0)
  );

  return (
    <div style={{ display: 'grid', gap: 16 }}>
      <ZoneHeader
        icon={Globe}
        title="Global Ecosystem Overview"
        subtitle={
          locationFilter
            ? `Scoped to ${hubShare.find((h: any) => h.locationId === locationFilter)?.locationName || 'Selected Hub'} · Period: ${period}`
            : `All 3 Godowns · ${metrics.totalBookings} total bookings · Active Value: ${fmtInrPaise(metrics.activeBookingValuePaise)} (excl. ${closedCount} closed: ${fmtInrPaise(closedValuePaise)})`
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

      {/* Row 1 — Business & Financial Health (4-Column Symmetric Grid) */}
      <div className="kpi-grid-4">
        <KpiCard
          label="Total Customers"
          value={metrics.totalCustomers}
          icon={Users}
          sublabel="Active B2B shops"
          actionLabel="Open directory"
          onClick={() => onNavigate('customers')}
        />
        <KpiCard
          label="Total Bookings"
          value={metrics.totalBookings}
          icon={ShoppingBag}
          sublabel={`${metrics.pendingBookings} pending · ${metrics.acceptedBookings} active · ${metrics.deliveredBookings} delivered · ${closedCount} closed`}
          actionLabel={hasTableFilter ? 'Reset filters' : 'View all'}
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
          label="Inventory Value"
          value={fmtInrPaise(metrics.inventoryValuePaise)}
          icon={Boxes}
          sublabel={`${metrics.totalSkus} active SKUs across ${hubShare.length || 3} hubs`}
          actionLabel="Manage stock"
          onClick={() => onNavigate('network_stock')}
        />
        <KpiCard
          label="Total Pending Dues"
          value={fmtInrPaise(metrics.totalPendingDuesPaise ?? 0)}
          icon={Banknote}
          valueColor={(metrics.totalPendingDuesPaise ?? 0) > 0 ? 'var(--pos-due)' : 'var(--pos-sage)'}
          sublabel="Across all active B2B accounts"
          actionLabel="View due accounts"
          onClick={() => onNavigate('customers')}
        />
      </div>

      {/* Row 2 — Live Operations & Action Queue (4-Column Symmetric Grid) */}
      <div className="kpi-grid-4">
        <KpiCard
          label="Pending Review"
          value={metrics.pendingBookings}
          icon={Clock}
          valueColor={metrics.pendingBookings > 0 ? 'var(--pos-ochre)' : 'var(--pos-sage)'}
          sublabel="Awaiting hub acceptance"
          actionLabel={activeKpiFilter === 'PENDING' ? 'Clear filter' : 'Review queue'}
          active={activeKpiFilter === 'PENDING'}
          onClick={() => setActiveKpiFilter((prev) => (prev === 'PENDING' ? null : 'PENDING'))}
        />
        <KpiCard
          label="Low Stock Alerts"
          value={metrics.lowStockCount}
          icon={AlertTriangle}
          valueColor={metrics.lowStockCount > 0 ? 'var(--pos-due)' : 'var(--pos-sage)'}
          sublabel="Requires replenishment"
          actionLabel="View alerts"
          onClick={() => onNavigate('stock_conflicts')}
        />
        <KpiCard
          label="In Transit Trucks"
          value={metrics.inTransitTrucks ?? 0}
          icon={Truck}
          valueColor={(metrics.inTransitTrucks ?? 0) > 0 ? 'var(--pos-steel)' : 'var(--pos-charcoal)'}
          sublabel="Active split-delivery dispatches"
          actionLabel="Track trucks"
          onClick={() => onNavigate('truck_loads')}
        />
        <KpiCard
          label="Open Discrepancies"
          value={metrics.openDiscrepancies ?? 0}
          icon={AlertTriangle}
          valueColor={(metrics.openDiscrepancies ?? 0) > 0 ? 'var(--pos-due)' : 'var(--pos-sage)'}
          sublabel="Shortage, damage & recount tasks"
          actionLabel="Review claims"
          onClick={() => onNavigate('claims')}
        />
      </div>

      {/* Asymmetric 2-Column Charts matching admin_portal */}
      <div className="charts-grid-asymmetric">
        <BookingVolumeTrendCard
          trends={trends}
          barMetric={barMetric}
          onChangeMetric={setBarMetric}
          selectedDay={selectedDay}
          onSelectDay={(day) => setSelectedDay((prev) => (prev === day ? null : day))}
        />
        <HubShareCard
          hubs={hubShare}
          locationFilter={locationFilter}
          onSelectLocationFilter={onChangeLocationFilter}
        />
      </div>

      {/* Triage Queue & SLA */}
      <div className="raised-card">
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 10 }}>
          <h3 style={{ fontSize: 14, fontWeight: 800, margin: 0 }}>Triage Queue &amp; SLA</h3>
          <span
            className="pill badge-active tabular"
            title="SLA = (Delivered + Active Accepted Bookings) / Total Non-Rejected & Non-Cancelled Bookings"
          >
            {slaPct}% SLA
          </span>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10 }}>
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
