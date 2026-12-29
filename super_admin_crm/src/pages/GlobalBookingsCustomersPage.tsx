import { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { CheckCircle2, ClipboardList, Copy, FileText, KeyRound, MoreHorizontal, Printer, Trash2, Upload, Users, XCircle } from 'lucide-react';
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
import { ModalCard } from '../components/ModalCard';
import { TablePagination } from '../components/TablePagination';
import { RowActionMenu } from '../components/RowActionMenu';
import {
  ACCOUNT_TYPE_LABELS,
  BOOKING_STATUS_META,
  fmtDateIn,
  fmtDateTimeTwoLine,
  fmtInrPaise,
  formatWeightKg,
} from '../utils/formatters';

export function GlobalBookingsPage({
  token,
  refreshSignal,
  locationFilter = '',
  cancellationsMode = false,
  onNavigate,
}: {
  token: string;
  refreshSignal: number;
  locationFilter?: string;
  cancellationsMode?: boolean;
  onNavigate?: (tab: string) => void;
}) {
  const [bookings, setBookings] = useState<any[]>([]);
  const [localLocationId, setLocalLocationId] = useState('');
  const [status, setStatus] = useState(cancellationsMode ? 'CANCELLATION_REQUESTED' : '');
  const [search, setSearch] = useState('');
  const [period, setPeriod] = useState<DatePeriod>('ALL');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(15);

  const [selected, setSelected] = useState<any | null>(null);
  const [overrideReason, setOverrideReason] = useState('');
  const [releaseStock, setReleaseStock] = useState(true);
  const [printingKey, setPrintingKey] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const effectiveLoc = locationFilter || localLocationId;

  useEffect(() => {
    setStatus(cancellationsMode ? 'CANCELLATION_REQUESTED' : '');
    setPage(1);
  }, [cancellationsMode]);

  const handlePrintDoc = async (bookingId: string, kind: 'BILL' | 'KOT') => {
    const key = `${bookingId}:${kind}`;
    setPrintingKey(key);
    setError(null);
    try {
      const { invoice } = await crmApi.getInvoice(token, bookingId);
      if (kind === 'BILL') printOperationalBill(invoice);
      else printPickTicketKot(invoice);
    } catch (err: any) {
      setError(err.message || 'Failed to generate document');
    } finally {
      setPrintingKey(null);
    }
  };

  const load = useCallback(async () => {
    const res = await crmApi.getBookings(token, {
      locationId: effectiveLoc,
      status: cancellationsMode ? '' : status,
      search,
    });
    setBookings(res.bookings || []);
    if (selected) {
      const updated = (res.bookings || []).find((b: any) => b.id === selected.id);
      if (updated) setSelected(updated);
    }
  }, [token, effectiveLoc, status, search, cancellationsMode]);

  useEffect(() => {
    void load();
  }, [load, refreshSignal]);

  useEffect(() => {
    setPage(1);
  }, [effectiveLoc, status, search, period, dateFrom, dateTo]);

  const filtered = useMemo(() => {
    return bookings.filter((b) => {
      if (cancellationsMode) {
        if (status === 'CANCELLATION_REQUESTED' && b.status !== 'CANCELLATION_REQUESTED') return false;
        if (status === 'CANCELLED' && b.status !== 'CANCELLED') return false;
        if (status === 'REJECTED' && b.status !== 'REJECTED') return false;
        if (status === 'ALL' && !['CANCELLATION_REQUESTED', 'CANCELLED', 'REJECTED'].includes(b.status)) return false;
      }
      if (!filterByPeriod(b.createdAt, period)) return false;
      const day = String(b.createdAt || '').slice(0, 10);
      if (dateFrom && day < dateFrom) return false;
      if (dateTo && day > dateTo) return false;
      return true;
    });
  }, [bookings, cancellationsMode, status, period, dateFrom, dateTo]);

  const paged = useMemo(
    () => filtered.slice((page - 1) * limit, page * limit),
    [filtered, page, limit]
  );

  const handleOverride = async (newStatus: 'ACCEPTED' | 'REJECTED' | 'CANCELLED') => {
    if (!selected) return;
    setError(null);
    if (overrideReason.trim().length < 3) {
      setError('Reason is required (min 3 characters)');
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

  // Cancellation metrics
  const cancelPending = bookings.filter((b) => b.status === 'CANCELLATION_REQUESTED');
  const cancelApproved = bookings.filter((b) => b.status === 'CANCELLED');
  const cancelRejected = bookings.filter((b) => b.status === 'REJECTED');
  const cancelReqValue = cancelPending.reduce((s, b) => s + (b.grandTotalPaise || 0), 0);

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      <ZoneHeader
        icon={ClipboardList}
        title={cancellationsMode ? 'Cancellation Requests' : 'All Bookings'}
        subtitle={
          cancellationsMode
            ? 'Review customer cancellation requests, approve with stock release handling, or reject with an audit reason.'
            : 'Inspect cross-godown bookings, weight/unit snapshots, and authorized overrides.'
        }
        actions={
          <button
            type="button"
            className="btn btn-outline"
            onClick={() =>
              exportRowsToCsv(
                cancellationsMode ? 'cancellation-requests.csv' : 'all-bookings.csv',
                ['Booking #', 'Date', 'Godown', 'Customer', 'Weight (kg)', 'Grand Total (INR)', 'Status'],
                filtered.map((b) => [
                  b.bookingNumber,
                  fmtDateIn(b.createdAt),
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
        }
      />

      {cancellationsMode ? (
        <div className="kpi-grid-4">
          <KpiCard label="Pending Requests" value={cancelPending.length} icon={ClipboardList} valueColor="var(--pos-due)" sublabel="Awaiting Super Admin / Hub decision" />
          <KpiCard label="Approved (All)" value={cancelApproved.length} icon={CheckCircle2} valueColor="var(--pos-sage)" sublabel="Cancelled & stock released" />
          <KpiCard label="Rejected" value={cancelRejected.length} icon={XCircle} valueColor="var(--pos-ochre)" sublabel="Kept active / rejected" />
          <KpiCard label="Requested Cancel Value" value={fmtInrPaise(cancelReqValue)} icon={ClipboardList} sublabel="Value of pending requests" />
        </div>
      ) : (
        <div className="kpi-grid-4">
          <KpiCard label="Matching Bookings" value={filtered.length} icon={ClipboardList} sublabel="Across selected filters" />
          <KpiCard label="Pending Approval" value={pendingCount} icon={ClipboardList} valueColor="var(--pos-ochre)" sublabel="Awaiting hub acceptance" />
          <KpiCard label="Active Fulfilment" value={activeCount} icon={ClipboardList} valueColor="var(--pos-sage)" sublabel="Accepted / in dispatch" />
          <KpiCard label="Booking Value" value={fmtInrPaise(totalValue)} icon={ClipboardList} sublabel="Incl. delivery charges" />
        </div>
      )}

      <div className="filter-card">
        <div className="filter-row">
          <input
            className="input"
            placeholder="Search booking #, shop, or phone..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            style={{ flex: 1, minWidth: 220 }}
          />
          {!locationFilter && (
            <select className="select" style={{ width: 'auto', minWidth: 165 }} value={localLocationId} onChange={(e) => setLocalLocationId(e.target.value)}>
              <option value="">All Godowns</option>
              <option value="loc_kolkata">Kolkata Central</option>
              <option value="loc_howrah">Howrah Hub</option>
              <option value="loc_n24p">North 24 Parganas</option>
            </select>
          )}
          {cancellationsMode ? (
            <div style={{ display: 'inline-flex', gap: 6, flexWrap: 'wrap' }}>
              {[
                { id: 'CANCELLATION_REQUESTED', label: 'Pending Review' },
                { id: 'CANCELLED', label: 'Approved' },
                { id: 'REJECTED', label: 'Rejected' },
                { id: 'ALL', label: 'All' },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  className={`period-pill ${status === t.id ? 'active' : ''}`}
                  onClick={() => setStatus(t.id)}
                >
                  {t.label}
                </button>
              ))}
            </div>
          ) : (
            <select className="select" style={{ width: 'auto', minWidth: 165 }} value={status} onChange={(e) => setStatus(e.target.value)}>
              <option value="">All Statuses</option>
              {Object.entries(BOOKING_STATUS_META).map(([k, v]) => (
                <option key={k} value={k}>
                  {v.label}
                </option>
              ))}
            </select>
          )}
          <input type="date" className="input" style={{ width: 'auto' }} value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} title="From date" />
          <input type="date" className="input" style={{ width: 'auto' }} value={dateTo} onChange={(e) => setDateTo(e.target.value)} title="To date" />
          {(search || localLocationId || (!cancellationsMode && status) || period !== 'ALL' || dateFrom || dateTo) && (
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => {
                setSearch('');
                setLocalLocationId('');
                if (!cancellationsMode) setStatus('');
                setPeriod('ALL');
                setDateFrom('');
                setDateTo('');
              }}
            >
              Clear Filters
            </button>
          )}
        </div>
        <QuickPeriodPills value={period} onChange={setPeriod} />
      </div>

      <LedgerCard
        title={cancellationsMode ? 'Cancellation Requests' : 'All Bookings'}
        count={filtered.length}
      >
        {filtered.length === 0 ? (
          <div className="empty-state" style={{ padding: 28, textAlign: 'center' }}>
            {cancellationsMode ? (
              <div style={{ display: 'grid', gap: 10, justifyItems: 'center' }}>
                <CheckCircle2 size={28} color="var(--pos-sage)" />
                <div style={{ fontWeight: 700, fontSize: 14 }}>All caught up — no pending cancellation requests.</div>
                {status === 'CANCELLATION_REQUESTED' && (
                  <button type="button" className="btn btn-outline" onClick={() => setStatus('ALL')}>
                    View Past Decisions
                  </button>
                )}
              </div>
            ) : (
              'No bookings match your filters.'
            )}
          </div>
        ) : (
          <>
            <div className="table-scroll">
              <table>
                <thead>
                  {cancellationsMode ? (
                    <tr>
                      <th>Booking #</th>
                      <th>Godown</th>
                      <th>Customer</th>
                      <th>Order Stage</th>
                      <th>Requested By & Reason</th>
                      <th className="num-col">Amount (₹)</th>
                      <th>Requested At</th>
                      <th>Status</th>
                      <th>Review</th>
                    </tr>
                  ) : (
                    <tr>
                      <th>Booking #</th>
                      <th>Date & Time</th>
                      <th>Godown</th>
                      <th>Customer</th>
                      <th>Type</th>
                      <th className="num-col">Weight</th>
                      <th className="num-col">Subtotal</th>
                      <th className="num-col">Delivery</th>
                      <th className="num-col">Grand Total</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  )}
                </thead>
                <tbody>
                  {paged.map((b) => {
                    const meta = BOOKING_STATUS_META[b.status] || { label: b.status, badgeClass: 'badge-muted' };
                    const dt = fmtDateTimeTwoLine(b.createdAt);
                    if (cancellationsMode) {
                      return (
                        <tr key={b.id}>
                          <td className="mono-id" style={{ fontWeight: 700 }}>{b.bookingNumber}</td>
                          <td>{b.locationName}</td>
                          <td>{b.shopName || b.customerName}</td>
                          <td>{b.vehicleId ? 'Vehicle Assigned' : 'Before Dispatch'}</td>
                          <td style={{ maxWidth: 220 }}>{b.cancellationReason || b.rejectionReason || 'Customer requested'}</td>
                          <td className="num-col">{fmtInrPaise(b.grandTotalPaise)}</td>
                          <td>
                            <div className="tabular">{dt.date}</div>
                            <div className="tabular" style={{ fontSize: 11, color: 'var(--pos-muted)' }}>{dt.time}</div>
                          </td>
                          <td><span className={`pill ${meta.badgeClass}`}>{meta.label}</span></td>
                          <td>
                            <button type="button" className="btn btn-outline" onClick={() => setSelected(b)}>
                              Review
                            </button>
                          </td>
                        </tr>
                      );
                    }
                    return (
                      <tr key={b.id}>
                        <td className="mono-id" style={{ fontWeight: 700 }}>{b.bookingNumber}</td>
                        <td>
                          <div className="tabular">{dt.date}</div>
                          <div className="tabular" style={{ fontSize: 11, color: 'var(--pos-muted)' }}>{dt.time}</div>
                        </td>
                        <td>{b.locationName}</td>
                        <td>
                          <div style={{ fontWeight: 600 }}>{b.shopName || b.customerName}</div>
                          <div className="tabular" style={{ fontSize: 11, color: 'var(--pos-muted)' }}>{b.customerPhone}</div>
                        </td>
                        <td><span className="pill badge-packed">App</span></td>
                        <td className="num-col">{formatWeightKg(b.totalShippingWeightGrams || 0, true)}</td>
                        <td className="num-col">{fmtInrPaise(b.subtotalPaise)}</td>
                        <td className="num-col">{fmtInrPaise(b.deliveryChargePaise)}</td>
                        <td className="num-col" style={{ fontWeight: 700 }}>{fmtInrPaise(b.grandTotalPaise)}</td>
                        <td><span className={`pill ${meta.badgeClass}`}>{meta.label}</span></td>
                        <td>
                          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                            <button type="button" className="btn btn-outline" onClick={() => setSelected(b)}>
                              View
                            </button>
                            <RowActionMenu
                              items={[
                                {
                                  label: printingKey === `${b.id}:BILL` ? 'Generating Bill...' : 'Download Bill PDF',
                                  icon: <FileText size={14} />,
                                  onClick: () => void handlePrintDoc(b.id, 'BILL'),
                                },
                                {
                                  label: printingKey === `${b.id}:KOT` ? 'Generating KOT...' : 'Print Pick List (KOT)',
                                  icon: <Printer size={14} />,
                                  onClick: () => void handlePrintDoc(b.id, 'KOT'),
                                },
                              ]}
                            />
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <TablePagination
              total={filtered.length}
              page={page}
              limit={limit}
              onPageChange={setPage}
              onLimitChange={setLimit}
              itemLabel="bookings"
            />
          </>
        )}
      </LedgerCard>

      <ModalCard
        open={Boolean(selected)}
        onClose={() => {
          setSelected(null);
          setOverrideReason('');
          setError(null);
        }}
        size="lg"
        title={selected?.bookingNumber || 'Booking Detail'}
        subtitle={selected ? `${selected.shopName || selected.customerName} (${selected.customerPhone}) · ${selected.locationName}` : undefined}
        statusPill={
          selected ? (
            <span className={`pill ${(BOOKING_STATUS_META[selected.status] || { badgeClass: 'badge-muted' }).badgeClass}`}>
              {(BOOKING_STATUS_META[selected.status] || { label: selected.status }).label}
            </span>
          ) : undefined
        }
        footerLeft={
          selected && (
            <div style={{ display: 'flex', gap: 8 }}>
              <button
                type="button"
                className="btn btn-outline"
                disabled={printingKey === `${selected.id}:BILL`}
                onClick={() => void handlePrintDoc(selected.id, 'BILL')}
              >
                <FileText size={14} /> Bill PDF
              </button>
              <button
                type="button"
                className="btn btn-outline"
                disabled={printingKey === `${selected.id}:KOT`}
                onClick={() => void handlePrintDoc(selected.id, 'KOT')}
              >
                <Printer size={14} /> Pick List (KOT)
              </button>
            </div>
          )
        }
        footerRight={
          <button
            type="button"
            className="btn btn-outline"
            onClick={() => {
              setSelected(null);
              setOverrideReason('');
              setError(null);
            }}
          >
            Close
          </button>
        }
      >
        {selected && (
          <div style={{ display: 'grid', gap: 14 }}>
            {error && <div className="field-error" style={{ fontSize: 12.5 }}>{error}</div>}

            <div className="modal-section-card" style={{ display: 'grid', gap: 6, fontSize: 13 }}>
              <div><strong>Godown:</strong> {selected.locationName}</div>
              <div><strong>Customer:</strong> {selected.shopName || selected.customerName} ({selected.customerPhone})</div>
              <div><strong>Address:</strong> {selected.deliveryAddressSnapshot || 'Godown Pickup / Default'}</div>
              <div>
                <strong>Grand Total:</strong>{' '}
                <span className="tabular">{fmtInrPaise(selected.grandTotalPaise)}</span>{' '}
                <span style={{ color: 'var(--pos-muted)' }}>(Delivery: {fmtInrPaise(selected.deliveryChargePaise)})</span>
              </div>
            </div>

            <div className="table-card">
              <div className="table-scroll" style={{ maxHeight: 240 }}>
                <table>
                  <thead>
                    <tr>
                      <th>Product</th>
                      <th>Qty</th>
                      <th className="num-col">Rate</th>
                      <th className="num-col">Total</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(selected.items || []).map((item: any) => (
                      <tr key={item.id}>
                        <td style={{ fontWeight: 600 }}>{item.productNameSnapshot}</td>
                        <td>{item.qty} {item.salesUnitSnapshot} ({formatBaseQty(item.baseUnitQtyMillis, item.baseUnitSnapshot)})</td>
                        <td className="num-col">{fmtInrPaise(item.ratePaiseSnapshot)}</td>
                        <td className="num-col">{fmtInrPaise(item.lineTotalPaise)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div className="modal-section-card" style={{ borderColor: 'var(--pos-steel)' }}>
              <div style={{ fontSize: 13, fontWeight: 800, marginBottom: 8 }}>
                {cancellationsMode ? 'Cancellation Decision' : 'Authorized Super Admin Override'}
              </div>
              {cancellationsMode && (
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, marginBottom: 10 }}>
                  <input type="checkbox" checked={releaseStock} onChange={(e) => setReleaseStock(e.target.checked)} />
                  <span>Release reserved stock back to {selected.locationName} on approval</span>
                </label>
              )}
              <input
                className="input"
                style={{ marginBottom: 10 }}
                placeholder="Mandatory audit reason..."
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
              />
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
                <button type="button" className="btn btn-primary" onClick={() => void handleOverride('ACCEPTED')}>
                  {cancellationsMode ? 'Reject Request (Keep Active)' : 'Override Accepted'}
                </button>
                <button type="button" className="btn btn-danger" onClick={() => void handleOverride('CANCELLED')}>
                  {cancellationsMode ? 'Approve Cancellation' : 'Override Cancelled'}
                </button>
                {!cancellationsMode && (
                  <button type="button" className="btn btn-outline" onClick={() => void handleOverride('REJECTED')}>
                    Override Rejected
                  </button>
                )}
              </div>
            </div>
          </div>
        )}
      </ModalCard>
    </div>
  );
}


export function GlobalCustomersPage({
  token,
  refreshSignal,
  locationFilter = '',
}: {
  token: string;
  refreshSignal: number;
  locationFilter?: string;
}) {
  const [customers, setCustomers] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [localLocationId, setLocalLocationId] = useState('');
  const [accountTypeFilter, setAccountTypeFilter] = useState('');
  const [dueOnly, setDueOnly] = useState(false);
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(15);

  const [selected, setSelected] = useState<any | null>(null);
  const [profileTab, setProfileTab] = useState<'PROFILE' | 'ORDERS' | 'BILLING'>('PROFILE');
  const [bookings, setBookings] = useState<any[]>([]);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Reset Password Modal
  const [pwdTarget, setPwdTarget] = useState<any | null>(null);
  const [newPwd, setNewPwd] = useState('');
  const [pwdReason, setPwdReason] = useState('');
  const [pwdSavedTemp, setPwdSavedTemp] = useState<string | null>(null);
  const [pwdCopied, setPwdCopied] = useState(false);
  const [pwdSubmitting, setPwdSubmitting] = useState(false);
  const [pwdError, setPwdError] = useState<string | null>(null);

  // Archive / Delete Modal
  const [delTarget, setDelTarget] = useState<any | null>(null);
  const [delConfirmText, setDelConfirmText] = useState('');
  const [delReason, setDelReason] = useState('');
  const [delSubmitting, setDelSubmitting] = useState(false);
  const [delError, setDelError] = useState<string | null>(null);

  // Billing Cycle State
  const [editCustomerType, setEditCustomerType] = useState<'DAILY' | 'MONTHLY'>('DAILY');
  const [editCreditLimitRupees, setEditCreditLimitRupees] = useState('');
  const [billingSaving, setBillingSaving] = useState(false);
  const [billingError, setBillingError] = useState<string | null>(null);

  const effectiveLoc = locationFilter || localLocationId;

  const loadCustomers = useCallback(() => {
    crmApi.getCustomers(token, search, effectiveLoc || undefined).then((r) => setCustomers(r.customers || []));
  }, [token, search, effectiveLoc]);

  useEffect(() => {
    loadCustomers();
  }, [loadCustomers, refreshSignal]);

  useEffect(() => {
    if (!toastMsg) return;
    const t = setTimeout(() => setToastMsg(null), 4000);
    return () => clearTimeout(t);
  }, [toastMsg]);

  useEffect(() => {
    setPage(1);
  }, [search, effectiveLoc, accountTypeFilter, dueOnly]);

  const filtered = useMemo(() => {
    return customers.filter((c) => {
      if (accountTypeFilter && (c.accountType || 'REGULAR_B2B') !== accountTypeFilter) return false;
      if (dueOnly && !(c.currentDuePaise > 0)) return false;
      return true;
    });
  }, [customers, accountTypeFilter, dueOnly]);

  const paged = useMemo(() => filtered.slice((page - 1) * limit, page * limit), [filtered, page, limit]);

  const openProfile = async (c: any, tab: 'PROFILE' | 'ORDERS' | 'BILLING' = 'PROFILE') => {
    setSelected(c);
    setProfileTab(tab);
    setEditCustomerType((c.customerType || 'DAILY') as 'DAILY' | 'MONTHLY');
    setEditCreditLimitRupees(String(((c.creditLimitPaise ?? 0) / 100).toFixed(0)));
    setBillingError(null);
    const res = await crmApi.getCustomerBookings(token, c.id).catch(() => ({ bookings: [] }));
    setBookings(res.bookings || []);
  };

  const handleSaveBilling = async () => {
    if (!selected) return;
    setBillingSaving(true);
    setBillingError(null);
    try {
      const creditLimitPaise = Math.max(0, Math.round(Number(editCreditLimitRupees || 0) * 100));
      await crmApi.updateCustomerBilling(token, selected.id, {
        customerType: editCustomerType,
        creditLimitPaise,
      });
      setSelected({ ...selected, customerType: editCustomerType, creditLimitPaise });
      setToastMsg(`Updated billing rules for ${selected.shopName || selected.name}`);
      loadCustomers();
    } catch (err: any) {
      setBillingError(err.message || 'Failed to update billing');
    } finally {
      setBillingSaving(false);
    }
  };

  const generateTempPwd = () => {
    const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
    let out = 'MI#';
    for (let i = 0; i < 7; i++) out += chars[Math.floor(Math.random() * chars.length)];
    setNewPwd(out);
  };

  const handleConfirmResetPwd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pwdTarget) return;
    setPwdError(null);
    if (newPwd.trim().length < 6) {
      setPwdError('Password must be at least 6 characters.');
      return;
    }
    if (pwdReason.trim().length < 3) {
      setPwdError('Audit reason is required.');
      return;
    }
    setPwdSubmitting(true);
    try {
      await crmApi.resetCustomerPassword(token, pwdTarget.id, {
        newPassword: newPwd.trim(),
        reason: pwdReason.trim(),
      });
      setPwdSavedTemp(newPwd.trim());
      setToastMsg(`Password reset for ${pwdTarget.shopName || pwdTarget.name}`);
    } catch (err: any) {
      setPwdError(err.message || 'Failed to reset password');
    } finally {
      setPwdSubmitting(false);
    }
  };

  const handleConfirmDelete = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!delTarget) return;
    setDelError(null);
    if (delConfirmText.trim().toUpperCase() !== 'ARCHIVE') {
      setDelError('Type ARCHIVE to confirm.');
      return;
    }
    if (delReason.trim().length < 3) {
      setDelError('Audit reason is required.');
      return;
    }
    setDelSubmitting(true);
    try {
      await crmApi.deleteCustomer(token, delTarget.id, delReason.trim());
      setDelTarget(null);
      if (selected?.id === delTarget.id) setSelected(null);
      setToastMsg(`Archived ${delTarget.shopName || delTarget.name}`);
      loadCustomers();
    } catch (err: any) {
      setDelError(err.message || 'Failed to archive customer');
    } finally {
      setDelSubmitting(false);
    }
  };

  const totalDueNetwork = customers.reduce((s, c) => s + (c.currentDuePaise || 0), 0);
  const hygieneWarnings = customers.filter((c) => c.phoneInvalid || c.gstinInvalid).length;

  return (
    <div style={{ display: 'grid', gap: 14 }}>
      {toastMsg && (
        <div
          style={{
            position: 'fixed',
            bottom: 20,
            right: 20,
            zIndex: 1200,
            background: 'var(--pos-navy)',
            color: '#FFFFFF',
            padding: '10px 16px',
            borderRadius: 10,
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          {toastMsg}
        </div>
      )}

      <ZoneHeader
        icon={Users}
        title="All Customers"
        subtitle="Registered B2B buyers across all godowns, reconciling app bookings, counter bills, and account dues."
        actions={
          <button
            type="button"
            className="btn btn-outline"
            onClick={() =>
              exportRowsToCsv(
                'all-customers.csv',
                ['Customer Code', 'Shop Name', 'Owner', 'Phone', 'Hub', 'Account Type', 'Total Orders', 'Lifetime Spend (INR)', 'Pending Due (INR)'],
                filtered.map((c) => [
                  c.customerCode || '—',
                  c.shopName || c.name,
                  c.ownerName || c.name,
                  c.phone,
                  c.locationName || '—',
                  ACCOUNT_TYPE_LABELS[c.accountType || c.customerType] || 'Regular B2B',
                  c.totalBookings,
                  ((c.totalSpentPaise || 0) / 100).toFixed(2),
                  ((c.currentDuePaise || 0) / 100).toFixed(2),
                ])
              )
            }
          >
            <Upload size={15} /> Export CSV
          </button>
        }
      />

      <div className="kpi-grid-4">
        <KpiCard label="Active Customers" value={customers.length} icon={Users} sublabel="Non-archived B2B accounts" />
        <KpiCard label="Total Pending Dues" value={fmtInrPaise(totalDueNetwork)} icon={Users} valueColor={totalDueNetwork > 0 ? 'var(--pos-due)' : 'var(--pos-sage)'} sublabel="Across all channels" />
        <KpiCard label="Due Accounts" value={customers.filter((c) => (c.currentDuePaise || 0) > 0).length} icon={Users} valueColor="var(--pos-ochre)" sublabel="Customers with open balance" />
        <KpiCard label="Data Hygiene Flags" value={hygieneWarnings} icon={Users} valueColor={hygieneWarnings > 0 ? 'var(--pos-ochre)' : 'var(--pos-sage)'} sublabel="Invalid phone / GSTIN format" />
      </div>

      <div className="card" style={{ padding: '12px 14px', display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'center' }}>
        <input
          className="input"
          style={{ flex: '1 1 230px' }}
          placeholder="Search shop name, phone, or CUST code..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        {!locationFilter && (
          <select className="select" style={{ width: 'auto', minWidth: 165 }} value={localLocationId} onChange={(e) => setLocalLocationId(e.target.value)}>
            <option value="">All Godowns</option>
            <option value="loc_kolkata">Kolkata Central</option>
            <option value="loc_howrah">Howrah Hub</option>
            <option value="loc_n24p">North 24 Parganas</option>
          </select>
        )}
        <select className="select" style={{ width: 'auto', minWidth: 155 }} value={accountTypeFilter} onChange={(e) => setAccountTypeFilter(e.target.value)}>
          <option value="">All Account Types</option>
          <option value="WALKIN_CASH">Walk-In Cash</option>
          <option value="REGULAR_B2B">Regular B2B</option>
          <option value="CREDIT_B2B">Credit B2B</option>
          <option value="HORECA">HoReCa</option>
        </select>
        <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12.5, fontWeight: 700, cursor: 'pointer' }}>
          <input type="checkbox" checked={dueOnly} onChange={(e) => setDueOnly(e.target.checked)} />
          Has Pending Due
        </label>
      </div>

      <LedgerCard title="Registered B2B Customers" count={filtered.length}>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Code</th>
                <th>Shop & Owner</th>
                <th>Phone</th>
                <th>Hub</th>
                <th>Account Type</th>
                <th className="num-col">Orders</th>
                <th className="num-col">Lifetime Volume</th>
                <th className="num-col">Pending Due</th>
                <th className="num-col">Actions</th>
              </tr>
            </thead>
            <tbody>
              {paged.map((c) => (
                <tr key={c.id}>
                  <td className="mono-id" style={{ fontWeight: 700 }}>{c.customerCode || '—'}</td>
                  <td>
                    <div style={{ fontWeight: 700 }}>{c.shopName || c.name}</div>
                    <div style={{ fontSize: 11.5, color: 'var(--pos-muted)' }}>
                      {c.ownerName || '—'}
                      {c.gstin && (
                        <span className="mono-id" style={{ marginLeft: 6 }}>
                          · GSTIN: {c.gstin}
                        </span>
                      )}
                    </div>
                    {(c.phoneInvalid || c.gstinInvalid) && (
                      <div style={{ display: 'flex', gap: 4, marginTop: 3 }}>
                        {c.phoneInvalid && <span className="pill badge-preparing" style={{ fontSize: 10 }}>Invalid Phone</span>}
                        {c.gstinInvalid && <span className="pill badge-preparing" style={{ fontSize: 10 }}>Invalid GSTIN</span>}
                      </div>
                    )}
                  </td>
                  <td className="tabular">{c.phone}</td>
                  <td>{c.locationName || '—'}</td>
                  <td>
                    <span className="pill badge-packed">
                      {ACCOUNT_TYPE_LABELS[c.accountType || c.customerType] || 'Regular B2B'}
                    </span>
                  </td>
                  <td className="num-col">{c.totalBookings}</td>
                  <td className="num-col">{fmtInrPaise(c.totalSpentPaise)}</td>
                  <td className="num-col" style={{ fontWeight: 800, color: c.currentDuePaise > 0 ? 'var(--pos-due)' : 'var(--pos-sage)' }}>
                    {fmtInrPaise(c.currentDuePaise)}
                  </td>
                  <td className="num-col">
                    <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                      <button type="button" className="btn btn-outline" onClick={() => void openProfile(c, 'PROFILE')}>
                        Profile
                      </button>
                      <RowActionMenu
                        items={[
                          {
                            label: 'Reset / Set Password',
                            icon: <KeyRound size={14} />,
                            onClick: () => {
                              setPwdTarget(c);
                              setNewPwd('');
                              setPwdReason('');
                              setPwdSavedTemp(null);
                              setPwdError(null);
                            },
                          },
                          {
                            label: 'Archive Customer',
                            icon: <Trash2 size={14} />,
                            danger: true,
                            disabled: (c.currentDuePaise || 0) > 0,
                            onClick: () => {
                              setDelTarget(c);
                              setDelConfirmText('');
                              setDelReason('');
                              setDelError(null);
                            },
                          },
                        ]}
                      />
                    </div>
                  </td>
                </tr>
              ))}
              {paged.length === 0 && (
                <tr>
                  <td colSpan={9} style={{ textAlign: 'center', padding: 32, color: 'var(--pos-muted)' }}>
                    No customers match your filters.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
        <TablePagination total={filtered.length} page={page} limit={limit} onPageChange={setPage} onLimitChange={setLimit} itemLabel="customers" />
      </LedgerCard>

      {/* Customer Profile ModalCard */}
      <ModalCard
        open={Boolean(selected)}
        onClose={() => setSelected(null)}
        size="lg"
        title={selected?.shopName || selected?.name || 'Customer Profile'}
        codeBadge={selected?.customerCode || undefined}
        subtitle={selected ? `${selected.ownerName || 'Owner'} · ${selected.phone} · ${selected.locationName || 'Unassigned Hub'}` : undefined}
        footerLeft={
          selected && (
            <button
              type="button"
              className="btn btn-outline"
              style={{ color: 'var(--pos-due)', borderColor: 'rgba(180,67,50,0.35)' }}
              disabled={(selected.currentDuePaise || 0) > 0}
              title={(selected.currentDuePaise || 0) > 0 ? 'Settle pending due before archiving' : 'Archive customer'}
              onClick={() => {
                setDelTarget(selected);
                setDelConfirmText('');
                setDelReason('');
                setDelError(null);
              }}
            >
              <Trash2 size={14} /> Archive Customer
            </button>
          )
        }
        footerRight={
          <button type="button" className="btn btn-outline" onClick={() => setSelected(null)}>
            Close
          </button>
        }
      >
        {selected && (
          <div style={{ display: 'grid', gap: 14 }}>
            <div className="kpi-grid-4">
              <div className="kpi-card">
                <div className="kpi-label">Total Orders</div>
                <div className="kpi-value">{selected.totalBookings}</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Lifetime Spend</div>
                <div className="kpi-value">{fmtInrPaise(selected.totalSpentPaise)}</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Credit Limit</div>
                <div className="kpi-value">{selected.creditLimitPaise > 0 ? fmtInrPaise(selected.creditLimitPaise) : 'Cash Only'}</div>
              </div>
              <div className="kpi-card">
                <div className="kpi-label">Pending Due</div>
                <div className="kpi-value" style={{ color: selected.currentDuePaise > 0 ? 'var(--pos-due)' : 'var(--pos-sage)' }}>
                  {fmtInrPaise(selected.currentDuePaise)}
                </div>
              </div>
            </div>

            <div style={{ display: 'flex', gap: 6 }}>
              <button type="button" className={`period-pill ${profileTab === 'PROFILE' ? 'active' : ''}`} onClick={() => setProfileTab('PROFILE')}>
                Profile
              </button>
              <button type="button" className={`period-pill ${profileTab === 'ORDERS' ? 'active' : ''}`} onClick={() => setProfileTab('ORDERS')}>
                Order History ({bookings.length})
              </button>
              <button type="button" className={`period-pill ${profileTab === 'BILLING' ? 'active' : ''}`} onClick={() => setProfileTab('BILLING')}>
                Credit & Billing
              </button>
            </div>

            {profileTab === 'PROFILE' && (
              <div className="modal-section-card" style={{ display: 'grid', gap: 8, fontSize: 13 }}>
                <div><strong>Shop Name:</strong> {selected.shopName || selected.name}</div>
                <div><strong>Owner Name:</strong> {selected.ownerName || '—'}</div>
                <div><strong>Phone:</strong> <span className="tabular">{selected.phone}</span> {selected.phoneInvalid && <span className="pill badge-preparing">Invalid 10-digit format</span>}</div>
                <div><strong>GSTIN:</strong> <span className="mono-id">{selected.gstin || 'Not provided'}</span> {selected.gstinInvalid && <span className="pill badge-preparing">Invalid GSTIN</span>}</div>
                <div><strong>Address:</strong> {selected.address || '—'}</div>
                <div><strong>Assigned Hub:</strong> {selected.locationName || '—'}</div>
              </div>
            )}

            {profileTab === 'ORDERS' && (
              <div className="table-card">
                <div className="table-scroll" style={{ maxHeight: 260 }}>
                  <table>
                    <thead>
                      <tr>
                        <th>Order #</th>
                        <th>Date</th>
                        <th>Godown</th>
                        <th className="num-col">Total</th>
                        <th>Status</th>
                      </tr>
                    </thead>
                    <tbody>
                      {bookings.map((b) => {
                        const meta = BOOKING_STATUS_META[b.status] || { label: b.status, badgeClass: 'badge-muted' };
                        return (
                          <tr key={b.id}>
                            <td className="mono-id" style={{ fontWeight: 700 }}>{b.bookingNumber}</td>
                            <td className="tabular">{fmtDateIn(b.createdAt)}</td>
                            <td>{b.locationName}</td>
                            <td className="num-col">{fmtInrPaise(b.grandTotalPaise)}</td>
                            <td><span className={`pill ${meta.badgeClass}`}>{meta.label}</span></td>
                          </tr>
                        );
                      })}
                      {bookings.length === 0 && (
                        <tr>
                          <td colSpan={5} style={{ textAlign: 'center', padding: 20, color: 'var(--pos-muted)' }}>
                            No app bookings recorded (check POS/Assisted invoices for counter orders).
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            )}

            {profileTab === 'BILLING' && (
              <div className="modal-section-card" style={{ display: 'grid', gap: 10 }}>
                {billingError && <div className="field-error">{billingError}</div>}
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
                  <div>
                    <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Billing Cycle</label>
                    <select className="select" value={editCustomerType} onChange={(e) => setEditCustomerType(e.target.value as 'DAILY' | 'MONTHLY')}>
                      <option value="DAILY">Regular B2B (Immediate)</option>
                      <option value="MONTHLY">Credit B2B (Monthly Ledger)</option>
                    </select>
                  </div>
                  <div>
                    <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Credit Limit (₹)</label>
                    <input className="input tabular" type="number" min="0" value={editCreditLimitRupees} onChange={(e) => setEditCreditLimitRupees(e.target.value)} />
                  </div>
                </div>
                <button type="button" className="btn btn-primary" disabled={billingSaving} onClick={() => void handleSaveBilling()}>
                  {billingSaving ? 'Saving...' : 'Save Credit & Billing Rules'}
                </button>
              </div>
            )}
          </div>
        )}
      </ModalCard>

      {/* Reset Customer Password ModalCard */}
      <ModalCard
        open={Boolean(pwdTarget)}
        onClose={() => setPwdTarget(null)}
        size="sm"
        title={`Reset Password — ${pwdTarget?.shopName || pwdTarget?.name || ''}`}
        subtitle="Sets a new temporary password and logs the action to Global Audit Logs."
        footerRight={
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-outline" onClick={() => setPwdTarget(null)}>
              {pwdSavedTemp ? 'Done' : 'Cancel'}
            </button>
            {!pwdSavedTemp && (
              <button type="submit" form="reset-cust-pwd-form" className="btn btn-primary" disabled={pwdSubmitting}>
                {pwdSubmitting ? 'Resetting...' : 'Reset Password'}
              </button>
            )}
          </div>
        }
      >
        {pwdError && <div className="field-error">{pwdError}</div>}
        {pwdSavedTemp ? (
          <div className="modal-section-card" style={{ display: 'grid', gap: 8 }}>
            <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--pos-sage)' }}>Temporary password set:</div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <code className="mono-id" style={{ fontSize: 15, fontWeight: 800 }}>{pwdSavedTemp}</code>
              <button
                type="button"
                className="btn btn-outline"
                onClick={() => {
                  void navigator.clipboard?.writeText(pwdSavedTemp);
                  setPwdCopied(true);
                }}
              >
                <Copy size={13} /> {pwdCopied ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
        ) : (
          <form id="reset-cust-pwd-form" onSubmit={handleConfirmResetPwd} style={{ display: 'grid', gap: 10 }}>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Temporary Password *</label>
              <div style={{ display: 'flex', gap: 8 }}>
                <input className="input mono-id" value={newPwd} onChange={(e) => setNewPwd(e.target.value)} placeholder="Min 6 characters" required />
                <button type="button" className="btn btn-outline" onClick={generateTempPwd}>Generate</button>
              </div>
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Audit Reason *</label>
              <input className="input" value={pwdReason} onChange={(e) => setPwdReason(e.target.value)} placeholder="e.g., Customer requested via phone" required />
            </div>
          </form>
        )}
      </ModalCard>

      {/* Archive Customer ModalCard */}
      <ModalCard
        open={Boolean(delTarget)}
        onClose={() => setDelTarget(null)}
        size="sm"
        title={`Archive ${delTarget?.shopName || delTarget?.name || ''}?`}
        subtitle="Soft-archives the customer while preserving all historical GST invoices and audit trails."
        footerRight={
          <div style={{ display: 'flex', gap: 8 }}>
            <button type="button" className="btn btn-outline" onClick={() => setDelTarget(null)}>Cancel</button>
            <button type="submit" form="archive-cust-form" className="btn btn-danger" disabled={delSubmitting}>
              {delSubmitting ? 'Archiving...' : 'Archive Customer'}
            </button>
          </div>
        }
      >
        <form id="archive-cust-form" onSubmit={handleConfirmDelete} style={{ display: 'grid', gap: 10 }}>
          {delError && <div className="field-error">{delError}</div>}
          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Type ARCHIVE to confirm *</label>
            <input className="input mono-id" value={delConfirmText} onChange={(e) => setDelConfirmText(e.target.value)} placeholder="ARCHIVE" required />
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 11.5, fontWeight: 700, marginBottom: 4 }}>Audit Reason *</label>
            <input className="input" value={delReason} onChange={(e) => setDelReason(e.target.value)} placeholder="Reason for archiving..." required />
          </div>
        </form>
      </ModalCard>
    </div>
  );
}
