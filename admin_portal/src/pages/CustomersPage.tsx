import { useCallback, useEffect, useState } from 'react';
import { Users } from 'lucide-react';
import { adminApi, formatRupees } from '../services/api';
import { LedgerCard, ZoneHeader } from '../components/FourZoneUI';
import {
  CustomerProfileModal,
  type CustomerProfileRecord,
} from '../components/CustomerProfileModal';
import type { Booking } from '../types';

interface Props {
  token: string;
  refreshSignal: number;
  locationName?: string;
}

export function CustomersPage({ token, refreshSignal, locationName }: Props) {
  const [customers, setCustomers] = useState<CustomerProfileRecord[]>([]);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<CustomerProfileRecord | null>(null);
  const [bookings, setBookings] = useState<Booking[]>([]);

  const load = useCallback(async () => {
    const res = await adminApi.getCustomers(token, search);
    setCustomers(res.customers);
  }, [token, search]);

  useEffect(() => {
    load();
  }, [load, refreshSignal]);

  const openCustomer = async (cust: CustomerProfileRecord) => {
    setSelected(cust);
    setBookings([]);
    try {
      const res = await adminApi.getCustomerBookings(token, cust.id);
      setBookings(res.bookings || []);
    } catch {
      setBookings([]);
    }
  };

  return (
    <div>
      <ZoneHeader
        icon={Users}
        title="Hub Customers"
        subtitle="Inspect registered B2B customers, order volume, and view-only account profiles."
      />

      <div className="filter-card">
        <div className="filter-row">
          <input
            className="input"
            placeholder="Search customer name or phone..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ flex: 1, minWidth: 260 }}
          />
        </div>
      </div>

      <LedgerCard title="Registered Hub Customers" count={customers.length}>
        {customers.length === 0 ? (
          <div className="empty-state">
            No customers have placed bookings at this hub yet.
          </div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Customer Name</th>
                  <th>Phone</th>
                  <th>Status</th>
                  <th>Total Bookings</th>
                  <th>Total Volume</th>
                  <th>Last Booking</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {customers.map((c) => (
                  <tr
                    key={c.id}
                    className="clickable-row"
                    onClick={() => void openCustomer(c)}
                  >
                    <td style={{ fontWeight: 700 }}>{c.shopName || c.name}</td>
                    <td className="num-col">{c.phone}</td>
                    <td>
                      <span className="pill badge-active">
                        {c.isActive === false ? 'Inactive' : 'Active'}
                      </span>
                    </td>
                    <td className="num-col">{c.totalBookings}</td>
                    <td className="num-col">{formatRupees(c.totalSpentPaise)}</td>
                    <td style={{ fontSize: 12, color: 'var(--pos-muted)' }}>
                      {c.lastBookingAt ? new Date(c.lastBookingAt).toLocaleString('en-IN') : '—'}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="btn btn-outline"
                        onClick={(e) => {
                          e.stopPropagation();
                          void openCustomer(c);
                        }}
                      >
                        View Profile
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </LedgerCard>

      {selected && (
        <CustomerProfileModal
          customer={selected}
          bookings={bookings}
          locationName={locationName}
          onClose={() => setSelected(null)}
        />
      )}
    </div>
  );
}
