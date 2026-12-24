import { useCallback, useEffect, useState } from 'react';
import {
  Archive,
  Check,
  Copy,
  Edit3,
  KeyRound,
  Plus,
  RefreshCw,
  ShoppingCart,
  Users,
  Wallet,
} from 'lucide-react';
import { adminApi } from '../services/api';
import { ModalCard } from './ModalCard';

function fmtInr(amount: number | undefined | null) {
  const num = Number(amount ?? 0);
  const absStr = Math.abs(num).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return num < 0 ? `-₹${absStr}` : `₹${absStr}`;
}

function fmtSignedInr(amount: number) {
  const absStr = Math.abs(amount).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (amount > 0) return `+₹${absStr}`;
  if (amount < 0) return `-₹${absStr}`;
  return `₹0.00`;
}

function fmtDateIn(raw?: string | null) {
  if (!raw) return '—';
  const norm = raw.includes('T') ? (raw.endsWith('Z') ? raw : `${raw}Z`) : `${raw.replace(' ', 'T')}Z`;
  const d = new Date(norm);
  if (Number.isNaN(d.getTime())) return raw;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d);
}

function fmtDateTwoLine(raw?: string | null): { date: string; time: string } {
  if (!raw) return { date: '—', time: '' };
  const norm = raw.includes('T') ? (raw.endsWith('Z') ? raw : `${raw}Z`) : `${raw.replace(' ', 'T')}Z`;
  const d = new Date(norm);
  if (Number.isNaN(d.getTime())) return { date: raw, time: '' };
  return {
    date: new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(d),
    time: new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(d),
  };
}

const ENTRY_LABELS: Record<string, string> = {
  OPENING_BALANCE: 'Opening Balance',
  ORDER_INVOICE: 'Order Invoice',
  PAYMENT_RECEIVED: 'Payment Received',
  CREDIT_NOTE: 'Credit Note',
  MANUAL_ADJUSTMENT: 'Manual Adjustment',
  REFUND: 'Refund',
};

const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  WALKIN_CASH: 'Walk-In Cash',
  REGULAR_B2B: 'Regular B2B',
  CREDIT_B2B: 'Credit B2B',
  HORECA: 'HoReCa',
};

export function CustomerProfileDrawer({
  token,
  customerId,
  initialTab = 'profile',
  zones,
  onClose,
  onChanged,
  onNavigateCreateOrder,
  onNavigateDueCollections,
}: {
  token: string;
  customerId: string;
  initialTab?: 'profile' | 'orders' | 'dues';
  zones: any[];
  onClose: () => void;
  onChanged: () => void;
  onNavigateCreateOrder: (customerId: string) => void;
  onNavigateDueCollections: (customerId: string) => void;
}) {
  const [tab, setTab] = useState<'profile' | 'orders' | 'dues'>(initialTab);
  const [detail, setDetail] = useState<{ customer: any; order_summary: any; due_breakdown: any } | null>(null);
  const [loading, setLoading] = useState(true);
  const [copiedCode, setCopiedCode] = useState(false);

  const [editing, setEditing] = useState(false);
  const [editForm, setEditForm] = useState<any>({});
  const [saving, setSaving] = useState(false);

  const [tempPwd, setTempPwd] = useState<string | null>(null);
  const [copiedPwd, setCopiedPwd] = useState(false);

  const [ordersData, setOrdersData] = useState<{ summary: any; items: any[]; pagination: any } | null>(null);
  const [ordersStatus, setOrdersStatus] = useState('all');
  const [ordersSearch, setOrdersSearch] = useState('');
  const [ordersPage, setOrdersPage] = useState(1);

  const [duesData, setDuesData] = useState<{ items: any[]; pagination: any; due_breakdown: any } | null>(null);
  const [duesPage, setDuesPage] = useState(1);

  const [toast, setToast] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  const loadDetail = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApi.getHubCustomerDetail(token, customerId);
      setDetail(res);
      setEditForm({
        shop_name: res.customer.shop_name,
        owner_name: res.customer.owner_name,
        phone: res.customer.phone,
        email: res.customer.email || '',
        gstin: res.customer.gstin || '',
        account_type: res.customer.account_type,
        zone_route_id: res.customer.zone_route_id || '',
        address: res.customer.address || '',
        landmark: res.customer.landmark || '',
        pincode: res.customer.pincode || '',
        credit_limit: String(res.customer.credit_limit ?? 0),
      });
    } catch (e: any) {
      setToast({ type: 'err', msg: e?.message || 'Failed to load profile' });
    } finally {
      setLoading(false);
    }
  }, [token, customerId]);

  const loadOrders = useCallback(async () => {
    try {
      const res = await adminApi.getHubCustomerOrders(token, customerId, {
        page: ordersPage,
        limit: 10,
        status: ordersStatus,
        search: ordersSearch.trim() || undefined,
      });
      setOrdersData(res);
    } catch {
      // ignore
    }
  }, [token, customerId, ordersPage, ordersStatus, ordersSearch]);

  const loadDues = useCallback(async () => {
    try {
      const res = await adminApi.getHubCustomerDues(token, customerId, duesPage, 20);
      setDuesData(res);
    } catch {
      // ignore
    }
  }, [token, customerId, duesPage]);

  useEffect(() => {
    void loadDetail();
  }, [loadDetail]);

  useEffect(() => {
    if (tab === 'orders') void loadOrders();
  }, [tab, loadOrders]);

  useEffect(() => {
    if (tab === 'dues') void loadDues();
  }, [tab, loadDues]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await adminApi.updateHubCustomer(token, customerId, {
        shop_name: editForm.shop_name,
        owner_name: editForm.owner_name,
        phone: editForm.phone,
        email: editForm.email || null,
        gstin: editForm.gstin || null,
        account_type: editForm.account_type,
        zone_route_id: editForm.zone_route_id || null,
        address: editForm.address || null,
        landmark: editForm.landmark || null,
        pincode: editForm.pincode || null,
        credit_limit: Number(editForm.credit_limit || 0),
      });
      setDetail(res);
      setEditing(false);
      setToast({ type: 'ok', msg: 'Customer details updated' });
      onChanged();
    } catch (err: any) {
      setToast({ type: 'err', msg: err?.message || 'Update failed' });
    } finally {
      setSaving(false);
    }
  };

  const handleResetPassword = async () => {
    try {
      const res = await adminApi.resetHubCustomerPassword(token, customerId);
      setTempPwd(res.temporary_password);
      setCopiedPwd(false);
      setTab('profile');
    } catch (err: any) {
      setToast({ type: 'err', msg: err?.message || 'Password reset failed' });
    }
  };

  const handleArchive = async () => {
    try {
      await adminApi.archiveHubCustomer(token, customerId);
      setToast({ type: 'ok', msg: 'Customer archived' });
      onChanged();
      onClose();
    } catch (err: any) {
      setToast({ type: 'err', msg: err?.message || 'Cannot archive customer' });
    }
  };

  const c = detail?.customer;
  const ordSum = detail?.order_summary;
  const dueBr = detail?.due_breakdown;
  const archiveBlockedReason =
    (dueBr?.pending_due ?? 0) > 0
      ? `Cannot archive while ${fmtInr(dueBr.pending_due)} due is pending`
      : (ordSum?.pending_count ?? 0) > 0
      ? `Cannot archive with ${ordSum.pending_count} active order(s)`
      : null;

  return (
    <ModalCard
      open={true}
      onClose={onClose}
      size="lg"
      icon={<Users size={18} />}
      title={c?.shop_name || 'Customer Profile'}
      codeBadge={
        c && (
          <button
            type="button"
            onClick={() => {
              navigator.clipboard.writeText(c.customer_code);
              setCopiedCode(true);
              setTimeout(() => setCopiedCode(false), 1500);
            }}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
              background: 'var(--pos-bg)',
              border: '1px solid var(--pos-border)',
              borderRadius: 6,
              padding: '2px 7px',
              fontSize: 11.5,
              fontWeight: 700,
              cursor: 'pointer',
            }}
          >
            <code>{c.customer_code}</code>
            {copiedCode ? <Check size={11} /> : <Copy size={11} />}
          </button>
        )
      }
      statusPill={
        c && (
          <span className={`pill ${dueBr?.pending_due > 0 ? 'badge-due' : c.is_active ? 'badge-active' : 'badge-preparing'}`}>
            {dueBr?.pending_due > 0 ? 'Due Outstanding' : c.is_active ? 'Active' : 'Inactive'}
          </span>
        )
      }
      subtitle={c ? `${c.godown_name} (${c.godown_code}) · ${c.owner_name}` : undefined}
      isDirty={editing}
      footerLeft={
        c && !c.is_archived ? (
          <button
            type="button"
            className="btn btn-danger"
            disabled={Boolean(archiveBlockedReason)}
            title={archiveBlockedReason || 'Archive this customer'}
            style={{ opacity: archiveBlockedReason ? 0.48 : 1, cursor: archiveBlockedReason ? 'not-allowed' : 'pointer' }}
            onClick={handleArchive}
          >
            <Archive size={14} /> Archive Customer
          </button>
        ) : undefined
      }
      footerRight={
        c && (
          <>
            <button type="button" className="btn btn-outline" onClick={() => { onClose(); onNavigateCreateOrder(customerId); }}>
              <ShoppingCart size={14} /> Create Order
            </button>
            <button type="button" className="btn btn-outline" onClick={handleResetPassword}>
              <KeyRound size={14} /> Reset Password
            </button>
            <button type="button" className="btn btn-primary" onClick={onClose}>Close</button>
          </>
        )
      }
    >
      {toast && (
        <div className={`pill ${toast.type === 'err' ? 'badge-due' : 'badge-active'}`} style={{ display: 'block', padding: '10px 12px', borderRadius: 10 }}>
          {toast.msg}
        </div>
      )}

      {loading || !c ? (
        <div style={{ padding: 32, textAlign: 'center', color: 'var(--pos-muted)' }}>Loading customer profile...</div>
      ) : (
        <>
          {/* 4 Top KPI Cards — hide → on active tab */}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(175px, 1fr))', gap: 10 }}>
            <button
              type="button"
              onClick={() => setTab('orders')}
              className="card"
              style={{
                padding: '12px 14px',
                textAlign: 'left',
                cursor: 'pointer',
                borderColor: tab === 'orders' ? '#1A2E40' : undefined,
                minWidth: 0,
              }}
            >
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--pos-muted)' }}>TOTAL ORDERS</div>
              <div style={{ fontSize: 18, fontWeight: 800, color: '#1A2E40', marginTop: 3 }}>
                {ordSum.total_orders} Orders{tab !== 'orders' ? ' →' : ''}
              </div>
            </button>

            <div className="card" style={{ padding: '12px 14px', minWidth: 0 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--pos-muted)' }}>LIFETIME VOLUME</div>
              <div style={{ fontSize: 18, fontWeight: 800, marginTop: 3, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                {fmtInr(ordSum.lifetime_volume)}
              </div>
            </div>

            <div className="card" style={{ padding: '12px 14px', minWidth: 0 }}>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--pos-muted)' }}>CREDIT LIMIT</div>
              <div style={{ fontSize: 18, fontWeight: 800, marginTop: 3, fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                {fmtInr(c.credit_limit)}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setTab('dues')}
              className="card"
              style={{
                padding: '12px 14px',
                textAlign: 'left',
                cursor: 'pointer',
                borderColor: tab === 'dues' ? '#1A2E40' : dueBr.pending_due > 0 ? '#F2CBC4' : undefined,
                minWidth: 0,
              }}
            >
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--pos-muted)' }}>PENDING DUE</div>
              <div style={{ fontSize: 18, fontWeight: 800, marginTop: 3, color: dueBr.pending_due > 0 ? '#B44332' : '#2D6A3E', fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                {fmtInr(dueBr.pending_due)}{tab !== 'dues' ? ' →' : ''}
              </div>
            </button>
          </div>

          {/* 3 Tabs */}
          <div style={{ display: 'inline-flex', background: '#F3EDE4', border: '1px solid #DFD6C8', borderRadius: 10, padding: 3, gap: 4, justifySelf: 'start' }}>
            {[
              { id: 'profile', label: 'Profile' },
              { id: 'orders', label: `Order History (${ordSum.total_orders})` },
              { id: 'dues', label: 'Due & Payments' },
            ].map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as any)}
                style={{
                  padding: '6px 13px',
                  borderRadius: 8,
                  border: 'none',
                  cursor: 'pointer',
                  fontSize: 12.5,
                  fontWeight: 700,
                  background: tab === t.id ? '#1A2E40' : 'transparent',
                  color: tab === t.id ? '#FFFFFF' : '#3A322A',
                }}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* TAB 1: PROFILE */}
          {tab === 'profile' && (
            <div style={{ display: 'grid', gap: 12 }}>
              {editing ? (
                <form onSubmit={handleSaveEdit} className="card" style={{ padding: 14, display: 'grid', gap: 10 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                    <strong>Edit Customer Details</strong>
                    <button type="button" className="btn btn-outline" onClick={() => setEditing(false)}>Cancel</button>
                  </div>
                  <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 10 }}>
                    <div>
                      <label style={{ fontSize: 11.5, fontWeight: 700 }}>Shop Name *</label>
                      <input className="input" style={{ width: '100%' }} value={editForm.shop_name} onChange={(e) => setEditForm({ ...editForm, shop_name: e.target.value })} required />
                    </div>
                    <div>
                      <label style={{ fontSize: 11.5, fontWeight: 700 }}>Owner Name *</label>
                      <input className="input" style={{ width: '100%' }} value={editForm.owner_name} onChange={(e) => setEditForm({ ...editForm, owner_name: e.target.value })} required />
                    </div>
                    <div>
                      <label style={{ fontSize: 11.5, fontWeight: 700 }}>Mobile Number *</label>
                      <input className="input" style={{ width: '100%' }} value={editForm.phone} onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })} required />
                    </div>
                    <div>
                      <label style={{ fontSize: 11.5, fontWeight: 700 }}>Account Type</label>
                      <select className="select" style={{ width: '100%' }} value={editForm.account_type} onChange={(e) => setEditForm({ ...editForm, account_type: e.target.value })}>
                        <option value="REGULAR_B2B">Regular B2B</option>
                        <option value="CREDIT_B2B">Credit B2B</option>
                        <option value="WALKIN_CASH">Walk-In Cash</option>
                        <option value="HORECA">HoReCa</option>
                      </select>
                    </div>
                    <div>
                      <label style={{ fontSize: 11.5, fontWeight: 700 }}>GSTIN</label>
                      <input className="input" style={{ width: '100%' }} value={editForm.gstin} onChange={(e) => setEditForm({ ...editForm, gstin: e.target.value.toUpperCase() })} />
                    </div>
                    <div>
                      <label style={{ fontSize: 11.5, fontWeight: 700 }}>Zone / Route</label>
                      <select className="select" style={{ width: '100%' }} value={editForm.zone_route_id} onChange={(e) => setEditForm({ ...editForm, zone_route_id: e.target.value })}>
                        <option value="">None</option>
                        {zones.map((z) => <option key={z.id} value={z.id}>{z.area_name} ({z.pincode})</option>)}
                      </select>
                    </div>
                    <div>
                      <label style={{ fontSize: 11.5, fontWeight: 700 }}>Credit Limit (₹)</label>
                      <input className="input" type="number" min="0" style={{ width: '100%' }} value={editForm.credit_limit} onChange={(e) => setEditForm({ ...editForm, credit_limit: e.target.value })} />
                    </div>
                    <div>
                      <label style={{ fontSize: 11.5, fontWeight: 700 }}>Pincode</label>
                      <input className="input" maxLength={6} style={{ width: '100%' }} value={editForm.pincode} onChange={(e) => setEditForm({ ...editForm, pincode: e.target.value })} />
                    </div>
                  </div>
                  <div>
                    <label style={{ fontSize: 11.5, fontWeight: 700 }}>Full Delivery Address</label>
                    <input className="input" style={{ width: '100%' }} value={editForm.address} onChange={(e) => setEditForm({ ...editForm, address: e.target.value })} />
                  </div>
                  <button type="submit" className="btn btn-primary" style={{ justifySelf: 'start' }} disabled={saving}>
                    {saving ? 'Saving...' : 'Save Changes'}
                  </button>
                </form>
              ) : (
                <>
                  <div className="card" style={{ padding: 14, display: 'grid', gap: 8 }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                      <strong style={{ fontSize: 13 }}>Customer Information</strong>
                      <button type="button" className="btn btn-outline" style={{ fontSize: 12, padding: '4px 10px' }} onClick={() => setEditing(true)}>
                        <Edit3 size={13} /> Edit Details
                      </button>
                    </div>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 8, fontSize: 12.5 }}>
                      <div style={{ minWidth: 0 }}><span style={{ color: 'var(--pos-muted)' }}>Code:</span> <strong>{c.customer_code}</strong></div>
                      <div style={{ minWidth: 0 }}><span style={{ color: 'var(--pos-muted)' }}>Shop Name:</span> <strong>{c.shop_name}</strong></div>
                      <div style={{ minWidth: 0 }}><span style={{ color: 'var(--pos-muted)' }}>Owner:</span> <strong>{c.owner_name}</strong></div>
                      <div style={{ minWidth: 0 }}>
                        <span style={{ color: 'var(--pos-muted)' }}>Phone:</span> <strong>{c.phone}</strong>
                        {c.phone_invalid && <span style={{ color: '#9A5D08', marginLeft: 6 }} title="Invalid mobile format — please edit">⚠ Invalid</span>}
                      </div>
                      <div style={{ minWidth: 0 }}><span style={{ color: 'var(--pos-muted)' }}>Email:</span> <strong>{c.email || '—'}</strong></div>
                      <div style={{ minWidth: 0 }}><span style={{ color: 'var(--pos-muted)' }}>GSTIN:</span> <strong>{c.gstin || '—'}</strong></div>
                      <div style={{ minWidth: 0 }}><span style={{ color: 'var(--pos-muted)' }}>Address:</span> <strong>{c.address || '—'}</strong></div>
                      <div style={{ minWidth: 0 }}><span style={{ color: 'var(--pos-muted)' }}>Pincode:</span> <strong>{c.pincode || '—'}</strong></div>
                    </div>
                  </div>

                  <div className="card" style={{ padding: 14, display: 'grid', gap: 8 }}>
                    <strong style={{ fontSize: 13 }}>Trade &amp; Order Information</strong>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 8, fontSize: 12.5 }}>
                      <div><span style={{ color: 'var(--pos-muted)' }}>Account Type:</span> <strong>{ACCOUNT_TYPE_LABELS[c.account_type] || c.account_type}</strong></div>
                      <div>
                        <span style={{ color: 'var(--pos-muted)' }}>Total Orders:</span>{' '}
                        <button
                          type="button"
                          onClick={() => setTab('orders')}
                          style={{ background: 'none', border: 'none', padding: 0, color: '#1A2E40', fontWeight: 800, textDecoration: 'underline', cursor: 'pointer' }}
                        >
                          {ordSum.total_orders} Orders →
                        </button>
                      </div>
                      <div><span style={{ color: 'var(--pos-muted)' }}>Last Order Date:</span> <strong>{fmtDateIn(ordSum.last_order_at)}</strong></div>
                      <div><span style={{ color: 'var(--pos-muted)' }}>Assigned Godown:</span> <strong>{c.godown_name} ({c.godown_code})</strong></div>
                      <div><span style={{ color: 'var(--pos-muted)' }}>Delivery Zone:</span> <strong>{c.zone_route_name || '—'}</strong></div>
                      <div><span style={{ color: 'var(--pos-muted)' }}>Lifetime Volume:</span> <strong style={{ whiteSpace: 'nowrap' }}>{fmtInr(ordSum.lifetime_volume)}</strong></div>
                    </div>
                  </div>

                  <div className="card" style={{ padding: 14, display: 'grid', gap: 8 }}>
                    <strong style={{ fontSize: 13 }}>Financial &amp; Due Status</strong>
                    <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 8, fontSize: 12.5 }}>
                      <div>
                        <span style={{ color: 'var(--pos-muted)' }}>Pending Due / Outstanding:</span>{' '}
                        <strong style={{ color: dueBr.pending_due > 0 ? '#B44332' : '#2D6A3E', whiteSpace: 'nowrap' }}>{fmtInr(dueBr.pending_due)}</strong>
                        {dueBr.opening_balance > 0 && (
                          <div style={{ fontSize: 11.5, color: 'var(--pos-muted)', marginTop: 2 }}>
                            Includes {fmtInr(dueBr.opening_balance)} opening balance
                          </div>
                        )}
                      </div>
                      <div>
                        <span style={{ color: 'var(--pos-muted)' }}>Last Payment:</span>{' '}
                        <strong>{dueBr.last_payment_at ? `${fmtInr(dueBr.last_payment_amount)} (${fmtDateIn(dueBr.last_payment_at)})` : '—'}</strong>
                      </div>
                      <div>
                        <span style={{ color: 'var(--pos-muted)' }}>Account Status:</span>{' '}
                        <strong>{dueBr.pending_due > 0 ? 'Due Outstanding' : 'Good Standing'}</strong>
                      </div>
                    </div>
                  </div>

                  {tempPwd && (
                    <div style={{ padding: 14, borderRadius: 10, background: '#FEF7E7', border: '1px solid #F3D8A0', display: 'grid', gap: 8 }}>
                      <strong style={{ fontSize: 13, color: '#9A5D08' }}>New One-Time Temporary Password</strong>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <code style={{ fontSize: 15, fontWeight: 800, padding: '5px 10px', background: '#FFFFFF', borderRadius: 6 }}>{tempPwd}</code>
                        <button
                          type="button"
                          className="btn btn-outline"
                          onClick={() => {
                            navigator.clipboard.writeText(tempPwd);
                            setCopiedPwd(true);
                          }}
                        >
                          {copiedPwd ? <><Check size={13} /> Copied</> : <><Copy size={13} /> Copy</>}
                        </button>
                      </div>
                      <div style={{ fontSize: 11.5, color: '#9A5D08' }}>Shown once only. Prior customer sessions have been revoked.</div>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* TAB 2: ORDER HISTORY */}
          {tab === 'orders' && (
            <div style={{ display: 'grid', gap: 12 }}>
              {ordersData?.summary && (
                <div style={{ display: 'flex', gap: 14, flexWrap: 'wrap', fontSize: 12.5 }}>
                  <span>Total: <strong>{ordersData.summary.total_orders}</strong></span>
                  <span>Delivered: <strong>{ordersData.summary.delivered_count}</strong></span>
                  <span>In Progress: <strong>{ordersData.summary.in_progress_count}</strong></span>
                  <span>Cancelled: <strong>{ordersData.summary.cancelled_count}</strong></span>
                  <span>Lifetime Value: <strong style={{ whiteSpace: 'nowrap' }}>{fmtInr(ordersData.summary.lifetime_value)}</strong></span>
                </div>
              )}

              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <input className="input" style={{ flex: '1 1 180px' }} placeholder="Search Order No..." value={ordersSearch} onChange={(e) => setOrdersSearch(e.target.value)} />
                {['all', 'pending', 'dispatched', 'delivered', 'cancelled'].map((st) => (
                  <button
                    key={st}
                    type="button"
                    onClick={() => { setOrdersStatus(st); setOrdersPage(1); }}
                    style={{
                      padding: '5px 10px',
                      borderRadius: 999,
                      fontSize: 11.5,
                      fontWeight: 700,
                      border: ordersStatus === st ? '1px solid #1A2E40' : '1px solid var(--pos-border)',
                      background: ordersStatus === st ? '#1A2E40' : 'var(--pos-surface)',
                      color: ordersStatus === st ? '#FFFFFF' : 'var(--pos-charcoal)',
                      cursor: 'pointer',
                    }}
                  >
                    {st.charAt(0).toUpperCase() + st.slice(1)}
                  </button>
                ))}
              </div>

              {ordersData && ordersData.items.length === 0 ? (
                <div className="card" style={{ padding: 24, textAlign: 'center', display: 'grid', gap: 10, justifyItems: 'center' }}>
                  <div style={{ fontWeight: 700 }}>No orders placed yet</div>
                  {(ordersData.summary?.opening_due_non_order ?? 0) > 0 && (
                    <button
                      type="button"
                      onClick={() => setTab('dues')}
                      className="pill badge-preparing"
                      style={{ padding: '8px 12px', cursor: 'pointer', border: '1px solid #F3D8A0' }}
                    >
                      This customer has {fmtInr(ordersData.summary.opening_due_non_order)} in non-order/opening dues — View Due &amp; Payments →
                    </button>
                  )}
                  <button type="button" className="btn btn-primary" onClick={() => { onClose(); onNavigateCreateOrder(customerId); }}>
                    <Plus size={14} /> Create Order
                  </button>
                </div>
              ) : (
                <div className="table-card">
                  <div className="table-scroll" style={{ maxHeight: 340 }}>
                    <table className="inv-table">
                      <thead>
                        <tr>
                          <th>ORDER NO.</th>
                          <th>DATE</th>
                          <th>ITEMS</th>
                          <th style={{ textAlign: 'right' }}>AMOUNT</th>
                          <th>PAYMENT / DUE</th>
                          <th>STATUS</th>
                          <th style={{ textAlign: 'right' }}>ACTION</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(ordersData?.items || []).map((o) => {
                          const dt = fmtDateTwoLine(o.created_at);
                          return (
                            <tr key={o.order_id}>
                              <td><strong>{o.order_no}</strong></td>
                              <td style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                                <div>{dt.date}</div>
                                {dt.time && <div style={{ fontSize: 11, color: 'var(--pos-muted)' }}>{dt.time}</div>}
                              </td>
                              <td style={{ fontSize: 12 }}>{o.item_count} SKUs · {o.total_units_label}</td>
                              <td style={{ textAlign: 'right', fontWeight: 700, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>{fmtInr(o.total_amount)}</td>
                              <td style={{ fontSize: 12 }}>
                                <span className={`pill ${o.payment_status === 'Paid' ? 'badge-active' : 'badge-due'}`}>
                                  {o.payment_status}
                                </span>
                                {o.due_amount > 0 && <div style={{ color: '#B44332', fontWeight: 700, whiteSpace: 'nowrap' }}>{fmtInr(o.due_amount)} due</div>}
                              </td>
                              <td><span className="pill">{o.status.replace(/_/g, ' ')}</span></td>
                              <td style={{ textAlign: 'right' }}>
                                <button type="button" className="btn btn-outline" style={{ fontSize: 11.5, padding: '4px 8px' }} onClick={() => { onClose(); onNavigateCreateOrder(customerId); }}>
                                  <RefreshCw size={12} /> Reorder
                                </button>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  {ordersData && (
                    <div className="table-card-footer">
                      <span>Page {ordersData.pagination.page} of {ordersData.pagination.total_pages}</span>
                      <div style={{ display: 'flex', gap: 6 }}>
                        <button type="button" className="btn btn-outline" disabled={ordersPage <= 1} onClick={() => setOrdersPage((p) => p - 1)}>« Prev</button>
                        <button type="button" className="btn btn-outline" disabled={ordersPage >= ordersData.pagination.total_pages} onClick={() => setOrdersPage((p) => p + 1)}>Next »</button>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* TAB 3: DUE & PAYMENTS (5 clean columns + flush-right Record Payment) */}
          {tab === 'dues' && (
            <div style={{ display: 'grid', gap: 12 }}>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))', gap: 8 }}>
                <div className="card" style={{ padding: 10 }}>
                  <div style={{ fontSize: 11, color: 'var(--pos-muted)' }}>OPENING BALANCE</div>
                  <strong style={{ whiteSpace: 'nowrap' }}>{fmtInr(duesData?.due_breakdown?.opening_balance ?? dueBr.opening_balance)}</strong>
                </div>
                <div className="card" style={{ padding: 10 }}>
                  <div style={{ fontSize: 11, color: 'var(--pos-muted)' }}>ORDER DUES</div>
                  <strong style={{ whiteSpace: 'nowrap' }}>{fmtInr(duesData?.due_breakdown?.order_dues ?? dueBr.order_dues)}</strong>
                </div>
                <div className="card" style={{ padding: 10 }}>
                  <div style={{ fontSize: 11, color: 'var(--pos-muted)' }}>PAYMENTS RECEIVED</div>
                  <strong style={{ color: '#2D6A3E', whiteSpace: 'nowrap' }}>{fmtInr(duesData?.due_breakdown?.payments_received ?? dueBr.payments_received)}</strong>
                </div>
                <div className="card" style={{ padding: 10 }}>
                  <div style={{ fontSize: 11, color: 'var(--pos-muted)' }}>NET PENDING DUE</div>
                  <strong style={{ color: '#B44332', whiteSpace: 'nowrap' }}>{fmtInr(duesData?.due_breakdown?.pending_due ?? dueBr.pending_due)}</strong>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 10 }}>
                <strong style={{ fontSize: 13.5 }}>Due Statement</strong>
                <button type="button" className="btn btn-primary" onClick={() => { onClose(); onNavigateDueCollections(customerId); }}>
                  <Wallet size={14} /> Record Payment
                </button>
              </div>

              <div className="table-card">
                <div className="table-scroll" style={{ maxHeight: 340 }}>
                  <table className="inv-table">
                    <thead>
                      <tr>
                        <th>DATE &amp; BY</th>
                        <th>ENTRY</th>
                        <th>NOTE</th>
                        <th style={{ textAlign: 'right' }}>AMOUNT</th>
                        <th style={{ textAlign: 'right' }}>BALANCE</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(duesData?.items || []).map((row) => {
                        const dt = fmtDateTwoLine(row.created_at);
                        const cleanNote = row.ref_id ? String(row.note || '').replace(row.ref_id, '').trim() : row.note;
                        return (
                          <tr key={row.id}>
                            <td style={{ fontSize: 12, whiteSpace: 'nowrap' }}>
                              <div style={{ fontWeight: 600 }}>{dt.date}</div>
                              <div style={{ fontSize: 11, color: 'var(--pos-muted)' }}>{row.created_by_name}</div>
                            </td>
                            <td>
                              <span className={`pill ${row.entry_type === 'PAYMENT_RECEIVED' ? 'badge-active' : 'badge-preparing'}`}>
                                {ENTRY_LABELS[row.entry_type] || row.entry_type}
                              </span>
                              {row.ref_id && (
                                <div style={{ fontSize: 11.5, fontWeight: 700, color: '#4B6B88', marginTop: 3 }}>
                                  {row.ref_id}
                                </div>
                              )}
                            </td>
                            <td style={{ fontSize: 12, color: 'var(--pos-muted)' }}>{cleanNote || row.note}</td>
                            <td style={{ textAlign: 'right', fontWeight: 700, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums', color: row.amount_signed > 0 ? '#B44332' : '#2D6A3E' }}>
                              {fmtSignedInr(row.amount_signed)}
                            </td>
                            <td style={{ textAlign: 'right', fontWeight: 700, whiteSpace: 'nowrap', fontVariantNumeric: 'tabular-nums' }}>
                              {fmtInr(row.running_balance)}
                            </td>
                          </tr>
                        );
                      })}
                      {(!duesData || duesData.items.length === 0) && (
                        <tr>
                          <td colSpan={5} style={{ textAlign: 'center', padding: 24, color: 'var(--pos-muted)' }}>
                            No due entries recorded.
                          </td>
                        </tr>
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </ModalCard>
  );
}
