import { useCallback, useEffect, useState } from 'react';
import { adminApi, formatBaseQty, formatRupees } from '../services/api';
import { printOperationalBill, printPickTicketKot } from '../../../shared/utils/challanPdf';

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
        adminApi.getBookings(token, { status, search }),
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
  }, [token, status, search]);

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

  return (
    <div>
      <h1 style={{ fontSize: 22, fontWeight: 800, marginBottom: 14 }}>Godown Bookings & Dispatch</h1>

      <div className="toolbar">
        <input className="input" placeholder="Search booking # or shop..." value={search} onChange={(e) => setSearch(e.target.value)} style={{ minWidth: 230 }} />
        <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">All Statuses</option>
          <option value="PENDING">PENDING</option>
          <option value="ACCEPTED">ACCEPTED</option>
          <option value="PREPARING">PREPARING</option>
          <option value="PACKED">PACKED</option>
          <option value="VEHICLE_ASSIGNED">VEHICLE_ASSIGNED</option>
          <option value="OUT_FOR_DELIVERY">OUT_FOR_DELIVERY</option>
          <option value="DELIVERED">DELIVERED</option>
          <option value="CANCELLATION_REQUESTED">CANCELLATION_REQUESTED</option>
          <option value="REJECTED">REJECTED</option>
          <option value="CANCELLED">CANCELLED</option>
        </select>
      </div>

      {error && <div style={{ color: '#f87171', marginBottom: 12, fontSize: 13 }}>{error}</div>}

      <div className="card table-wrap">
        {bookings.length === 0 ? (
          <p style={{ color: 'var(--muted)', fontSize: 13 }}>No bookings match your filters.</p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Booking #</th>
                <th>Shop / Customer</th>
                <th>Subtotal</th>
                <th>Delivery</th>
                <th>Grand Total</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {bookings.map((b) => (
                <tr key={b.id}>
                  <td style={{ fontWeight: 700 }}>{b.bookingNumber}</td>
                  <td>
                    <div>{b.shopName || b.customerName}</div>
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>{b.customerPhone}</div>
                  </td>
                  <td>{formatRupees(b.subtotalPaise)}</td>
                  <td>{formatRupees(b.deliveryChargePaise)}</td>
                  <td style={{ fontWeight: 700 }}>{formatRupees(b.grandTotalPaise)}</td>
                  <td><span className={`pill pill-${b.status.toLowerCase()}`}>{b.status}</span></td>
                  <td>
                    <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button className="btn btn-outline" onClick={() => setSelected(b)}>Manage</button>
                      <button
                        className="btn btn-outline"
                        disabled={printingKey === `${b.id}:BILL`}
                        onClick={() => handlePrintDoc(b.id, 'BILL')}
                      >
                        {printingKey === `${b.id}:BILL` ? 'Generating...' : 'Bill PDF'}
                      </button>
                      <button
                        className="btn btn-outline"
                        disabled={printingKey === `${b.id}:KOT`}
                        onClick={() => handlePrintDoc(b.id, 'KOT')}
                      >
                        {printingKey === `${b.id}:KOT` ? 'Generating...' : 'KOT Print'}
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
        <div className="drawer-backdrop" onClick={() => setSelected(null)}>
          <div className="drawer" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: 14 }}>
              <div>
                <h2 style={{ fontSize: 18, fontWeight: 800 }}>{selected.bookingNumber}</h2>
                <span className={`pill pill-${selected.status.toLowerCase()}`}>{selected.status}</span>
              </div>
              <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <button
                  className="btn btn-primary"
                  disabled={printingKey === `${selected.id}:BILL`}
                  onClick={() => handlePrintDoc(selected.id, 'BILL')}
                >
                  {printingKey === `${selected.id}:BILL` ? 'Generating...' : 'Bill PDF'}
                </button>
                <button
                  className="btn btn-outline"
                  disabled={printingKey === `${selected.id}:KOT`}
                  onClick={() => handlePrintDoc(selected.id, 'KOT')}
                >
                  {printingKey === `${selected.id}:KOT` ? 'Generating...' : 'KOT Print'}
                </button>
                <button className="btn btn-outline" onClick={() => setSelected(null)}>Close</button>
              </div>
            </div>

            <div className="card" style={{ marginBottom: 14, fontSize: 13 }}>
              <div><strong>Shop:</strong> {selected.shopName || selected.customerName} ({selected.customerPhone})</div>
              <div><strong>Address:</strong> {selected.deliveryAddressSnapshot || 'Default Hub Pickup'}</div>
              <div><strong>Weight:</strong> {(selected.totalShippingWeightGrams / 1000).toFixed(1)} kg</div>
              <div><strong>Grand Total:</strong> {formatRupees(selected.grandTotalPaise)} (Delivery: {formatRupees(selected.deliveryChargePaise)})</div>
              {selected.vehicleNumber && <div><strong>Vehicle / Driver:</strong> {selected.vehicleNumber} • {selected.driverName}</div>}
              {selected.rejectionReason && <div style={{ color: '#f87171', marginTop: 4 }}><strong>Rejection:</strong> {selected.rejectionReason}</div>}
              {selected.cancellationReason && <div style={{ color: '#fbbf24', marginTop: 4 }}><strong>Cancellation Reason:</strong> {selected.cancellationReason}</div>}
            </div>

            <h4 style={{ fontSize: 13, fontWeight: 800, marginBottom: 8 }}>Line Items</h4>
            <table style={{ marginBottom: 16 }}>
              <thead>
                <tr>
                  <th>Product</th>
                  <th>Qty</th>
                  <th>Rate</th>
                  <th>Total</th>
                </tr>
              </thead>
              <tbody>
                {selected.items.map((item: any) => (
                  <tr key={item.id}>
                    <td>{item.productNameSnapshot}</td>
                    <td>{item.qty} {item.salesUnitSnapshot} ({formatBaseQty(item.baseUnitQtyMillis, item.baseUnitSnapshot)})</td>
                    <td>{formatRupees(item.ratePaiseSnapshot)}</td>
                    <td style={{ fontWeight: 700 }}>{formatRupees(item.lineTotalPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            {selected.status === 'PENDING' && (
              <div className="card" style={{ marginBottom: 14 }}>
                <h4 style={{ fontSize: 14, fontWeight: 800, marginBottom: 10 }}>Approval Decision</h4>
                <button className="btn btn-primary" style={{ width: '100%', justifyContent: 'center', marginBottom: 10 }} onClick={() => handleAccept(selected.id)}>
                  Accept Booking (Retain Stock)
                </button>
                <textarea className="input" rows={2} style={{ width: '100%', marginBottom: 8 }} placeholder="Required rejection reason..." value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} />
                <button className="btn btn-danger" style={{ width: '100%', justifyContent: 'center' }} onClick={() => handleReject(selected.id)}>
                  Reject Booking (Release Stock)
                </button>
              </div>
            )}

            {selected.status === 'CANCELLATION_REQUESTED' && (
              <div className="card" style={{ marginBottom: 14 }}>
                <h4 style={{ fontSize: 14, fontWeight: 800, marginBottom: 10 }}>Cancellation Request</h4>
                <div style={{ display: 'flex', gap: 10 }}>
                  <button className="btn btn-danger" onClick={() => handleCancelDecision(selected.id, true)}>Approve Cancellation (Release Stock)</button>
                  <button className="btn btn-outline" onClick={() => handleCancelDecision(selected.id, false)}>Decline Request</button>
                </div>
              </div>
            )}

            {['ACCEPTED', 'PREPARING', 'PACKED', 'VEHICLE_ASSIGNED', 'OUT_FOR_DELIVERY'].includes(selected.status) && (
              <div className="card">
                <h4 style={{ fontSize: 14, fontWeight: 800, marginBottom: 10 }}>Delivery Dispatch & Status</h4>
                <div style={{ display: 'grid', gap: 10 }}>
                  <select className="select" value={deliveryStatus} onChange={(e) => setDeliveryStatus(e.target.value)}>
                    <option value="PREPARING">PREPARING</option>
                    <option value="PACKED">PACKED</option>
                    <option value="VEHICLE_ASSIGNED">VEHICLE_ASSIGNED</option>
                    <option value="OUT_FOR_DELIVERY">OUT_FOR_DELIVERY</option>
                    <option value="DELIVERED">DELIVERED</option>
                  </select>
                  <select className="select" value={vehicleId} onChange={(e) => setVehicleId(e.target.value)}>
                    <option value="">Select Vehicle (optional)</option>
                    {resources.vehicles.map((v) => (
                      <option key={v.id} value={v.id}>{v.vehicle_number} ({v.capacity_kg} kg)</option>
                    ))}
                  </select>
                  <select className="select" value={driverId} onChange={(e) => setDriverId(e.target.value)}>
                    <option value="">Select Driver (optional)</option>
                    {resources.drivers.map((d) => (
                      <option key={d.id} value={d.id}>{d.name} ({d.phone})</option>
                    ))}
                  </select>
                  <select className="select" value={slotId} onChange={(e) => setSlotId(e.target.value)}>
                    <option value="">Select Delivery Slot (optional)</option>
                    {resources.slots.map((s) => (
                      <option key={s.id} value={s.id}>{s.label}</option>
                    ))}
                  </select>
                  <button className="btn btn-primary" onClick={() => handleDeliveryUpdate(selected.id)}>
                    Update Delivery Progress
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
