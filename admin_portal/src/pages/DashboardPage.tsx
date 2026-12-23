import { useMemo, useState } from 'react';
import {
  Check,
  Download,
  LayoutDashboard,
  MoreHorizontal,
} from 'lucide-react';
import { adminApi, exportRowsToCsv, formatBaseQty, formatRupees } from '../services/api';
import { LedgerCard, ZoneHeader } from '../components/FourZoneUI';
import { DetailModal } from '../components/DetailModal';

interface Props {
  token: string;
  location: any;
  metrics: any;
  recentBookings: any[];
  lowStockItems: any[];
  onDataChanged: () => void;
  onOpenBookings: () => void;
  onOpenInventory: () => void;
}

function getStatusBadgeClass(status: string): string {
  const s = String(status || '').toUpperCase();
  if (s === 'DELIVERED' || s === 'ACCEPTED' || s === 'ACTIVE') return 'pill badge-delivered';
  if (s === 'PACKED' || s === 'OUT_FOR_DELIVERY' || s === 'VEHICLE_ASSIGNED' || s === 'IN_TRANSIT') {
    return 'pill badge-packed';
  }
  if (s === 'PREPARING' || s === 'PENDING' || s === 'CANCELLATION_REQUESTED') {
    return 'pill badge-preparing';
  }
  if (s === 'CANCELLED' || s === 'REJECTED') return 'pill badge-alert';
  return `pill pill-${s.toLowerCase()}`;
}

export function DashboardPage({
  token,
  location,
  metrics,
  recentBookings,
  lowStockItems,
  onDataChanged,
  onOpenBookings,
  onOpenInventory,
}: Props) {
  const [checkedTasks, setCheckedTasks] = useState<Record<string, boolean>>({});
  const [customTasks, setCustomTasks] = useState<{ id: string; title: string; meta: string }[]>([]);
  const [stockTab, setStockTab] = useState<'low' | 'demand'>('low');
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [nextOrderDrawer, setNextOrderDrawer] = useState<any | null>(null);
  const [restockTarget, setRestockTarget] = useState<any | null>(null);
  const [restockQty, setRestockQty] = useState('25');

  const actionableQueue = useMemo(
    () =>
      recentBookings.filter((b) =>
        ['PENDING', 'CANCELLATION_REQUESTED', 'ACCEPTED', 'PREPARING', 'PACKED', 'VEHICLE_ASSIGNED'].includes(
          b.status
        )
      ),
    [recentBookings]
  );

  const filteredBookings = useMemo(() => {
    if (!statusFilter) return recentBookings;
    return recentBookings.filter((b) => b.status === statusFilter);
  }, [recentBookings, statusFilter]);

  const handleAddCustomTask = () => {
    const title = window.prompt('Add custom shift checklist task:');
    if (!title?.trim()) return;
    setCustomTasks((prev) => [
      ...prev,
      { id: `custom_${Date.now()}`, title: title.trim(), meta: 'Custom shift task' },
    ]);
  };

  const handleQuickRestock = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!restockTarget) return;
    const qty = Math.trunc(Number(restockQty));
    if (!qty) return;
    await adminApi.adjustInventory(token, {
      godownProductId: restockTarget.godownProductId,
      deltaQty: qty,
      reason: 'Dashboard quick restock',
    });
    setRestockTarget(null);
    onDataChanged();
  };

  const handleAcceptOrder = async (id: string) => {
    await adminApi.acceptBooking(token, id);
    setNextOrderDrawer(null);
    onDataChanged();
  };

  const handleRejectOrder = async (b: any) => {
    const reason = window.prompt(`Rejection reason for ${b.bookingNumber}:`);
    if (!reason || reason.trim().length < 3) return;
    await adminApi.rejectBooking(token, b.id, reason.trim());
    setNextOrderDrawer(null);
    onDataChanged();
  };

  const topLow = lowStockItems[0];
  const demandList = metrics.productDemand || [];

  return (
    <div>
      <ZoneHeader
        icon={LayoutDashboard}
        title={`${location?.name || 'Godown'} Overview`}
        subtitle={location?.address || 'Real-time godown bookings, dispatch queue, and stock workspace.'}
        actions={
          <button
            type="button"
            className="btn btn-outline"
            onClick={() =>
              exportRowsToCsv(
                `${location?.code || 'hub'}-bookings.csv`,
                ['Booking #', 'Shop', 'Weight (kg)', 'Grand Total (INR)', 'Status'],
                filteredBookings.map((b) => [
                  b.bookingNumber,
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
        }
      />

      {/* 2x2 Actionable Godown Operations Grid */}
      <div className="ops-grid-2x2">
        {/* Top-Left: Actionable Booking & Dispatch Queue */}
        <div className="tactile-card">
          <div className="card-head">
            <div>
              <div className="micro-label">Actionable Queue</div>
              <div className="card-title">
                Pending & Dispatch ({actionableQueue.length})
              </div>
            </div>
            <button type="button" className="btn btn-outline" onClick={onOpenBookings}>
              All Bookings →
            </button>
          </div>

          {actionableQueue.length === 0 ? (
            <div className="empty-state" style={{ padding: '26px 12px' }}>
              No pending approvals or active dispatches right now.
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 8 }}>
              {actionableQueue.slice(0, 4).map((b) => (
                <div
                  key={b.id}
                  className="shift-row"
                  onClick={() => setNextOrderDrawer(b)}
                >
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div style={{ fontWeight: 700, fontSize: 13 }}>
                      {b.bookingNumber} · {b.shopName || b.customerName}
                    </div>
                    <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                      {b.items.length} items · {((b.totalShippingWeightGrams || 0) / 1000).toFixed(1)} kg ·{' '}
                      <strong style={{ color: 'var(--ink)' }}>{formatRupees(b.grandTotalPaise)}</strong>
                    </div>
                  </div>
                  <span className={getStatusBadgeClass(b.status)}>{b.status}</span>
                  {b.status === 'PENDING' && (
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ padding: '5px 10px', fontSize: 11.5 }}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleAcceptOrder(b.id);
                      }}
                    >
                      Accept
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Top-Right: Interactive Hub Shift Checklist */}
        <div className="tactile-card">
          <div className="card-head">
            <div>
              <div className="micro-label">Shift Operations</div>
              <div className="card-title">Today's Hub Checklist</div>
            </div>
            <button
              type="button"
              className="circle-btn"
              style={{ width: 32, height: 32 }}
              onClick={handleAddCustomTask}
              title="Add custom shift task"
            >
              <MoreHorizontal size={16} />
            </button>
          </div>

          <div style={{ display: 'grid', gap: 9 }}>
            <div
              className="shift-row"
              onClick={() => setCheckedTasks((p) => ({ ...p, t1: !p.t1 }))}
            >
              <span className="shift-num">01</span>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600 }}>Approve Pending Bookings</div>
                <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                  {metrics.pendingBookings} awaiting decision
                </div>
              </div>
              <button
                type="button"
                className="btn btn-outline"
                style={{ padding: '4px 9px', fontSize: 11 }}
                onClick={(e) => {
                  e.stopPropagation();
                  onOpenBookings();
                }}
              >
                Queue
              </button>
              <div className={`shift-check ${checkedTasks.t1 ? 'shift-check-done' : ''}`}>
                {checkedTasks.t1 && <Check size={14} />}
              </div>
            </div>

            <div
              className="shift-row"
              onClick={() => setCheckedTasks((p) => ({ ...p, t2: !p.t2 }))}
            >
              <span className="shift-num">02</span>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600 }}>Verify Low-Stock SKUs</div>
                <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                  {topLow
                    ? `${topLow.sku} ${topLow.name} · ${topLow.availableSalesQty} ${topLow.salesUnit}s`
                    : `${metrics.lowStockCount} low-stock alerts`}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-outline"
                style={{ padding: '4px 9px', fontSize: 11 }}
                onClick={(e) => {
                  e.stopPropagation();
                  if (topLow) setRestockTarget(topLow);
                  else onOpenInventory();
                }}
              >
                Restock
              </button>
              <div className={`shift-check ${checkedTasks.t2 ? 'shift-check-done' : ''}`}>
                {checkedTasks.t2 && <Check size={14} />}
              </div>
            </div>

            <div
              className="shift-row"
              onClick={() => setCheckedTasks((p) => ({ ...p, t3: !p.t3 }))}
            >
              <span className="shift-num">03</span>
              <div style={{ flex: 1 }}>
                <div style={{ fontWeight: 600 }}>Reconcile Active Dispatches</div>
                <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                  {formatRupees(metrics.activeBookingValuePaise)} active volume
                </div>
              </div>
              <div className={`shift-check ${checkedTasks.t3 ? 'shift-check-done' : ''}`}>
                {checkedTasks.t3 && <Check size={14} />}
              </div>
            </div>

            {customTasks.map((ct, i) => (
              <div
                key={ct.id}
                className="shift-row"
                onClick={() => setCheckedTasks((p) => ({ ...p, [ct.id]: !p[ct.id] }))}
              >
                <span className="shift-num">{String(i + 4).padStart(2, '0')}</span>
                <div style={{ flex: 1 }}>
                  <div style={{ fontWeight: 600 }}>{ct.title}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>{ct.meta}</div>
                </div>
                <div className={`shift-check ${checkedTasks[ct.id] ? 'shift-check-done' : ''}`}>
                  {checkedTasks[ct.id] && <Check size={14} />}
                </div>
              </div>
            ))}
          </div>
        </div>

        {/* Bottom-Left: Low-Stock Restock & Top Demand Action List */}
        <div className="tactile-card">
          <div className="card-head">
            <div>
              <div className="micro-label">Stock & Demand</div>
              <div className="card-title">
                {stockTab === 'low'
                  ? `Low Stock Alerts (${lowStockItems.length})`
                  : `Top Moving SKUs (${demandList.length})`}
              </div>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                className={`btn ${stockTab === 'low' ? 'btn-primary' : 'btn-outline'}`}
                style={{ padding: '5px 10px', fontSize: 11.5 }}
                onClick={() => setStockTab('low')}
              >
                Low Stock
              </button>
              <button
                type="button"
                className={`btn ${stockTab === 'demand' ? 'btn-primary' : 'btn-outline'}`}
                style={{ padding: '5px 10px', fontSize: 11.5 }}
                onClick={() => setStockTab('demand')}
              >
                Top Demand
              </button>
            </div>
          </div>

          {stockTab === 'low' ? (
            lowStockItems.length === 0 ? (
              <div className="empty-state" style={{ padding: '24px 10px' }}>
                All SKUs are above low-stock thresholds.
              </div>
            ) : (
              <div style={{ display: 'grid', gap: 8 }}>
                {lowStockItems.slice(0, 4).map((item) => (
                  <div key={item.godownProductId} className="shift-row" style={{ cursor: 'default' }}>
                    <div style={{ flex: 1 }}>
                      <div style={{ fontWeight: 700, fontSize: 13 }}>
                        {item.name} <span style={{ color: 'var(--muted)' }}>({item.sku})</span>
                      </div>
                      <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                        Avail: <strong style={{ color: 'var(--terracotta)' }}>{item.availableSalesQty} {item.salesUnit}s</strong> ·
                        Reserved: {item.reservedSalesQty}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn btn-primary"
                      style={{ padding: '5px 10px', fontSize: 11.5 }}
                      onClick={() => {
                        setRestockTarget(item);
                        setRestockQty('25');
                      }}
                    >
                      Restock
                    </button>
                  </div>
                ))}
              </div>
            )
          ) : demandList.length === 0 ? (
            <div className="empty-state" style={{ padding: '24px 10px' }}>
              No confirmed product demand recorded yet.
            </div>
          ) : (
            <div style={{ display: 'grid', gap: 8 }}>
              {demandList.slice(0, 4).map((d: any) => (
                <div key={d.productId} className="shift-row" style={{ cursor: 'default' }}>
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 700, fontSize: 13 }}>{d.productName}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--muted)' }}>
                      {d.totalQty} {d.salesUnit}s ({formatBaseQty(d.totalBaseQtyMillis, d.baseUnit)}) · {d.orderCount} orders
                    </div>
                  </div>
                  <span className="num-col">{formatRupees(d.totalValuePaise)}</span>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Bottom-Right: Clickable Hub KPIs */}
        <div className="tactile-card">
          <div className="card-head">
            <div>
              <div className="micro-label">Hub Snapshot</div>
              <div className="card-title">Live Operations & Metrics</div>
            </div>
            <button type="button" className="btn btn-outline" onClick={onOpenInventory}>
              Open Inventory →
            </button>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <button
              type="button"
              onClick={() => setStatusFilter('')}
              style={{ textAlign: 'left', background: 'var(--bg-base)', padding: 14, borderRadius: 16, border: '1px solid var(--border)', cursor: 'pointer' }}
            >
              <div className="micro-label">Total Bookings</div>
              <div className="kpi-val" style={{ fontSize: 22 }}>{metrics.totalBookings}</div>
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter((s) => (s === 'PENDING' ? '' : 'PENDING'))}
              style={{ textAlign: 'left', background: 'var(--bg-base)', padding: 14, borderRadius: 16, border: statusFilter === 'PENDING' ? '2px solid var(--accent-primary)' : '1px solid var(--border)', cursor: 'pointer' }}
            >
              <div className="micro-label">Pending Approval</div>
              <div className="kpi-val" style={{ fontSize: 22, color: 'var(--amber)' }}>{metrics.pendingBookings}</div>
            </button>
            <button
              type="button"
              onClick={() => setStatusFilter((s) => (s === 'OUT_FOR_DELIVERY' ? '' : 'OUT_FOR_DELIVERY'))}
              style={{ textAlign: 'left', background: 'var(--bg-base)', padding: 14, borderRadius: 16, border: statusFilter === 'OUT_FOR_DELIVERY' ? '2px solid var(--accent-primary)' : '1px solid var(--border)', cursor: 'pointer' }}
            >
              <div className="micro-label">In Transit / Delivered</div>
              <div className="kpi-val" style={{ fontSize: 22, color: 'var(--sage)' }}>
                {metrics.activeDeliveries} / {metrics.deliveredBookings}
              </div>
            </button>
            <button
              type="button"
              onClick={onOpenInventory}
              style={{ textAlign: 'left', background: 'var(--bg-base)', padding: 14, borderRadius: 16, border: '1px solid var(--border)', cursor: 'pointer' }}
            >
              <div className="micro-label">Inventory Value</div>
              <div className="kpi-val" style={{ fontSize: 20 }}>{formatRupees(metrics.inventoryValuePaise)}</div>
            </button>
          </div>
        </div>
      </div>

      {/* Recent Godown Bookings Ledger */}
      <LedgerCard title="Recent Godown Bookings" count={filteredBookings.length}>
        {filteredBookings.length === 0 ? (
          <div className="empty-state">No bookings match your selection.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Booking #</th>
                  <th>Shop / Buyer</th>
                  <th>Weight</th>
                  <th>Grand Total</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {filteredBookings.map((b) => (
                  <tr key={b.id} className="clickable-row" onClick={() => setNextOrderDrawer(b)}>
                    <td style={{ fontWeight: 700 }}>{b.bookingNumber}</td>
                    <td>{b.shopName || b.customerName}</td>
                    <td className="num-col">{((b.totalShippingWeightGrams || 0) / 1000).toFixed(1)} kg</td>
                    <td className="num-col">{formatRupees(b.grandTotalPaise)}</td>
                    <td><span className={getStatusBadgeClass(b.status)}>{b.status}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </LedgerCard>

      {nextOrderDrawer && (
        <DetailModal
          open={Boolean(nextOrderDrawer)}
          onClose={() => setNextOrderDrawer(null)}
          title={nextOrderDrawer.bookingNumber}
          subtitle={nextOrderDrawer.shopName || nextOrderDrawer.customerName}
          badgeText={nextOrderDrawer.status}
          badgeClassName={getStatusBadgeClass(nextOrderDrawer.status)}
          icon={<LayoutDashboard size={20} />}
          kpis={[
            { label: 'ITEMS', value: String(nextOrderDrawer.items?.length ?? 0) },
            { label: 'WEIGHT', value: `${((nextOrderDrawer.totalShippingWeightGrams || 0) / 1000).toFixed(1)} kg` },
            { label: 'GRAND TOTAL', value: formatRupees(nextOrderDrawer.grandTotalPaise) },
            { label: 'STATUS', value: nextOrderDrawer.status },
          ]}
          footerActions={
            <>
              {nextOrderDrawer.status === 'PENDING' && (
                <>
                  <button className="btn btn-danger" onClick={() => handleRejectOrder(nextOrderDrawer)}>
                    Reject Booking
                  </button>
                  <button className="btn btn-primary" onClick={() => handleAcceptOrder(nextOrderDrawer.id)}>
                    Accept Booking
                  </button>
                </>
              )}
              <button
                className="btn btn-outline"
                onClick={() => {
                  setNextOrderDrawer(null);
                  onOpenBookings();
                }}
              >
                Full Dispatch Controls →
              </button>
            </>
          }
        >
          <div className="card" style={{ padding: '16px 18px' }}>
            <div className="profile-info-grid">
              <div>
                <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--pos-muted)' }}>SHOP / BUYER</div>
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>{nextOrderDrawer.shopName || nextOrderDrawer.customerName}</div>
              </div>
              <div>
                <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--pos-muted)' }}>WEIGHT</div>
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>{((nextOrderDrawer.totalShippingWeightGrams || 0) / 1000).toFixed(1)} kg</div>
              </div>
              <div>
                <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--pos-muted)' }}>GRAND TOTAL</div>
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>{formatRupees(nextOrderDrawer.grandTotalPaise)}</div>
              </div>
            </div>
          </div>
        </DetailModal>
      )}

      {restockTarget && (
        <div className="modal-backdrop" onClick={() => setRestockTarget(null)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ fontSize: 16, fontWeight: 700, marginBottom: 6 }}>Quick Restock SKU</h3>
            <p style={{ fontSize: 12.5, color: 'var(--muted)', marginBottom: 12 }}>
              {restockTarget.name} ({restockTarget.sku}) · Current: {restockTarget.availableSalesQty} {restockTarget.salesUnit}s
            </p>
            <form onSubmit={handleQuickRestock} style={{ display: 'grid', gap: 10 }}>
              <input className="input" type="number" min="1" value={restockQty} onChange={(e) => setRestockQty(e.target.value)} required />
              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
                <button type="button" className="btn btn-outline" onClick={() => setRestockTarget(null)}>Cancel</button>
                <button type="submit" className="btn btn-primary">Add Stock</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
