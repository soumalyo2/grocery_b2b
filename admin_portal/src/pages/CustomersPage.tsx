import { useCallback, useEffect, useState } from 'react';
import { adminApi, formatRupees } from '../services/api';
import type { Booking, CustomerSummary } from '../types';

interface Props {
  token: string;
  refreshSignal: number;
}

export function CustomersPage({ token, refreshSignal }: Props) {
  const [customers, setCustomers] = useState<CustomerSummary[]>([]);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<CustomerSummary | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);

  const load = useCallback(async () => {
    const res = await adminApi.getCustomers(token, search);
    setCustomers(res.customers);
  }, [token, search]);

  useEffect(() => {
    load();
  }, [load, refreshSignal]);

  const openCustomer = async (cust: CustomerSummary) => {
    setSelected(cust);
    const res = await adminApi.getCustomerBookings(token, cust.id);
    setBookings(res.bookings);
  };

  return (
    <div>
      <h1 style={{ fontSize: 22, fontWeight: 800, marginBottom: 14 }}>Hub Customers</h1>

      <div className="toolbar">
        <input
          className="input"
          placeholder="Search customer name or phone..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          style={{ minWidth: 260 }}
        />
      </div>

      <div className="card table-wrap">
        {customers.length === 0 ? (
          <p style={{ color: '#6b7280', fontSize: 13 }}>
            No customers have placed bookings at this hub yet.
          </p>
        ) : (
          <table>
            <thead>
              <tr>
                <th>Customer Name</th>
                <th>Phone</th>
                <th>Total Bookings</th>
                <th>Total Volume</th>
                <th>Last Booking</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {customers.map((c) => (
                <tr key={c.id}>
                  <td style={{ fontWeight: 700 }}>{c.name}</td>
                  <td>{c.phone}</td>
                  <td>{c.totalBookings}</td>
                  <td style={{ fontWeight: 700 }}>{formatRupees(c.totalSpentPaise)}</td>
                  <td style={{ fontSize: 12, color: '#6b7280' }}>
                    {c.lastBookingAt ? new Date(c.lastBookingAt).toLocaleString('en-IN') : '—'}
                  </td>
                  <td>
                    <button className="btn btn-outline" onClick={() => openCustomer(c)}>
                      Booking History
                    </button>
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
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 14 }}>
              <div>
                <h2 style={{ fontSize: 18, fontWeight: 800 }}>{selected.name}</h2>
                <p style={{ fontSize: 12, color: '#6b7280' }}>{selected.phone}</p>
              </div>
              <button className="btn btn-outline" onClick={() => setSelected(null)}>Close</button>
            </div>

            {bookings.map((b) => (
              <div key={b.id} className="card" style={{ marginBottom: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <strong>{b.bookingNumber}</strong>
                  <span className={`pill pill-${b.status.toLowerCase()}`}>{b.status}</span>
                </div>
                <div style={{ fontSize: 12, color: '#6b7280', marginTop: 4 }}>
                  {new Date(b.createdAt).toLocaleString('en-IN')} • {b.items.length} items •{' '}
                  <strong>{formatRupees(b.totalPaise)}</strong>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
