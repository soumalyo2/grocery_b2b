import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlertTriangle,
  Archive,
  ArchiveRestore,
  ChevronDown,
  Edit3,
  FileSpreadsheet,
  KeyRound,
  MoreHorizontal,
  Plus,
  RotateCcw,
  Search,
  ShoppingCart,
  Upload,
  UserCheck,
  Users,
  UserX,
  Wallet,
  X,
} from 'lucide-react';
import { adminApi } from '../services/api';
import { CustomerAddDrawer } from '../components/CustomerAddDrawer';
import { CustomerProfileDrawer } from '../components/CustomerProfileDrawer';
import { ModalCard } from '../components/ModalCard';

interface Props {
  token: string;
  location: { id: string; name: string; code: string } | null;
  refreshSignal: number;
  onNavigateCreateOrder: (customerId: string) => void;
  onNavigateDueCollections: (customerId: string) => void;
}

function fmtInr(val: number | undefined | null) {
  return `₹${Number(val ?? 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function formatTwoLineIst(raw?: string | null): { date: string; time: string } | null {
  if (!raw) return null;
  const norm = raw.includes('T') ? (raw.endsWith('Z') ? raw : `${raw}Z`) : `${raw.replace(' ', 'T')}Z`;
  const d = new Date(norm);
  if (Number.isNaN(d.getTime())) return null;
  const date = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d);
  const time = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(d);
  return { date, time };
}

export function CustomersPage({
  token,
  location,
  refreshSignal,
  onNavigateCreateOrder,
  onNavigateDueCollections,
}: Props) {
  const [items, setItems] = useState<any[]>([]);
  const [zones, setZones] = useState<any[]>([]);
  const [kpis, setKpis] = useState({
    total_customers: 0,
    active_count: 0,
    inactive_count: 0,
    due_customer_count: 0,
    total_pending_due: 0,
  });
  const [pagination, setPagination] = useState({ page: 1, limit: 15, total: 0, total_pages: 1 });
  const [loading, setLoading] = useState(true);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState<'all' | 'active' | 'due' | 'inactive' | 'archived'>('all');
  const [zoneFilter, setZoneFilter] = useState('');
  const [sortBy, setSortBy] = useState<'recent_order' | 'highest_due' | 'highest_volume' | 'name'>('recent_order');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(15);

  const [showAddDrawer, setShowAddDrawer] = useState(false);
  const [profileDrawer, setProfileDrawer] = useState<{ customerId: string; tab: 'profile' | 'orders' | 'dues' } | null>(null);
  const [exportOpen, setExportOpen] = useState(false);
  const [rowMenu, setRowMenu] = useState<{ item: any; top: number; left: number } | null>(null);
  const [tempPwdModal, setTempPwdModal] = useState<{ shopName: string; pwd: string } | null>(null);
  const [toast, setToast] = useState<{ type: 'ok' | 'err'; msg: string } | null>(null);

  const exportRef = useRef<HTMLDivElement>(null);

  const showToast = useCallback((msg: string, type: 'ok' | 'err' = 'ok') => setToast({ type, msg }), []);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(t);
  }, [toast]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setExportOpen(false);
        setRowMenu(null);
      }
    };
    const onClick = (e: MouseEvent) => {
      if (exportRef.current && !exportRef.current.contains(e.target as Node)) setExportOpen(false);
      const t = e.target as HTMLElement;
      if (!t.closest('[data-cust-menu="true"]') && !t.closest('[data-cust-menu-btn="true"]')) {
        setRowMenu(null);
      }
    };
    const onScroll = () => setRowMenu(null);
    window.addEventListener('keydown', onKey);
    window.addEventListener('mousedown', onClick);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('mousedown', onClick);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, []);

  useEffect(() => {
    setPage(1);
  }, [search, statusFilter, zoneFilter, sortBy, pageSize, location?.id]);

  const loadZones = useCallback(async () => {
    try {
      const res = await adminApi.getHubZones(token);
      setZones(res.zones || []);
    } catch {
      // ignore
    }
  }, [token]);

  const loadCustomers = useCallback(async () => {
    setLoading(true);
    try {
      const res = await adminApi.getHubCustomers(token, {
        page,
        limit: pageSize,
        search: search.trim() || undefined,
        status: statusFilter,
        zoneRouteId: zoneFilter || undefined,
        sort: sortBy,
        order: sortBy === 'name' ? 'asc' : 'desc',
      });
      setItems(res.items || []);
      setPagination(res.pagination || { page: 1, limit: pageSize, total: 0, total_pages: 1 });
      if (res.kpis) setKpis(res.kpis);
    } catch (e: any) {
      showToast(e?.message || 'Failed to load hub customers', 'err');
    } finally {
      setLoading(false);
    }
  }, [token, page, pageSize, search, statusFilter, zoneFilter, sortBy, showToast]);

  useEffect(() => {
    void loadZones();
  }, [loadZones, refreshSignal]);

  useEffect(() => {
    void loadCustomers();
  }, [loadCustomers, refreshSignal]);

  const openRowMenu = (e: React.MouseEvent<HTMLButtonElement>, item: any) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    const menuHeight = 290;
    const openUp = window.innerHeight - rect.bottom < menuHeight + 16;
    const top = openUp ? Math.max(12, rect.top - menuHeight - 6) : rect.bottom + 6;
    const left = Math.max(12, rect.right - 210);
    setRowMenu((prev) => (prev?.item?.customer_id === item.customer_id ? null : { item, top, left }));
  };

  const pageNumbers = useMemo(() => {
    const pages: number[] = [];
    const totalPages = pagination.total_pages || 1;
    const start = Math.max(1, page - 2);
    const end = Math.min(totalPages, start + 4);
    const adjStart = Math.max(1, end - 4);
    for (let p = adjStart; p <= end; p++) pages.push(p);
    return pages;
  }, [page, pagination.total_pages]);

  const startRow = pagination.total === 0 ? 0 : (pagination.page - 1) * pagination.limit + 1;
  const endRow = Math.min(pagination.total, pagination.page * pagination.limit);
  const hasFilters = Boolean(search.trim() || statusFilter !== 'all' || zoneFilter);

  return (
    <div className="stack" style={{ gap: 14 }}>
      {toast && (
        <div
          style={{
            position: 'fixed',
            bottom: 20,
            right: 20,
            zIndex: 1200,
            background: toast.type === 'err' ? '#B44332' : '#1A2E40',
            color: '#FFFFFF',
            padding: '10px 16px',
            borderRadius: 10,
            fontSize: 13,
            fontWeight: 600,
          }}
        >
          {toast.msg}
        </div>
      )}

      {/* Header & Top Actions */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ width: 38, height: 38, borderRadius: 10, background: '#1A2E40', color: '#FFFFFF', display: 'grid', placeItems: 'center' }}>
            <Users size={18} />
          </div>
          <div>
            <h2 style={{ margin: 0, fontSize: 19, fontWeight: 800 }}>Hub Customers</h2>
            <div style={{ fontSize: 12.5, color: 'var(--pos-muted)' }}>
              Create and manage registered B2B customers, order history, and account dues.
            </div>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setShowAddDrawer(true)}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 6, background: '#1A2E40', color: '#FFFFFF' }}
          >
            <Plus size={15} /> Add Customer
          </button>

          <div ref={exportRef} style={{ position: 'relative' }}>
            <button
              type="button"
              className="btn btn-outline"
              onClick={() => setExportOpen((v) => !v)}
              style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
            >
              <Upload size={14} /> Export <ChevronDown size={13} />
            </button>
            {exportOpen && (
              <div
                style={{
                  position: 'absolute',
                  right: 0,
                  top: 'calc(100% + 6px)',
                  width: 190,
                  background: 'var(--pos-surface)',
                  border: '1px solid var(--pos-border)',
                  borderRadius: 10,
                  boxShadow: '0 10px 28px rgba(26,46,64,0.16)',
                  zIndex: 50,
                  padding: 6,
                }}
              >
                <button
                  type="button"
                  className="btn-menu-item"
                  onClick={() => {
                    setExportOpen(false);
                    void adminApi.downloadCustomersExport(token, 'xlsx', { search, status: statusFilter, zoneRouteId: zoneFilter });
                  }}
                >
                  <FileSpreadsheet size={14} /> Export Excel (.xlsx)
                </button>
                <button
                  type="button"
                  className="btn-menu-item"
                  onClick={() => {
                    setExportOpen(false);
                    void adminApi.downloadCustomersExport(token, 'csv', { search, status: statusFilter, zoneRouteId: zoneFilter });
                  }}
                >
                  <Upload size={14} /> Export CSV (.csv)
                </button>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* 4 Compact KPI Cards */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))', gap: 12 }}>
        <div className="card" style={{ padding: '14px 16px' }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--pos-muted)' }}>TOTAL CUSTOMERS</div>
          <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4, fontVariantNumeric: 'tabular-nums' }}>{kpis.total_customers}</div>
        </div>
        <div className="card" style={{ padding: '14px 16px' }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--pos-muted)' }}>ACTIVE / INACTIVE</div>
          <div style={{ fontSize: 16, fontWeight: 800, marginTop: 6, fontVariantNumeric: 'tabular-nums' }}>
            <span style={{ color: '#2D6A3E' }}>{kpis.active_count} Active</span> · <span style={{ color: 'var(--pos-muted)' }}>{kpis.inactive_count} Inactive</span>
          </div>
        </div>
        <button
          type="button"
          onClick={() => setStatusFilter((s) => (s === 'due' ? 'all' : 'due'))}
          className="card"
          style={{ padding: '14px 16px', textAlign: 'left', cursor: 'pointer', borderLeft: '4px solid #C89241' }}
        >
          <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--pos-muted)' }}>CUSTOMERS WITH DUES</div>
          <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4, color: '#9A5D08', fontVariantNumeric: 'tabular-nums' }}>
            {kpis.due_customer_count}
          </div>
        </button>
        <div className="card" style={{ padding: '14px 16px', borderLeft: '4px solid #B44332' }}>
          <div style={{ fontSize: 11.5, fontWeight: 700, color: 'var(--pos-muted)' }}>TOTAL PENDING DUES</div>
          <div style={{ fontSize: 22, fontWeight: 800, marginTop: 4, color: '#B44332', fontVariantNumeric: 'tabular-nums' }}>
            {fmtInr(kpis.total_pending_due)}
          </div>
        </div>
      </div>

      {/* Search, Filter & Sort Bar */}
      <div className="card" style={{ padding: '10px 14px', display: 'flex', flexWrap: 'wrap', gap: 10, alignItems: 'center' }}>
        <div style={{ position: 'relative', flex: '1 1 240px', minWidth: 200 }}>
          <Search size={14} style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: 'var(--pos-muted)' }} />
          <input
            className="input"
            style={{ width: '100%', paddingLeft: 32 }}
            placeholder="Search shop, owner, phone, code, or GSTIN..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>

        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {(
            [
              { id: 'all', label: 'All' },
              { id: 'active', label: 'Active' },
              { id: 'due', label: 'Due Outstanding' },
              { id: 'inactive', label: 'Inactive' },
              { id: 'archived', label: 'Archived' },
            ] as const
          ).map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setStatusFilter(p.id)}
              style={{
                padding: '6px 11px',
                borderRadius: 999,
                fontSize: 12,
                fontWeight: 700,
                border: statusFilter === p.id ? '1px solid #1A2E40' : '1px solid var(--pos-border)',
                background: statusFilter === p.id ? '#1A2E40' : 'var(--pos-surface)',
                color: statusFilter === p.id ? '#FFFFFF' : 'var(--pos-charcoal)',
                cursor: 'pointer',
              }}
            >
              {p.label}
            </button>
          ))}
        </div>

        <select className="select" value={zoneFilter} onChange={(e) => setZoneFilter(e.target.value)}>
          <option value="">All Zones</option>
          {zones.map((z) => (
            <option key={z.id} value={z.id}>{z.area_name}</option>
          ))}
        </select>

        <select className="select" value={sortBy} onChange={(e) => setSortBy(e.target.value as any)}>
          <option value="recent_order">Sort: Recent Order</option>
          <option value="highest_due">Sort: Highest Due</option>
          <option value="highest_volume">Sort: Highest Volume</option>
          <option value="name">Sort: Shop Name A–Z</option>
        </select>

        {hasFilters && (
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setStatusFilter('all');
              setZoneFilter('');
            }}
            style={{ display: 'inline-flex', alignItems: 'center', gap: 4, background: 'none', border: 'none', color: '#4B6B88', fontSize: 12, fontWeight: 700, cursor: 'pointer' }}
          >
            <RotateCcw size={13} /> Clear
          </button>
        )}
      </div>

      {/* Registered Hub Customers Table */}
      <div className="table-card">
        <div className="table-scroll">
          <table className="inv-table">
            <thead>
              <tr>
                <th>CODE</th>
                <th>SHOP &amp; CONTACT</th>
                <th>PHONE</th>
                <th>ZONE / ROUTE</th>
                <th>STATUS</th>
                <th style={{ textAlign: 'right' }}>TOTAL ORDERS</th>
                <th style={{ textAlign: 'right' }}>LIFETIME VOLUME</th>
                <th style={{ textAlign: 'right' }}>PENDING DUE</th>
                <th>LAST ORDER</th>
                <th style={{ textAlign: 'right' }}>ACTION</th>
              </tr>
            </thead>
            <tbody>
              {loading && items.length === 0 ? (
                <tr>
                  <td colSpan={10} style={{ textAlign: 'center', padding: 36, color: 'var(--pos-muted)' }}>
                    Loading registered hub customers...
                  </td>
                </tr>
              ) : items.length === 0 ? (
                <tr>
                  <td colSpan={10} style={{ textAlign: 'center', padding: 36, color: 'var(--pos-muted)' }}>
                    No customers match your filters.
                  </td>
                </tr>
              ) : (
                items.map((c) => {
                  const lastOrd = formatTwoLineIst(c.last_order_at);
                  return (
                    <tr key={c.customer_id} style={{ opacity: c.is_archived ? 0.65 : 1 }}>
                      <td>
                        <code style={{ fontSize: 11.5, fontWeight: 700 }}>{c.customer_code}</code>
                      </td>
                      <td>
                        <div style={{ fontWeight: 700 }}>{c.shop_name}</div>
                        <div style={{ fontSize: 12, color: 'var(--pos-muted)' }}>{c.owner_name}</div>
                      </td>
                      <td style={{ fontVariantNumeric: 'tabular-nums', whiteSpace: 'nowrap' }}>
                        <span>{c.phone}</span>
                        {c.phone_invalid && (
                          <span title="Invalid mobile format — please edit" style={{ marginLeft: 5, color: '#9A5D08' }}>
                            <AlertTriangle size={13} style={{ verticalAlign: 'middle' }} />
                          </span>
                        )}
                      </td>
                      <td style={{ fontSize: 12.5 }}>{c.zone_route_name || '—'}</td>
                      <td>
                        <span className={`pill ${c.is_archived ? 'badge-due' : c.pending_due > 0 ? 'badge-preparing' : c.is_active ? 'badge-active' : 'badge-due'}`}>
                          {c.is_archived ? 'Archived' : c.pending_due > 0 ? 'Due' : c.is_active ? 'Active' : 'Inactive'}
                        </span>
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <button
                          type="button"
                          onClick={() => setProfileDrawer({ customerId: c.customer_id, tab: 'orders' })}
                          style={{
                            background: 'none',
                            border: 'none',
                            padding: 0,
                            color: '#1A2E40',
                            fontWeight: 700,
                            fontSize: 12.5,
                            textDecoration: 'underline',
                            cursor: 'pointer',
                            fontVariantNumeric: 'tabular-nums',
                          }}
                        >
                          {c.total_orders} Orders →
                        </button>
                      </td>
                      <td style={{ textAlign: 'right', fontWeight: 700, fontVariantNumeric: 'tabular-nums' }}>
                        {fmtInr(c.lifetime_volume)}
                      </td>
                      <td style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>
                        <button
                          type="button"
                          onClick={() => setProfileDrawer({ customerId: c.customer_id, tab: 'dues' })}
                          style={{
                            background: 'none',
                            border: 'none',
                            padding: 0,
                            cursor: 'pointer',
                            fontWeight: c.pending_due > 0 ? 800 : 500,
                            color: c.pending_due > 0 ? '#B44332' : 'var(--pos-muted)',
                            textDecoration: c.pending_due > 0 ? 'underline' : 'none',
                          }}
                        >
                          {fmtInr(c.pending_due)}
                        </button>
                      </td>
                      <td style={{ whiteSpace: 'nowrap' }}>
                        {lastOrd ? (
                          <div>
                            <div style={{ fontSize: 12.5, fontWeight: 600 }}>{lastOrd.date}</div>
                            <div style={{ fontSize: 11, color: 'var(--pos-muted)' }}>{lastOrd.time}</div>
                          </div>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td style={{ textAlign: 'right' }}>
                        <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                          <button
                            type="button"
                            className="btn btn-outline"
                            style={{ fontSize: 12, padding: '4px 10px' }}
                            onClick={() => setProfileDrawer({ customerId: c.customer_id, tab: 'profile' })}
                          >
                            View
                          </button>
                          <button
                            type="button"
                            data-cust-menu-btn="true"
                            onClick={(e) => openRowMenu(e, c)}
                            style={{ padding: '4px 7px', borderRadius: 7, background: 'var(--pos-surface)', border: '1px solid var(--pos-border)', cursor: 'pointer' }}
                          >
                            <MoreHorizontal size={14} />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="table-card-footer">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
            <span>
              Showing <strong>{startRow}–{endRow}</strong> of <strong>{pagination.total}</strong> customers
            </span>
            <label style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, color: 'var(--pos-muted)' }}>
              Rows per page
              <select
                value={pageSize}
                onChange={(e) => setPageSize(Number(e.target.value))}
                style={{ padding: '4px 28px 4px 8px', borderRadius: 6, border: '1px solid var(--pos-border)', fontSize: 12 }}
              >
                {[10, 15, 25, 50].map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </select>
            </label>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
            <button type="button" className="btn btn-outline" disabled={page <= 1} onClick={() => setPage((p) => p - 1)}>« Prev</button>
            {pageNumbers.map((pn) => (
              <button
                key={pn}
                type="button"
                onClick={() => setPage(pn)}
                style={{
                  minWidth: 30,
                  padding: '5px 8px',
                  borderRadius: 6,
                  border: pn === page ? '1px solid #1A2E40' : '1px solid var(--pos-border)',
                  background: pn === page ? '#1A2E40' : 'var(--pos-surface)',
                  color: pn === page ? '#FFFFFF' : 'var(--pos-charcoal)',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                }}
              >
                {pn}
              </button>
            ))}
            <button type="button" className="btn btn-outline" disabled={page >= pagination.total_pages} onClick={() => setPage((p) => p + 1)}>Next »</button>
          </div>
        </div>
      </div>

      {/* Portal Overflow Row Menu */}
      {rowMenu &&
        createPortal(
          <div
            data-cust-menu="true"
            style={{
              position: 'fixed',
              top: rowMenu.top,
              left: rowMenu.left,
              width: 210,
              background: 'var(--pos-surface, #FFFFFF)',
              border: '1px solid var(--pos-border, #E7E1D8)',
              borderRadius: 10,
              boxShadow: '0 14px 32px rgba(26,46,64,0.2)',
              zIndex: 1150,
              padding: 6,
            }}
          >
            <button type="button" className="btn-menu-item" onClick={() => { const id = rowMenu.item.customer_id; setRowMenu(null); setProfileDrawer({ customerId: id, tab: 'profile' }); }}>
              <Users size={14} /> View Profile
            </button>
            <button type="button" className="btn-menu-item" onClick={() => { const id = rowMenu.item.customer_id; setRowMenu(null); setProfileDrawer({ customerId: id, tab: 'profile' }); }}>
              <Edit3 size={14} /> Edit Customer
            </button>
            <button type="button" className="btn-menu-item" onClick={() => { const id = rowMenu.item.customer_id; setRowMenu(null); onNavigateCreateOrder(id); }}>
              <ShoppingCart size={14} /> Create Order
            </button>
            <button type="button" className="btn-menu-item" onClick={() => { const id = rowMenu.item.customer_id; setRowMenu(null); setProfileDrawer({ customerId: id, tab: 'orders' }); }}>
              <FileSpreadsheet size={14} /> Order History
            </button>
            <button type="button" className="btn-menu-item" onClick={() => { const id = rowMenu.item.customer_id; setRowMenu(null); setProfileDrawer({ customerId: id, tab: 'dues' }); }}>
              <Wallet size={14} /> Due &amp; Payments
            </button>
            <button
              type="button"
              className="btn-menu-item"
              onClick={async () => {
                const target = rowMenu.item;
                setRowMenu(null);
                try {
                  const res = await adminApi.resetHubCustomerPassword(token, target.customer_id);
                  setTempPwdModal({ shopName: target.shop_name, pwd: res.temporary_password });
                } catch (err: any) {
                  showToast(err?.message || 'Reset password failed', 'err');
                }
              }}
            >
              <KeyRound size={14} /> Reset Password
            </button>
            {!rowMenu.item.is_archived ? (
              <>
                <button
                  type="button"
                  className="btn-menu-item"
                  onClick={async () => {
                    const target = rowMenu.item;
                    setRowMenu(null);
                    await adminApi.setHubCustomerStatus(token, target.customer_id, !target.is_active);
                    showToast(`${target.shop_name} is now ${!target.is_active ? 'Active' : 'Inactive'}`);
                    await loadCustomers();
                  }}
                >
                  {rowMenu.item.is_active ? <><UserX size={14} /> Deactivate</> : <><UserCheck size={14} /> Activate</>}
                </button>
                <div style={{ height: 1, background: 'var(--pos-border)', margin: '4px 0' }} />
                <button
                  type="button"
                  className="btn-menu-item"
                  style={{ color: '#B44332' }}
                  onClick={async () => {
                    const target = rowMenu.item;
                    setRowMenu(null);
                    try {
                      await adminApi.archiveHubCustomer(token, target.customer_id);
                      showToast(`Archived ${target.shop_name}`);
                      await loadCustomers();
                    } catch (err: any) {
                      showToast(err?.message || 'Cannot archive customer', 'err');
                    }
                  }}
                >
                  <Archive size={14} /> Archive Customer
                </button>
              </>
            ) : (
              <button
                type="button"
                className="btn-menu-item"
                style={{ color: '#2D6A3E' }}
                onClick={async () => {
                  const target = rowMenu.item;
                  setRowMenu(null);
                  await adminApi.restoreHubCustomer(token, target.customer_id);
                  showToast(`Restored ${target.shop_name}`);
                  await loadCustomers();
                }}
              >
                <ArchiveRestore size={14} /> Restore Customer
              </button>
            )}
          </div>,
          document.body
        )}

      {/* One-Time Temp Password Modal */}
      {tempPwdModal && (
        <ModalCard
          open={true}
          onClose={() => setTempPwdModal(null)}
          size="sm"
          title="One-Time Temporary Password"
          subtitle={`Customer: ${tempPwdModal.shopName}`}
          icon={<KeyRound size={18} />}
          footerRight={
            <>
              <button type="button" className="btn btn-outline" onClick={() => setTempPwdModal(null)}>Close</button>
              <button type="button" className="btn btn-primary" onClick={() => { navigator.clipboard.writeText(tempPwdModal.pwd); showToast('Copied temporary password'); }}>
                Copy Password
              </button>
            </>
          }
        >
          <code style={{ fontSize: 18, fontWeight: 800, padding: '12px 14px', background: 'var(--pos-bg)', border: '1px solid var(--pos-border)', borderRadius: 8, textAlign: 'center' }}>
            {tempPwdModal.pwd}
          </code>
          <div style={{ fontSize: 12.5, color: '#9A5D08' }}>
            This password will not be shown again. Prior customer sessions have been revoked.
          </div>
        </ModalCard>
      )}

      {showAddDrawer && (
        <CustomerAddDrawer
          token={token}
          location={location}
          zones={zones}
          onClose={() => setShowAddDrawer(false)}
          onCreated={() => void loadCustomers()}
          onOpenExistingProfile={(id) => setProfileDrawer({ customerId: id, tab: 'profile' })}
          onCreateFirstOrder={(id) => onNavigateCreateOrder(id)}
        />
      )}

      {profileDrawer && (
        <CustomerProfileDrawer
          token={token}
          customerId={profileDrawer.customerId}
          initialTab={profileDrawer.tab}
          zones={zones}
          onClose={() => setProfileDrawer(null)}
          onChanged={() => void loadCustomers()}
          onNavigateCreateOrder={onNavigateCreateOrder}
          onNavigateDueCollections={onNavigateDueCollections}
        />
      )}
    </div>
  );
}
