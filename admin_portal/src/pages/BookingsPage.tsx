import { useCallback, useEffect, useMemo, useState } from 'react';
import { ClipboardList, FileText, Printer } from 'lucide-react';
import { adminApi, formatBaseQty, formatRupees } from '../services/api';
import { printOperationalBill, printPickTicketKot } from '../../../shared/utils/challanPdf';
import { DetailModal } from '../components/DetailModal';

function getBookingBadgeClass(status: string): string {
  const s = String(status || '').toUpperCase();
  if (s === 'DELIVERED' || s === 'ACCEPTED') return 'pill badge-delivered';
  if (s === 'PACKED') return 'pill badge-packed';
  if (s === 'OUT_FOR_DELIVERY' || s === 'VEHICLE_ASSIGNED') return 'pill badge-transit';
  if (s === 'PREPARING' || s === 'PENDING') return 'pill badge-preparing';
  if (s === 'CANCELLATION_REQUESTED' || s === 'CANCELLED' || s === 'REJECTED') return 'pill badge-due';
  return `pill pill-${s.toLowerCase()}`;
}

function formatBookingStatusLabel(status: string): string {
  const s = String(status || '').toUpperCase();
  if (s === 'PREPARING') return 'Preparing';
  if (s === 'PACKED') return 'Packed';
  if (s === 'OUT_FOR_DELIVERY') return 'Out for Delivery';
  if (s === 'CANCELLATION_REQUESTED') return 'Cancel Requested';
  if (s === 'DELIVERED') return 'Delivered';
  if (s === 'PENDING') return 'Pending';
  if (s === 'ACCEPTED') return 'Accepted';
  if (s === 'VEHICLE_ASSIGNED') return 'Vehicle Assigned';
  if (s === 'REJECTED') return 'Rejected';
  if (s === 'CANCELLED') return 'Cancelled';
  return status;
}

function formatBookingTimestamp(iso?: string | null): string {
  if (!iso) return '';
  const normalized = iso.includes('T') ? iso : iso.replace(' ', 'T') + 'Z';
  const d = new Date(normalized);
  if (Number.isNaN(d.getTime())) return '';
  const datePart = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
  }).format(d);
  const timePart = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  })
    .format(d)
    .toUpperCase();
  return `${datePart} • ${timePart}`;
}

interface Props {
  token: string;
  refreshSignal: number;
  onDataChanged: () => void;
}

export function BookingsPage({ token, refreshSignal, onDataChanged }: Props) {
  const [bookings, setBookings] = useState<any[]>([]);
  const [resources, setResources] = useState<{ vehicles: any[]; drivers: any[]; slots: any[] }>({
    vehicles: [],
    drivers: [],
    slots: [],
  });
  const [status, setStatus] = useState('');
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<any | null>(null);
  const [rejectReason, setRejectReason] = useState('');
  const [deliveryStatus, setDeliveryStatus] = useState('PREPARING');
  const [vehicleId, setVehicleId] = useState('');
  const [driverId, setDriverId] = useState('');
  const [slotId, setSlotId] = useState('');
  const [printingKey, setPrintingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handlePrintDoc = async (bookingId: string, kind: 'BILL' | 'KOT') => {
    const key = `${bookingId}:${kind}`;
    setPrintingKey(key);
    setError(null);
    try {
      const { invoice } = await adminApi.getInvoice(token, bookingId);
      if (kind === 'BILL') {
        printOperationalBill(invoice);
      } else {
        printPickTicketKot(invoice);
      }
    } catch (err: any) {
      setError(err.message || 'Failed to generate document');
    } finally {
      setPrintingKey(null);
    }
  };

  const load = useCallback(async () => {
    try {
      const [bRes, rRes] = await Promise.all([
        adminApi.getBookings(token, { search }),
        adminApi.getDeliveryResources(token),
      ]);
      setBookings(bRes.bookings);
      setResources(rRes);
      if (selected) {
        const upd = bRes.bookings.find((b: any) => b.id === selected.id);
        if (upd) setSelected(upd);
      }
    } catch (err: any) {
      setError(err.message);
    }
  }, [token, search]);

  useEffect(() => {
    load();
  }, [load, refreshSignal]);

  const handleAccept = async (id: string) => {
    setError(null);
    try {
      const res = await adminApi.acceptBooking(token, id);
      setSelected(res.booking);
      await load();
      onDataChanged();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleReject = async (id: string) => {
    if (rejectReason.trim().length < 3) {
      setError('Rejection reason required (min 3 chars)');
      return;
    }
    setError(null);
    try {
      const res = await adminApi.rejectBooking(token, id, rejectReason.trim());
      setRejectReason('');
      setSelected(res.booking);
      await load();
      onDataChanged();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleCancelDecision = async (id: string, approve: boolean) => {
    setError(null);
    try {
      const res = await adminApi.decideCancellation(token, id, approve);
      setSelected(res.booking);
      await load();
      onDataChanged();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDeliveryUpdate = async (id: string) => {
    setError(null);
    try {
      const res = await adminApi.updateDelivery(token, id, {
        status: deliveryStatus,
        vehicleId: vehicleId || undefined,
        driverId: driverId || undefined,
        deliverySlotId: slotId || undefined,
      });
      setSelected(res.booking);
      await load();
      onDataChanged();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const visibleBookings = useMemo(
    () => (status ? bookings.filter((b) => b.status === status) : bookings),
    [bookings, status]
  );

  const statusTabs = useMemo(() => {
    const countFor = (st: string) => bookings.filter((b) => b.status === st).length;
    return [
      { key: '', label: 'All', count: bookings.length },
      { key: 'PREPARING', label: 'Preparing', count: countFor('PREPARING') },
      { key: 'PACKED', label: 'Packed', count: countFor('PACKED') },
      { key: 'OUT_FOR_DELIVERY', label: 'Out for Delivery', count: countFor('OUT_FOR_DELIVERY') },
      { key: 'CANCELLATION_REQUESTED', label: 'Cancel Requested', count: countFor('CANCELLATION_REQUESTED') },
      { key: 'DELIVERED', label: 'Delivered', count: countFor('DELIVERED') },
    ];
  }, [bookings]);

  return (
    <div>
      <h1 style={{ fontSize: 22, fontWeight: 800, marginBottom: 14 }}>Godown Bookings & Dispatch</h1>

      <div className="toolbar">
        <input className="input" placeholder="Search booking # or shop..." value={search} onChange={(e) => setSearch(e.target.value)} style={{ minWidth: 230, flex: '1 1 240px' }} />
        <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All Statuses</option>
          <option value="PENDING">Pending</option>
          <option value="ACCEPTED">Accepted</option>
          <option value="PREPARING">Preparing</option>
          <option value="PACKED">Packed</option>
          <option value="VEHICLE_ASSIGNED">Vehicle Assigned</option>
          <option value="OUT_FOR_DELIVERY">Out for Delivery</option>
          <option value="DELIVERED">Delivered</option>
          <option value="CANCELLATION_REQUESTED">Cancel Requested</option>
          <option value="REJECTED">Rejected</option>
          <option value="CANCELLED">Cancelled</option>
        </select>
      </div>

      {/* Quick Status Filter Tabs with Live Counts */}
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, marginBottom: 14 }}>
        {statusTabs.map((t) => {
          const active = status === t.key;
          return (
            <button
              key={t.key || 'ALL'}
              type="button"
              onClick={() => setStatus(t.key)}
              style={{
                padding: '6px 12px',
                borderRadius: 999,
                fontSize: 12,
                fontWeight: 600,
                cursor: 'pointer',
                border: active ? '1px solid var(--pos-navy)' : '1px solid var(--pos-border)',
                background: active ? 'var(--pos-navy)' : 'var(--pos-surface)',
                color: active ? '#FFFFFF' : 'var(--pos-charcoal)',
              }}
            >
              {t.label} ({t.count})
            </button>
          );
        })}
      </div>

      {error && <div style={{ color: 'var(--pos-due)', marginBottom: 12, fontSize: 13 }}>{error}</div>}

      <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
        {visibleBookings.length === 0 ? (
          <div className="empty-state">No bookings match your filters.</div>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Booking #</th>
                <th>Shop / Customer</th>
                <th style={{ textAlign: 'right' }}>Subtotal</th>
                <th style={{ textAlign: 'right' }}>Delivery</th>
                <th style={{ textAlign: 'right' }}>Grand Total</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {visibleBookings.map((b) => (
                <tr key={b.id}>
                  <td>
                    <div style={{ fontWeight: 700 }}>{b.bookingNumber}</div>
                    <div style={{ fontSize: 11, color: 'var(--pos-muted)', marginTop: 2 }}>
                      {formatBookingTimestamp(b.createdAt) || '—'}
                    </div>
                  </td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{b.shopName || b.customerName}</div>
                    <div style={{ fontSize: 11, color: 'var(--pos-muted)' }}>{b.customerPhone}</div>
                  </td>
                  <td className="num-col" style={{ textAlign: 'right' }}>{formatRupees(b.subtotalPaise)}</td>
                  <td className="num-col" style={{ textAlign: 'right' }}>{formatRupees(b.deliveryChargePaise)}</td>
                  <td className="num-col" style={{ textAlign: 'right', fontWeight: 700 }}>{formatRupees(b.grandTotalPaise)}</td>
                  <td>
                    <span className={getBookingBadgeClass(b.status)}>
                      {formatBookingStatusLabel(b.status)}
                    </span>
                  </td>
                  <td>
                    <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                      <button
                        type="button"
                        className="btn btn-primary"
                        style={{ padding: '6px 12px', fontSize: 11.5 }}
                        onClick={() => {
                          setDeliveryStatus(b.status === 'ACCEPTED' ? 'PREPARING' : b.status);
                          setSelected(b);
                        }}
                      >
                        Manage
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline"
                        style={{ padding: '6px 9px', fontSize: 11.5 }}
                        title="Download / Print Bill PDF"
                        disabled={printingKey === `${b.id}:BILL`}
                        onClick={() => handlePrintDoc(b.id, 'BILL')}
                      >
                        <FileText size={13} />
                      </button>
                      <button
                        type="button"
                        className="btn btn-outline"
                        style={{ padding: '6px 9px', fontSize: 11.5 }}
                        title="Print Warehouse KOT"
                        disabled={printingKey === `${b.id}:KOT`}
                        onClick={() => handlePrintDoc(b.id, 'KOT')}
                      >
                        <Printer size={13} />
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>

      {selected && (
        <DetailModal
          open={Boolean(selected)}
          onClose={() => setSelected(null)}
          title={selected.bookingNumber}
          subtitle={`${selected.shopName || selected.customerName}${selected.customerPhone ? ` (${selected.customerPhone})` : ''}`}
          metaLine={selected.createdAt ? `Booked: ${formatBookingTimestamp(selected.createdAt)}` : undefined}
          badgeText={formatBookingStatusLabel(selected.status)}
          badgeClassName={getBookingBadgeClass(selected.status)}
          icon={<ClipboardList size={20} />}
          maxWidth={780}
          kpis={[
            { label: 'ITEMS', value: String(selected.items?.length ?? 0) },
            { label: 'TOTAL WEIGHT', value: `${((selected.totalShippingWeightGrams || 0) / 1000).toFixed(1)} kg` },
            { label: 'GRAND TOTAL', value: formatRupees(selected.grandTotalPaise) },
            {
              label: 'DELIVERY TYPE',
              value:
                !selected.deliveryAddressSnapshot || selected.deliveryAddressSnapshot === 'Default Hub Pickup'
                  ? 'Hub Pickup'
                  : 'Delivery',
            },
          ]}
          footerActions={
            <>
              <button
                type="button"
                className="btn btn-outline"
                disabled={printingKey === `${selected.id}:KOT`}
                onClick={() => handlePrintDoc(selected.id, 'KOT')}
              >
                <Printer size={13} />
                {printingKey === `${selected.id}:KOT` ? 'Generating...' : 'KOT Print'}
              </button>
              <button
                type="button"
                className="btn btn-outline"
                disabled={printingKey === `${selected.id}:BILL`}
                onClick={() => handlePrintDoc(selected.id, 'BILL')}
              >
                <FileText size={13} />
                {printingKey === `${selected.id}:BILL` ? 'Generating...' : 'Bill PDF'}
              </button>
            </>
          }
        >
          <div className="card" style={{ padding: '16px 18px' }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--pos-navy)', marginBottom: 10 }}>
              Buyer &amp; Delivery Details
            </div>
            <div className="profile-info-grid">
              <div>
                <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--pos-muted)' }}>SHOP / BUYER</div>
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>{selected.shopName || selected.customerName}</div>
              </div>
              <div>
                <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--pos-muted)' }}>PHONE</div>
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>{selected.customerPhone || '—'}</div>
              </div>
              <div>
                <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--pos-muted)' }}>DELIVERY CHARGE</div>
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>{formatRupees(selected.deliveryChargePaise)}</div>
              </div>
              <div>
                <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--pos-muted)' }}>ADDRESS</div>
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>{selected.deliveryAddressSnapshot || 'Default Hub Pickup'}</div>
              </div>
              <div>
                <div style={{ fontSize: 10.5, fontWeight: 700, color: 'var(--pos-muted)' }}>VEHICLE / DRIVER</div>
                <div style={{ fontSize: 12.5, fontWeight: 600 }}>
                  {selected.vehicleNumber ? `${selected.vehicleNumber} • ${selected.driverName || ''}` : '—'}
                </div>
              </div>
            </div>
            {selected.rejectionReason && (
              <div style={{ color: 'var(--pos-due)', marginTop: 10, fontSize: 12.5 }}>
                <strong>Rejection:</strong> {selected.rejectionReason}
              </div>
            )}
            {selected.cancellationReason && (
              <div style={{ color: '#9A6D27', marginTop: 10, fontSize: 12.5 }}>
                <strong>Cancellation Reason:</strong> {selected.cancellationReason}
              </div>
            )}
          </div>

          <div className="card" style={{ padding: '16px 18px' }}>
            <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--pos-navy)', marginBottom: 10 }}>
              Line Items
            </div>
            <div style={{ overflowX: 'auto' }}>
              <table>
                <thead>
                  <tr>
                    <th>Product</th>
                    <th>Qty</th>
                    <th style={{ textAlign: 'right' }}>Rate</th>
                    <th style={{ textAlign: 'right' }}>Total</th>
                  </tr>
                </thead>
                <tbody>
                  {selected.items.map((item: any) => (
                    <tr key={item.id}>
                      <td>{item.productNameSnapshot}</td>
                      <td>{item.qty} {item.salesUnitSnapshot} ({formatBaseQty(item.baseUnitQtyMillis, item.baseUnitSnapshot)})</td>
                      <td className="num-col" style={{ textAlign: 'right' }}>{formatRupees(item.ratePaiseSnapshot)}</td>
                      <td className="num-col" style={{ textAlign: 'right', fontWeight: 700 }}>{formatRupees(item.lineTotalPaise)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div
              className="tabular"
              style={{
                marginTop: 12,
                paddingTop: 12,
                borderTop: '1px solid var(--pos-border)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'flex-end',
                gap: 4,
                fontSize: 12.5,
              }}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', minWidth: 220 }}>
                <span style={{ color: 'var(--pos-muted)' }}>Subtotal:</span>
                <span>{formatRupees(selected.subtotalPaise)}</span>
              </div>
              <div style={{ display: 'flex', justifyContent: 'space-between', minWidth: 220 }}>
                <span style={{ color: 'var(--pos-muted)' }}>Delivery Charge:</span>
                <span>{formatRupees(selected.deliveryChargePaise)}</span>
              </div>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  minWidth: 220,
                  fontSize: 14,
                  fontWeight: 800,
                  color: 'var(--pos-charcoal)',
                  paddingTop: 4,
                  borderTop: '1px dashed var(--pos-border)',
                }}
              >
                <span>Grand Total:</span>
                <span>{formatRupees(selected.grandTotalPaise)}</span>
              </div>
            </div>
          </div>

          {selected.status === 'PENDING' && (
            <div className="card" style={{ padding: '16px 18px' }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--pos-navy)', marginBottom: 10 }}>
                Approval Decision
              </div>
              <button
                className="btn btn-primary"
                style={{ width: '100%', justifyContent: 'center', marginBottom: 10 }}
                onClick={() => handleAccept(selected.id)}
              >
                Accept Booking (Retain Stock)
              </button>
              <textarea
                className="input"
                rows={2}
                style={{ width: '100%', marginBottom: 8 }}
                placeholder="Required rejection reason..."
                value={rejectReason}
                onChange={(e) => setRejectReason(e.target.value)}
              />
              <button
                className="btn btn-danger"
                style={{ width: '100%', justifyContent: 'center' }}
                onClick={() => handleReject(selected.id)}
              >
                Reject Booking (Release Stock)
              </button>
            </div>
          )}

          {selected.status === 'CANCELLATION_REQUESTED' && (
            <div className="card" style={{ padding: '16px 18px' }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--pos-navy)', marginBottom: 10 }}>
                Cancellation Request
              </div>
              <div style={{ display: 'flex', gap: 10 }}>
                <button className="btn btn-danger" onClick={() => handleCancelDecision(selected.id, true)}>
                  Approve Cancellation (Release Stock)
                </button>
                <button className="btn btn-outline" onClick={() => handleCancelDecision(selected.id, false)}>
                  Decline Request
                </button>
              </div>
            </div>
          )}

          {['ACCEPTED', 'PREPARING', 'PACKED', 'VEHICLE_ASSIGNED', 'OUT_FOR_DELIVERY'].includes(selected.status) && (
            <div className="card" style={{ padding: '16px 18px' }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--pos-navy)', marginBottom: 12 }}>
                Delivery Dispatch &amp; Status
              </div>
              <div className="dispatch-grid-2x2" style={{ marginBottom: 14 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', color: 'var(--pos-muted)', marginBottom: 5 }}>
                    Status
                  </label>
                  <select className="select" style={{ width: '100%' }} value={deliveryStatus} onChange={(e) => setDeliveryStatus(e.target.value)}>
                    <option value="PREPARING">Preparing</option>
                    <option value="PACKED">Packed</option>
                    <option value="VEHICLE_ASSIGNED">Vehicle Assigned</option>
                    <option value="OUT_FOR_DELIVERY">Out for Delivery</option>
                    <option value="DELIVERED">Delivered</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', color: 'var(--pos-muted)', marginBottom: 5 }}>
                    Vehicle (optional)
                  </label>
                  <select className="select" style={{ width: '100%' }} value={vehicleId} onChange={(e) => setVehicleId(e.target.value)}>
                    <option value="">Select Vehicle (optional)</option>
                    {resources.vehicles.map((v) => (
                      <option key={v.id} value={v.id}>{v.vehicle_number} ({v.capacity_kg} kg)</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', color: 'var(--pos-muted)', marginBottom: 5 }}>
                    Driver (optional)
                  </label>
                  <select className="select" style={{ width: '100%' }} value={driverId} onChange={(e) => setDriverId(e.target.value)}>
                    <option value="">Select Driver (optional)</option>
                    {resources.drivers.map((d) => (
                      <option key={d.id} value={d.id}>{d.name} ({d.phone})</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 10.5, fontWeight: 700, textTransform: 'uppercase', letterSpacing: '0.07em', color: 'var(--pos-muted)', marginBottom: 5 }}>
                    Delivery Slot (optional)
                  </label>
                  <select className="select" style={{ width: '100%' }} value={slotId} onChange={(e) => setSlotId(e.target.value)}>
                    <option value="">Select Delivery Slot (optional)</option>
                    {resources.slots.map((s) => (
                      <option key={s.id} value={s.id}>{s.label}</option>
                    ))}
                  </select>
                </div>
              </div>
              <button type="button" className="btn btn-primary" onClick={() => handleDeliveryUpdate(selected.id)}>
                Update Delivery Progress
              </button>
            </div>
          )}
        </DetailModal>
      )}
    </div>
  );
}
