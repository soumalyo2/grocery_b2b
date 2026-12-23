import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { ClipboardList, Copy, Download, FileText, KeyRound, MoreHorizontal, Printer, Trash2, Users } from 'lucide-react';
import { crmApi, exportRowsToCsv, formatBaseQty, formatRupees } from '../services/api';
import { printOperationalBill, printPickTicketKot } from '../../../shared/utils/challanPdf';
import {
  DatePeriod,
  KpiCard,
  LedgerCard,
  QuickPeriodPills,
  ZoneHeader,
  filterByPeriod,
} from '../components/FourZoneUI';

export function GlobalBookingsPage({
  token,
  refreshSignal,
  initialStatus = '',
  title = 'Global Bookings',
}: {
  token: string;
  refreshSignal: number;
  initialStatus?: string;
  title?: string;
}) {
  const [bookings, setBookings] = useState<any[]>([]);
  const [locationId, setLocationId] = useState('');
  const [status, setStatus] = useState(initialStatus);
  const [search, setSearch] = useState('');
  const [period, setPeriod] = useState<DatePeriod>('ALL');
  const [selected, setSelected] = useState<any | null>(null);
  const [overrideReason, setOverrideReason] = useState('');
  const [printingKey, setPrintingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handlePrintDoc = async (bookingId: string, kind: 'BILL' | 'KOT') => {
    const key = `${bookingId}:${kind}`;
    setPrintingKey(key);
    setError(null);
    try {
      const { invoice } = await crmApi.getInvoice(token, bookingId);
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

  useEffect(() => {
    setStatus(initialStatus);
  }, [initialStatus]);

  const load = useCallback(async () => {
    const res = await crmApi.getBookings(token, { locationId, status, search });
    setBookings(res.bookings);
    if (selected) {
      const updated = res.bookings.find((b) => b.id === selected.id);
      if (updated) setSelected(updated);
    }
  }, [token, locationId, status, search]);

  useEffect(() => {
    load();
  }, [load, refreshSignal]);

  const filtered = bookings.filter((b) => filterByPeriod(b.createdAt, period));

  const handleOverride = async (newStatus: 'ACCEPTED' | 'REJECTED' | 'CANCELLED') => {
    if (!selected) return;
    setError(null);
    if (overrideReason.trim().length < 3) {
      setError('Override reason is required (min 3 characters)');
      return;
    }
    try {
      const res = await crmApi.overrideBooking(token, selected.id, newStatus, overrideReason.trim());
      setOverrideReason('');
      setSelected(res.booking);
      await load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const pendingCount = filtered.filter((b) => b.status === 'PENDING').length;
  const activeCount = filtered.filter((b) =>
    ['ACCEPTED', 'PREPARING', 'PACKED', 'VEHICLE_ASSIGNED', 'OUT_FOR_DELIVERY'].includes(b.status)
  ).length;
  const totalValue = filtered.reduce((s, b) => s + (b.grandTotalPaise || 0), 0);

  return (
    <div>
      <ZoneHeader
        icon={ClipboardList}
        title={title}
        subtitle="Inspect cross-godown bookings, weight/unit snapshots, and authorized overrides."
        actions={
          <button
            type="button"
            className="btn btn-outline"
            onClick={() =>
              exportRowsToCsv(
                'global-bookings.csv',
                ['Booking #', 'Godown', 'Customer', 'Weight (kg)', 'Grand Total (INR)', 'Status'],
                filtered.map((b) => [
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
        }
      />

      <div className="kpi-grid-4">
        <KpiCard label="Matching Bookings" value={filtered.length} icon={ClipboardList} sublabel="Across selected filters" />
        <KpiCard label="Pending Approval" value={pendingCount} icon={ClipboardList} valueColor="#d97706" sublabel="Awaiting godown admin" />
        <KpiCard label="Active Fulfilment" value={activeCount} icon={ClipboardList} valueColor="#16a34a" sublabel="Accepted / in dispatch" />
        <KpiCard label="Booking Value" value={formatRupees(totalValue)} icon={ClipboardList} sublabel="Incl. delivery charges" />
      </div>

      <div className="filter-card">
        <div className="filter-row">
          <input
            className="input"
            placeholder="Search booking #, shop, or phone..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ flex: 1, minWidth: 230 }}
          />
          <select className="select" value={locationId} onChange={(e) => setLocationId(e.target.value)}>
            <option value="">All Godowns</option>
            <option value="loc_kolkata">Kolkata Central</option>
            <option value="loc_howrah">Howrah Hub</option>
            <option value="loc_n24p">North 24 Parganas</option>
          </select>
          <select className="select" value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All Statuses</option>
            <option value="PENDING">PENDING</option>
            <option value="ACCEPTED">ACCEPTED</option>
            <option value="PREPARING">PREPARING</option>
            <option value="OUT_FOR_DELIVERY">OUT_FOR_DELIVERY</option>
            <option value="DELIVERED">DELIVERED</option>
            <option value="CANCELLATION_REQUESTED">CANCELLATION_REQUESTED</option>
            <option value="REJECTED">REJECTED</option>
            <option value="CANCELLED">CANCELLED</option>
          </select>
        </div>
        <QuickPeriodPills value={period} onChange={setPeriod} />
      </div>

      <LedgerCard title="Bookings Ledger" count={filtered.length}>
        {filtered.length === 0 ? (
          <div className="empty-state">No bookings match your filters.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Booking #</th>
                  <th>Godown</th>
                  <th>Customer</th>
                  <th>Weight</th>
                  <th>Subtotal</th>
                  <th>Delivery</th>
                  <th>Grand Total</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((b) => (
                  <tr key={b.id}>
                    <td style={{ fontWeight: 700 }}>{b.bookingNumber}</td>
                    <td>{b.locationName}</td>
                    <td>{b.shopName || b.customerName} ({b.customerPhone})</td>
                    <td className="num-col">{((b.totalShippingWeightGrams || 0) / 1000).toFixed(1)} kg</td>
                    <td className="num-col">{formatRupees(b.subtotalPaise)}</td>
                    <td className="num-col">{formatRupees(b.deliveryChargePaise)}</td>
                    <td className="num-col">{formatRupees(b.grandTotalPaise)}</td>
                    <td><span className={`pill pill-${b.status.toLowerCase()}`}>{b.status}</span></td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                        <button className="btn btn-outline" onClick={() => setSelected(b)}>Inspect</button>
                        <button
                          className="btn btn-outline"
                          disabled={printingKey === `${b.id}:BILL`}
                          onClick={() => handlePrintDoc(b.id, 'BILL')}
                        >
                          <FileText size={13} />
                          {printingKey === `${b.id}:BILL` ? 'Generating...' : 'Bill PDF'}
                        </button>
                        <button
                          className="btn btn-outline"
                          disabled={printingKey === `${b.id}:KOT`}
                          onClick={() => handlePrintDoc(b.id, 'KOT')}
                        >
                          <Printer size={13} />
                          {printingKey === `${b.id}:KOT` ? 'Generating...' : 'KOT Print'}
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </LedgerCard>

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
                  <FileText size={14} />
                  {printingKey === `${selected.id}:BILL` ? 'Generating...' : 'Bill PDF'}
                </button>
                <button
                  className="btn btn-outline"
                  disabled={printingKey === `${selected.id}:KOT`}
                  onClick={() => handlePrintDoc(selected.id, 'KOT')}
                >
                  <Printer size={14} />
                  {printingKey === `${selected.id}:KOT` ? 'Generating...' : 'KOT Print'}
                </button>
                <button className="btn btn-outline" onClick={() => setSelected(null)}>Close</button>
              </div>
            </div>

            {error && <div style={{ color: '#dc2626', fontSize: 13, marginBottom: 10 }}>{error}</div>}

            <div className="card" style={{ marginBottom: 14, fontSize: 13 }}>
              <div><strong>Godown:</strong> {selected.locationName}</div>
              <div><strong>Customer:</strong> {selected.shopName || selected.customerName} ({selected.customerPhone})</div>
              <div><strong>Address:</strong> {selected.deliveryAddressSnapshot || 'Godown Pickup / Default'}</div>
              <div><strong>Grand Total:</strong> {formatRupees(selected.grandTotalPaise)} (Delivery: {formatRupees(selected.deliveryChargePaise)})</div>
            </div>

            <h4 style={{ fontSize: 13, fontWeight: 800, marginBottom: 8 }}>Snapshot Line Items</h4>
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
                    <td className="num-col">{formatRupees(item.ratePaiseSnapshot)}</td>
                    <td className="num-col">{formatRupees(item.lineTotalPaise)}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <div className="card" style={{ borderColor: '#2563eb' }}>
              <h4 style={{ fontSize: 13, fontWeight: 800, marginBottom: 8 }}>Authorized Super Admin Override</h4>
              <input className="input" style={{ width: '100%', marginBottom: 10 }} placeholder="Mandatory override audit reason..." value={overrideReason} onChange={(e) => setOverrideReason(e.target.value)} />
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button className="btn btn-primary" onClick={() => handleOverride('ACCEPTED')}>Override ACCEPTED</button>
                <button className="btn btn-danger" onClick={() => handleOverride('REJECTED')}>Override REJECTED</button>
                <button className="btn btn-outline" onClick={() => handleOverride('CANCELLED')}>Override CANCELLED</button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export function GlobalCustomersPage({ token, refreshSignal }: { token: string; refreshSignal: number }) {
  const [customers, setCustomers] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [selected, setSelected] = useState<any | null>(null);
  const [bookings, setBookings] = useState<any[]>([]);
  const [openMenu, setOpenMenu] = useState<{ customer: any; top: number; right: number } | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Reset Password Modal State
  const [pwdTarget, setPwdTarget] = useState<any | null>(null);
  const [newPwd, setNewPwd] = useState('');
  const [pwdReason, setPwdReason] = useState('');
  const [pwdSavedTemp, setPwdSavedTemp] = useState<string | null>(null);
  const [pwdCopied, setPwdCopied] = useState(false);
  const [pwdSubmitting, setPwdSubmitting] = useState(false);
  const [pwdError, setPwdError] = useState<string | null>(null);

  // Delete Account Modal State
  const [delTarget, setDelTarget] = useState<any | null>(null);
  const [delConfirmText, setDelConfirmText] = useState('');
  const [delReason, setDelReason] = useState('');
  const [delSubmitting, setDelSubmitting] = useState(false);
  const [delError, setDelError] = useState<string | null>(null);

  // Customer Billing Cycle (DAILY / MONTHLY) State inside Drawer
  const [editCustomerType, setEditCustomerType] = useState<'DAILY' | 'MONTHLY'>('DAILY');
  const [editCreditLimitRupees, setEditCreditLimitRupees] = useState('');
  const [billingSaving, setBillingSaving] = useState(false);
  const [billingError, setBillingError] = useState<string | null>(null);

  const loadCustomers = useCallback(() => {
    crmApi.getCustomers(token, search).then((r) => setCustomers(r.customers));
  }, [token, search]);

  useEffect(() => {
    loadCustomers();
  }, [loadCustomers, refreshSignal]);

  useEffect(() => {
    if (!openMenu) return;
    const close = () => setOpenMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', close, true);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', close, true);
    };
  }, [openMenu]);

  const openCust = async (c: any) => {
    setOpenMenu(null);
    setSelected(c);
    setEditCustomerType(c.customerType === 'MONTHLY' ? 'MONTHLY' : 'DAILY');
    setEditCreditLimitRupees(c.creditLimitPaise > 0 ? String(Math.round(c.creditLimitPaise / 100)) : '0');
    setBillingError(null);
    const res = await crmApi.getCustomerBookings(token, c.id);
    setBookings(res.bookings);
  };

  const handleSaveBilling = async () => {
    if (!selected) return;
    setBillingSaving(true);
    setBillingError(null);
    try {
      const limitVal = Number.parseFloat(editCreditLimitRupees || '0');
      const creditLimitPaise = Number.isFinite(limitVal) && limitVal > 0 ? Math.round(limitVal * 100) : 0;
      const res = await crmApi.updateCustomerBilling(token, selected.id, {
        customerType: editCustomerType,
        creditLimitPaise,
      });
      const updatedType = res.customer?.customer_type || editCustomerType;
      const updatedLimit = res.customer?.credit_limit_paise ?? creditLimitPaise;
      setSelected((prev: any) =>
        prev ? { ...prev, customerType: updatedType, creditLimitPaise: updatedLimit } : prev
      );
      setCustomers((prev) =>
        prev.map((row) =>
          row.id === selected.id
            ? { ...row, customerType: updatedType, creditLimitPaise: updatedLimit }
            : row
        )
      );
      setToastMsg(`Billing cycle updated to ${updatedType} for ${selected.shopName || selected.name}`);
      setTimeout(() => setToastMsg(null), 3500);
    } catch (err: any) {
      setBillingError(err.message || 'Failed to update billing cycle');
    } finally {
      setBillingSaving(false);
    }
  };

  const openResetPwd = (c: any) => {
    setOpenMenu(null);
    setPwdTarget(c);
    setNewPwd('');
    setPwdReason('');
    setPwdSavedTemp(null);
    setPwdCopied(false);
    setPwdError(null);
  };

  const generateTempPwd = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
    let out = 'BG-';
    for (let i = 0; i < 8; i++) {
      out += chars[Math.floor(Math.random() * chars.length)];
    }
    setNewPwd(out);
  };

  const handleResetPwdSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pwdTarget) return;
    setPwdError(null);
    setPwdSubmitting(true);
    try {
      await crmApi.resetCustomerPassword(token, pwdTarget.id, {
        newPassword: newPwd,
        reason: pwdReason.trim(),
      });
      setPwdSavedTemp(newPwd);
      setToastMsg(`Temporary password set for ${pwdTarget.shopName || pwdTarget.name} and logged to audit trail.`);
    } catch (err: any) {
      setPwdError(err.message || 'Failed to reset password');
    } finally {
      setPwdSubmitting(false);
    }
  };

  const handleCopyTempPwd = async () => {
    if (!pwdSavedTemp) return;
    try {
      await navigator.clipboard.writeText(pwdSavedTemp);
      setPwdCopied(true);
      setTimeout(() => setPwdCopied(false), 2000);
    } catch {
      // clipboard fallback ignored
    }
  };

  const openDeleteModal = (c: any) => {
    setOpenMenu(null);
    setDelTarget(c);
    setDelConfirmText('');
    setDelReason('');
    setDelError(null);
  };

  const handleDeleteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!delTarget) return;
    setDelError(null);
    setDelSubmitting(true);
    try {
      const res = await crmApi.deleteCustomer(token, delTarget.id, delReason.trim());
      setToastMsg(
        res.mode === 'ARCHIVED'
          ? `Archived ${delTarget.shopName || delTarget.name} (${res.bookingCount} existing bookings preserved for GST/audit ledgers).`
          : `Deleted ${delTarget.shopName || delTarget.name} permanently (0 linked bookings).`
      );
      if (selected?.id === delTarget.id) setSelected(null);
      setDelTarget(null);
      loadCustomers();
    } catch (err: any) {
      setDelError(err.message || 'Failed to delete customer');
    } finally {
      setDelSubmitting(false);
    }
  };

  const expectedShopName = delTarget ? (delTarget.shopName || delTarget.name || '').trim() : '';
  const deleteConfirmed =
    delConfirmText.trim() === 'DELETE' ||
    (expectedShopName.length > 0 && delConfirmText.trim().toLowerCase() === expectedShopName.toLowerCase());

  return (
    <div>
      <ZoneHeader
        icon={Users}
        title="All Customers"
        subtitle="Global B2B retail shop accounts across all godowns."
      />

      {toastMsg && (
        <div className="pill pill-accepted" style={{ marginBottom: 12, padding: '8px 14px', fontSize: 12.5, display: 'inline-flex', gap: 10, alignItems: 'center' }}>
          <span>{toastMsg}</span>
          <button type="button" onClick={() => setToastMsg(null)} style={{ background: 'none', border: 'none', cursor: 'pointer', fontWeight: 800 }}>✕</button>
        </div>
      )}

      <div className="filter-card">
        <div className="filter-row">
          <input
            className="input"
            placeholder="Search shop name or phone..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ flex: 1, minWidth: 260 }}
          />
        </div>
      </div>

      <LedgerCard title="Registered B2B Customers" count={customers.length}>
        {customers.length === 0 ? (
          <div className="empty-state">No registered customers yet.</div>
        ) : (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Shop / Name</th>
                  <th>Phone</th>
                  <th>Billing</th>
                  <th>GSTIN</th>
                  <th>Bookings</th>
                  <th>Total Volume</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {customers.map((c) => (
                  <tr key={c.id}>
                    <td style={{ fontWeight: 700 }}>{c.shopName || c.name}</td>
                    <td>{c.phone}</td>
                    <td>
                      <span className={`pill ${c.customerType === 'MONTHLY' ? 'pill-accepted' : 'pill-pending'}`}>
                        {c.customerType || 'DAILY'}
                      </span>
                    </td>
                    <td>{c.gstin || '—'}</td>
                    <td className="num-col">{c.totalBookings}</td>
                    <td className="num-col">{formatRupees(c.totalSpentPaise)}</td>
                    <td>
                      <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
                        <button className="btn btn-outline" onClick={() => openCust(c)}>View Profile</button>
                        <button
                          type="button"
                          className="btn btn-outline"
                          style={{ padding: '6px 9px' }}
                          aria-label="More customer actions"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (openMenu?.customer.id === c.id) {
                              setOpenMenu(null);
                              return;
                            }
                            const rect = e.currentTarget.getBoundingClientRect();
                            const menuHeight = 96;
                            const flipUp = window.innerHeight - rect.bottom < menuHeight + 16;
                            setOpenMenu({
                              customer: c,
                              top: flipUp ? Math.max(8, rect.top - menuHeight - 6) : rect.bottom + 6,
                              right: Math.max(12, window.innerWidth - rect.right),
                            });
                          }}
                        >
                          <MoreHorizontal size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </LedgerCard>

      {openMenu &&
        createPortal(
          <div
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'fixed',
              top: openMenu.top,
              right: openMenu.right,
              zIndex: 1000,
              background: 'var(--bg-raised)',
              border: '1px solid var(--border)',
              borderRadius: 10,
              boxShadow: '0 10px 24px rgba(31,41,41,0.16)',
              minWidth: 200,
              padding: 6,
              display: 'grid',
              gap: 4,
            }}
          >
            <button
              type="button"
              className="btn btn-outline"
              style={{ justifyContent: 'flex-start', border: 'none' }}
              onClick={() => openResetPwd(openMenu.customer)}
            >
              <KeyRound size={14} />
              Reset / Set Password
            </button>
            <div style={{ height: 1, background: 'var(--border)', margin: '2px 0' }} />
            <button
              type="button"
              className="btn btn-outline"
              style={{ justifyContent: 'flex-start', border: 'none', color: '#B85446' }}
              onClick={() => openDeleteModal(openMenu.customer)}
            >
              <Trash2 size={14} />
              Delete Account
            </button>
          </div>,
          document.body
        )}

      {selected && (
        <div className="drawer-backdrop" onClick={() => setSelected(null)}>
          <div className="drawer" onClick={(e) => e.stopPropagation()}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 14, gap: 10 }}>
              <div>
                <h2 style={{ fontSize: 18, fontWeight: 800 }}>{selected.shopName || selected.name}</h2>
                <p style={{ fontSize: 12, color: 'var(--muted)' }}>{selected.phone}</p>
              </div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-outline" onClick={() => openResetPwd(selected)}>
                  <KeyRound size={14} />
                  Reset Password
                </button>
                <button type="button" className="btn btn-danger" onClick={() => openDeleteModal(selected)}>
                  <Trash2 size={14} />
                  Delete
                </button>
                <button className="btn btn-outline" onClick={() => setSelected(null)}>Close</button>
              </div>
            </div>
            <div className="card" style={{ marginBottom: 14, display: 'grid', gap: 10 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8 }}>
                <strong style={{ fontSize: 13 }}>Billing Cycle & Credit Limit</strong>
                <span className={`pill ${editCustomerType === 'MONTHLY' ? 'pill-accepted' : 'pill-pending'}`}>
                  {editCustomerType}
                </span>
              </div>
              {billingError && (
                <div className="pill pill-rejected" style={{ padding: '6px 10px' }}>
                  {billingError}
                </div>
              )}
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 8 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 11, fontWeight: 700, marginBottom: 4 }}>
                    Customer Billing Type
                  </label>
                  <select
                    className="select"
                    style={{ width: '100%' }}
                    value={editCustomerType}
                    onChange={(e) => setEditCustomerType(e.target.value as 'DAILY' | 'MONTHLY')}
                  >
                    <option value="DAILY">DAILY (Cash / Walk-in)</option>
                    <option value="MONTHLY">MONTHLY (Credit Ledger)</option>
                  </select>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 11, fontWeight: 700, marginBottom: 4 }}>
                    Credit Limit (₹)
                  </label>
                  <input
                    className="input"
                    type="number"
                    min={0}
                    style={{ width: '100%' }}
                    value={editCreditLimitRupees}
                    onChange={(e) => setEditCreditLimitRupees(e.target.value)}
                    placeholder="0"
                  />
                </div>
              </div>
              <div>
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={billingSaving}
                  onClick={() => void handleSaveBilling()}
                >
                  {billingSaving ? 'Saving...' : 'Save Billing Settings'}
                </button>
              </div>
            </div>

            {bookings.map((b) => (
              <div key={b.id} className="card" style={{ marginBottom: 10 }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}>
                  <strong>{b.bookingNumber} ({b.locationName})</strong>
                  <span className="pill pill-pending">{b.status}</span>
                </div>
                <div style={{ fontSize: 12, color: 'var(--muted)', marginTop: 4 }}>
                  {formatRupees(b.grandTotalPaise)} • {b.items.length} items
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {pwdTarget && (
        <div className="drawer-backdrop" onClick={() => setPwdTarget(null)}>
          <div className="drawer" style={{ maxWidth: 460 }} onClick={(e) => e.stopPropagation()}>
            <h2 style={{ fontSize: 18, fontWeight: 800, marginBottom: 4 }}>Reset / Set Customer Password</h2>
            <p style={{ fontSize: 12.5, color: 'var(--slate)', marginBottom: 14 }}>
              {pwdTarget.shopName || pwdTarget.name} ({pwdTarget.phone})
            </p>
            {pwdError && (
              <div className="pill pill-rejected" style={{ display: 'block', padding: 10, marginBottom: 12 }}>
                {pwdError}
              </div>
            )}
            {pwdSavedTemp ? (
              <div className="card" style={{ display: 'grid', gap: 12 }}>
                <div className="pill pill-accepted" style={{ display: 'block', padding: 10 }}>
                  Password updated and active sessions revoked. Share this temporary password with the shopkeeper:
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center', background: 'var(--bg-inset)', padding: '10px 12px', borderRadius: 10 }}>
                  <code style={{ flex: 1, fontSize: 15, fontWeight: 800 }}>{pwdSavedTemp}</code>
                  <button type="button" className="btn btn-primary" onClick={handleCopyTempPwd}>
                    <Copy size={14} />
                    {pwdCopied ? 'Copied!' : 'Copy Temp Password'}
                  </button>
                </div>
                <button type="button" className="btn btn-outline" onClick={() => setPwdTarget(null)}>Done</button>
              </div>
            ) : (
              <form onSubmit={handleResetPwdSubmit} style={{ display: 'grid', gap: 12 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>Temporary Password (min 6 chars) *</label>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <input
                      className="input"
                      style={{ flex: 1 }}
                      value={newPwd}
                      onChange={(e) => setNewPwd(e.target.value)}
                      placeholder="Enter temporary password..."
                      minLength={6}
                      required
                    />
                    <button type="button" className="btn btn-outline" onClick={generateTempPwd}>
                      Generate Temp Password
                    </button>
                  </div>
                </div>
                <div>
                  <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>Audit Reason *</label>
                  <input
                    className="input"
                    style={{ width: '100%' }}
                    placeholder="e.g. Customer requested via phone"
                    value={pwdReason}
                    onChange={(e) => setPwdReason(e.target.value)}
                    minLength={3}
                    required
                  />
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="submit" className="btn btn-primary" disabled={pwdSubmitting}>
                    {pwdSubmitting ? 'Updating...' : 'Confirm Password Reset'}
                  </button>
                  <button type="button" className="btn btn-outline" onClick={() => setPwdTarget(null)}>Cancel</button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}

      {delTarget && (
        <div className="drawer-backdrop" onClick={() => setDelTarget(null)}>
          <div className="drawer" style={{ maxWidth: 480 }} onClick={(e) => e.stopPropagation()}>
            <h2 style={{ fontSize: 18, fontWeight: 800, color: '#B85446', marginBottom: 6 }}>Delete Customer Account</h2>
            <div className="card" style={{ marginBottom: 12, fontSize: 12.5, display: 'grid', gap: 4 }}>
              <div><strong>Shop Name:</strong> {delTarget.shopName || delTarget.name}</div>
              <div><strong>Phone:</strong> {delTarget.phone}</div>
              <div><strong>Total Bookings:</strong> {delTarget.totalBookings}</div>
              <div><strong>Lifetime Volume:</strong> {formatRupees(delTarget.totalSpentPaise)}</div>
            </div>
            <div className="pill pill-pending" style={{ display: 'block', padding: 10, marginBottom: 12, lineHeight: 1.4 }}>
              {delTarget.totalBookings > 0
                ? 'Safety check: This customer has existing bookings/bills. The account will be soft-deleted (archived) & login revoked while preserving historical bills and audit ledgers.'
                : 'This customer has 0 linked bookings and will be permanently removed.'}
            </div>
            {delError && (
              <div className="pill pill-rejected" style={{ display: 'block', padding: 10, marginBottom: 12 }}>
                {delError}
              </div>
            )}
            <form onSubmit={handleDeleteSubmit} style={{ display: 'grid', gap: 12 }}>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>
                  Type <code>{expectedShopName}</code> or <code>DELETE</code> to confirm *
                </label>
                <input
                  className="input"
                  style={{ width: '100%' }}
                  value={delConfirmText}
                  onChange={(e) => setDelConfirmText(e.target.value)}
                  placeholder="Type DELETE or shop name..."
                  required
                />
              </div>
              <div>
                <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 4 }}>Audit Reason *</label>
                <input
                  className="input"
                  style={{ width: '100%' }}
                  value={delReason}
                  onChange={(e) => setDelReason(e.target.value)}
                  placeholder="e.g. Duplicate shop account / closure request"
                  minLength={3}
                  required
                />
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="submit"
                  className="btn btn-danger"
                  disabled={!deleteConfirmed || delReason.trim().length < 3 || delSubmitting}
                >
                  {delSubmitting ? 'Processing...' : 'Delete Account'}
                </button>
                <button type="button" className="btn btn-outline" onClick={() => setDelTarget(null)}>Cancel</button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
