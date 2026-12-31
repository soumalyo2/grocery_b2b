import { useCallback, useEffect, useState } from 'react';
import {
  ArrowLeftRight,
  Bell,
  Boxes,
  ChevronDown,
  ChevronRight,
  ClipboardList,
  ClipboardX,
  Globe,
  IdCard,
  LogOut,
  MapPin,
  MessageSquareWarning,
  Monitor,
  Moon,
  Route,
  Search,
  ShieldAlert,
  ShieldCheck,
  Sun,
  Tag,
  Truck,
  UserCog,
  Users,
  AlertTriangle,
  Warehouse,
} from 'lucide-react';
import { API_URL, crmApi } from './services/api';
import { ModalCard } from './components/ModalCard';
import { Breadcrumbs } from './components/Breadcrumbs';
import { ToastViewport, useToastManager } from './components/ToastViewport';
import { BOOKING_STATUS_META, fmtInrPaise, stripNameSuffix } from './utils/formatters';
import { LoginPage } from './pages/LoginPage';
import { GlobalDashboardPage } from './pages/GlobalDashboardPage';
import { AdminsPage, LocationsPage } from './pages/LocationsAdminsPage';
import { StaffAccountsPage } from './pages/StaffAccountsPage';
import { GlobalBookingsPage, GlobalCustomersPage } from './pages/GlobalBookingsCustomersPage';
import { GlobalCatalogPage, GlobalInventoryPage } from './pages/GlobalInventoryCatalogPage';
import {
  ComplaintsOversightPage,
  DeliveryRulesPage,
  GlobalAuditLogsPage,
} from './pages/GlobalReportsAuditPage';
import { TruckLoadsPage } from './pages/TruckLoadsPage';
import { NetworkStockPage } from './pages/NetworkStockPage';
import { DiscrepancyClaimsPage } from './pages/DiscrepancyClaimsPage';
import { WarehouseMapPage } from './pages/WarehouseMapPage';

type Tab =
  | 'dashboard'
  | 'truck_loads'
  | 'network_stock'
  | 'claims'
  | 'bookings'
  | 'stock_conflicts'
  | 'cancellations'
  | 'locations'
  | 'warehouse_map'
  | 'inventory'
  | 'catalog'
  | 'delivery'
  | 'customers'
  | 'complaints'
  | 'admins'
  | 'staff'
  | 'audit';

const LOCATION_NAMES: Record<string, string> = {
  loc_kolkata: 'Kolkata Central',
  loc_howrah: 'Howrah Hub',
  loc_n24p: 'North 24 Parganas',
};

export default function App() {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('crm_token'));
  const [user, setUser] = useState<any | null>(null);
  const [booting, setBooting] = useState(Boolean(localStorage.getItem('crm_token')));
  const [tab, setTab] = useState<Tab>('dashboard');
  const [warehouseMapFocusHubId, setWarehouseMapFocusHubId] = useState('');
  const [themeMode, setThemeMode] = useState<'light' | 'dark' | 'system'>(() => (localStorage.getItem('crm_theme') as any) || 'light');
  const [locationFilter, setLocationFilter] = useState('');
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [sseConnected, setSseConnected] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string>(new Date().toLocaleTimeString('en-IN'));

  const [counts, setCounts] = useState({ bookings: 0, lowStock: 0, cancellations: 0, complaints: 0 });
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({
    overview: true,
    orders: true,
    warehouse: true,
    distribution: true,
    customers: true,
    governance: true,
  });

  const [showNotifs, setShowNotifs] = useState(false);
  const [recentEvents, setRecentEvents] = useState<any[]>([]);
  const [showQuickSearch, setShowQuickSearch] = useState(false);
  const [quickQuery, setQuickQuery] = useState('');
  const [quickBookings, setQuickBookings] = useState<any[]>([]);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const toast = useToastManager();

  useEffect(() => {
    localStorage.setItem('crm_theme', themeMode);
    const apply = () => {
      const isDark =
        themeMode === 'dark' ||
        (themeMode === 'system' && window.matchMedia('(prefers-color-scheme: dark)').matches);
      if (isDark) document.documentElement.setAttribute('data-theme', 'dark');
      else document.documentElement.removeAttribute('data-theme');
    };
    apply();
    if (themeMode === 'system') {
      const mq = window.matchMedia('(prefers-color-scheme: dark)');
      mq.addEventListener('change', apply);
      return () => mq.removeEventListener('change', apply);
    }
  }, [themeMode]);

  const syncBadges = useCallback(async (authToken: string) => {
    try {
      const [dash, comp] = await Promise.all([
        crmApi.getDashboard(authToken),
        crmApi.getComplaints(authToken),
      ]);
      setCounts({
        bookings: dash.metrics?.totalBookings || 0,
        lowStock: dash.metrics?.lowStockCount || 0,
        cancellations: dash.metrics?.cancellationRequests || 0,
        complaints: comp.complaints.filter((c: any) => c.status !== 'RESOLVED').length,
      });
      const logs = dash.recentLogs || [];
      setRecentEvents(logs);
      toast.ingestNotifications(
        logs.map((ev: any) => ({
          id: String(ev.id),
          title: String(ev.action || 'Network Event').replace(/_/g, ' '),
          message: `${stripNameSuffix(ev.actorName || 'System')} · ${ev.locationName || 'Global'}`,
          tone: String(ev.action || '').includes('REJECT') || String(ev.action || '').includes('DISCREPANCY') ? 'warning' : 'info',
          entityType: ev.entityType,
        })),
        (item) => {
          if (item.entityType === 'BOOKING') setTab('bookings');
          else if (item.entityType === 'COMPLAINT') setTab('complaints');
          else if (item.entityType === 'TRUCK_LOAD') setTab('truck_loads');
          else setTab('audit');
        },
        () => setShowNotifs(true)
      );
      setLastSyncedAt(new Date().toLocaleTimeString('en-IN'));
    } catch {
      // ignore transient
    }
  }, [toast.ingestNotifications]);

  useEffect(() => {
    // Strip any leftover dark theme attribute
    document.documentElement.removeAttribute('data-theme');
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setShowQuickSearch((s) => !s);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    if (!token) {
      setBooting(false);
      return;
    }
    crmApi
      .me(token)
      .then(async (res) => {
        if (res.user.role !== 'SUPER_ADMIN') throw new Error('Unauthorized');
        setUser(res.user);
        await syncBadges(token);
      })
      .catch(() => {
        localStorage.removeItem('crm_token');
        setToken(null);
      })
      .finally(() => setBooting(false));
  }, [token, syncBadges]);

  useEffect(() => {
    if (!token || !user) return;
    const es = new EventSource(`${API_URL}/api/events/stream?token=${encodeURIComponent(token)}`);
    es.onopen = () => setSseConnected(true);
    es.onerror = () => setSseConnected(false);

    const bump = () => {
      setRefreshSignal((s) => s + 1);
      syncBadges(token);
    };
    [
      'BOOKING_CREATED',
      'BOOKING_UPDATED',
      'DELIVERY_UPDATED',
      'STOCK_UPDATED',
      'RATE_UPDATED',
      'UNIT_UPDATED',
      'PRODUCT_UPDATED',
      'DELIVERY_RULE_UPDATED',
      'COMPLAINT_UPDATED',
      'LOCATION_UPDATED',
      'ADMIN_UPDATED',
      'WAREHOUSE_MAP_UPDATED',
    ].forEach((ev) => es.addEventListener(ev, bump));

    return () => es.close();
  }, [token, user, syncBadges]);

  useEffect(() => {
    if (!token || !showQuickSearch) return;
    crmApi.getBookings(token, { search: quickQuery }).then((r) => setQuickBookings(r.bookings.slice(0, 6)));
  }, [token, showQuickSearch, quickQuery]);

  const handleManualSync = () => {
    if (!token) return;
    setRefreshSignal((s) => s + 1);
    syncBadges(token);
  };

  const handleLogin = (newToken: string, newUser: any) => {
    localStorage.setItem('crm_token', newToken);
    setToken(newToken);
    setUser(newUser);
    syncBadges(newToken);
  };

  const handleLogout = async () => {
    if (token) await crmApi.logout(token).catch(() => {});
    localStorage.removeItem('crm_token');
    toast.reset();
    setToken(null);
    setUser(null);
    setShowLogoutConfirm(false);
  };

  if (booting) return <div style={{ padding: 40, textAlign: 'center' }}>Loading Super Admin CRM...</div>;
  if (!token || !user) return <LoginPage onLogin={handleLogin} themeMode={themeMode} onChangeThemeMode={setThemeMode} />;

  const groups: {
    id: string;
    label: string;
    items: { id: Tab; label: string; icon: any; badge?: number; urgent?: boolean }[];
  }[] = [
    {
      id: 'overview',
      label: 'Overview',
      items: [{ id: 'dashboard', label: 'Global Dashboard', icon: Globe }],
    },
    {
      id: 'orders',
      label: 'Orders & Fulfilment',
      items: [
        { id: 'bookings', label: 'All Bookings', icon: ClipboardList, badge: counts.bookings },
        { id: 'stock_conflicts', label: 'Stock Alerts', icon: AlertTriangle, badge: counts.lowStock, urgent: true },
        { id: 'cancellations', label: 'Cancellations', icon: ClipboardX, badge: counts.cancellations, urgent: true },
      ],
    },
    {
      id: 'warehouse',
      label: 'Warehouse',
      items: [
        { id: 'locations', label: 'Godowns & Pincodes', icon: MapPin },
        { id: 'warehouse_map', label: 'Warehouse Map', icon: Warehouse },
        { id: 'inventory', label: 'Inventory & Transfers', icon: ArrowLeftRight },
        { id: 'network_stock', label: 'Network Stock', icon: Boxes },
        { id: 'catalog', label: 'Catalogue, Units & Rates', icon: Tag },
      ],
    },
    {
      id: 'distribution',
      label: 'Distribution',
      items: [
        { id: 'truck_loads', label: 'Truck Loads & Dispatch', icon: Truck },
        { id: 'claims', label: 'Discrepancy & Claims', icon: ShieldAlert },
        { id: 'delivery', label: 'Delivery Rules', icon: Route },
      ],
    },
    {
      id: 'customers',
      label: 'Customers & Support',
      items: [
        { id: 'customers', label: 'All Customers', icon: Users },
        { id: 'complaints', label: 'Complaints', icon: MessageSquareWarning, badge: counts.complaints, urgent: true },
      ],
    },
    {
      id: 'governance',
      label: 'Governance',
      items: [
        { id: 'admins', label: 'Admin Accounts', icon: UserCog },
        { id: 'staff', label: 'Staff Accounts', icon: IdCard },
        { id: 'audit', label: 'Global Audit Logs', icon: ShieldCheck },
      ],
    },
  ];

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          <img src="/mi_logo.png" alt="M. I. Traders" width={34} height={34} style={{ flexShrink: 0, borderRadius: '50%', objectFit: 'cover', border: '1px solid rgba(255,255,255,0.2)' }} />
          <div>
            <h2>M. I. Traders</h2>
            <span>GLOBAL CONTROL</span>
          </div>
        </div>

        <nav className="sidebar-scroll">
          {groups.map((grp) => {
            const isOpen = openGroups[grp.id] !== false;
            return (
              <div key={grp.id} className="nav-group">
                <button
                  type="button"
                  className="nav-group-btn"
                  onClick={() => setOpenGroups((p) => ({ ...p, [grp.id]: !isOpen }))}
                >
                  <span>{grp.label}</span>
                  {isOpen ? <ChevronDown size={13} /> : <ChevronRight size={13} />}
                </button>
                {isOpen &&
                  grp.items.map((item) => {
                    const Icon = item.icon;
                    return (
                      <button
                        key={item.id}
                        className={`nav-btn nav-btn-indented ${tab === item.id ? 'active' : ''}`}
                        onClick={() => setTab(item.id)}
                      >
                        <span className="nav-btn-inner">
                          <Icon size={15} />
                          <span>{item.label}</span>
                        </span>
                        {item.badge !== undefined && item.badge > 0 && (
                          <span className={`nav-badge ${item.urgent ? '' : 'nav-badge-neutral'}`}>
                            {item.badge}
                          </span>
                        )}
                      </button>
                    );
                  })}
              </div>
            );
          })}
        </nav>

        <div className="sidebar-footer">
          <button className="nav-btn" onClick={() => setShowLogoutConfirm(true)}>
            <span className="nav-btn-inner">
              <LogOut size={16} />
              <span>Logout</span>
            </span>
          </button>
        </div>
      </aside>

      <div className="main">
        <header className="topbar">
          <div className="topbar-left">
            {(() => {
              const activeGrp = groups.find((g) => g.items.some((it) => it.id === tab));
              const activeIt = activeGrp?.items.find((it) => it.id === tab);
              const sub = tab === 'staff' && locationFilter ? LOCATION_NAMES[locationFilter] || locationFilter : null;
              return (
                <Breadcrumbs
                  rootLabel="CRM"
                  onRootClick={() => setTab('dashboard')}
                  groupLabel={activeGrp?.label}
                  groupItems={activeGrp?.items.map((i) => ({ id: i.id, label: i.label }))}
                  activeItemId={tab}
                  onSelectGroupItem={(id) => setTab(id as Tab)}
                  pageLabel={activeIt?.label || 'Global Dashboard'}
                  subCrumb={sub}
                  onPageClick={() => {
                    if (tab === 'staff' && locationFilter) setLocationFilter('');
                  }}
                />
              );
            })()}

            <button
              type="button"
              className={`sync-pill ${sseConnected ? 'sync-pill-live' : 'sync-pill-warn'}`}
              onClick={handleManualSync}
              title={`Last synced at ${lastSyncedAt} — click to refresh`}
            >
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 99,
                  background: sseConnected ? '#6E8576' : '#C89B5E',
                  display: 'inline-block',
                }}
              />
              <span>{sseConnected ? 'Global Live Sync' : 'Reconnecting...'}</span>
            </button>
          </div>

          <div className="topbar-right">
            {!['network_stock', 'locations', 'delivery', 'warehouse_map'].includes(tab) && (
              <select
                className="select"
                style={{ width: 'auto', minWidth: 168, padding: '5px 30px 5px 10px', fontSize: 12 }}
                value={locationFilter}
                onChange={(e) => setLocationFilter(e.target.value)}
                aria-label="Global Godown Scope"
              >
                <option value="">All Godowns</option>
                <option value="loc_kolkata">Kolkata Central</option>
                <option value="loc_howrah">Howrah Hub</option>
                <option value="loc_n24p">North 24 Parganas</option>
              </select>
            )}
            <div style={{ display: 'inline-flex', border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden' }}>
              {(
                [
                  { id: 'light', icon: <Sun size={13} />, title: 'Light mode' },
                  { id: 'dark', icon: <Moon size={13} />, title: 'Dark mode' },
                  { id: 'system', icon: <Monitor size={13} />, title: 'System mode' },
                ] as const
              ).map((tm) => (
                <button
                  key={tm.id}
                  type="button"
                  title={tm.title}
                  onClick={() => setThemeMode(tm.id)}
                  style={{
                    padding: '5px 8px',
                    border: 'none',
                    cursor: 'pointer',
                    background: themeMode === tm.id ? '#1A2E40' : 'transparent',
                    color: themeMode === tm.id ? '#FFFFFF' : 'var(--muted)',
                  }}
                >
                  {tm.icon}
                </button>
              ))}
            </div>

            <button
              type="button"
              className="kbd-trigger"
              onClick={() => setShowQuickSearch(true)}
            >
              <Search size={14} />
              <span>Quick Search</span>
              <span className="kbd-chip">Ctrl+K</span>
            </button>

            <button
              type="button"
              className="icon-pill-btn"
              onClick={() => setShowNotifs(true)}
              title="Notifications & Activity"
            >
              <Bell size={16} />
              {recentEvents.length > 0 && <span className="bell-dot" />}
            </button>

            <button
              type="button"
              className="user-pill"
              onClick={() => setTab('admins')}
            >
              <span className="user-avatar">{stripNameSuffix(user.name).slice(0, 1).toUpperCase()}</span>
              <span style={{ fontWeight: 700, fontSize: 12 }}>{stripNameSuffix(user.name)}</span>
              <span className="pill badge-active">Super Admin</span>
            </button>
          </div>
        </header>

        <div className="content">
          {tab === 'dashboard' && (
            <GlobalDashboardPage
              token={token}
              refreshSignal={refreshSignal}
              locationFilter={locationFilter}
              onChangeLocationFilter={setLocationFilter}
              onNavigate={(nextTab) => setTab(nextTab as Tab)}
            />
          )}
          {tab === 'truck_loads' && (
            <TruckLoadsPage token={token} refreshSignal={refreshSignal} />
          )}
          {tab === 'network_stock' && (
            <NetworkStockPage token={token} refreshSignal={refreshSignal} />
          )}
          {tab === 'claims' && (
            <DiscrepancyClaimsPage token={token} refreshSignal={refreshSignal} locationFilter={locationFilter} />
          )}
          {tab === 'bookings' && (
            <GlobalBookingsPage token={token} refreshSignal={refreshSignal} locationFilter={locationFilter} />
          )}
          {tab === 'cancellations' && (
            <GlobalBookingsPage
              token={token}
              refreshSignal={refreshSignal}
              locationFilter={locationFilter}
              cancellationsMode
              onNavigate={(nextTab) => setTab(nextTab as Tab)}
            />
          )}
          {tab === 'stock_conflicts' && (
            <GlobalInventoryPage
              token={token}
              refreshSignal={refreshSignal}
              locationFilter=""
              alertsOnly
            />
          )}
          {tab === 'locations' && (
            <LocationsPage
              token={token}
              refreshSignal={refreshSignal}
              onOpenStaffForHub={(locId) => {
                setLocationFilter(locId);
                setTab('staff');
              }}
              onOpenWarehouseMap={(locId) => {
                setWarehouseMapFocusHubId(locId);
                setTab('warehouse_map');
              }}
            />
          )}
          {tab === 'warehouse_map' && (
            <WarehouseMapPage
              token={token}
              refreshSignal={refreshSignal}
              sseConnected={sseConnected}
              initialFocusHubId={warehouseMapFocusHubId}
              onNotify={(msg, tone) => toast.push({ title: msg, tone: tone || 'info' })}
            />
          )}
          {tab === 'admins' && <AdminsPage token={token} refreshSignal={refreshSignal} />}
          {tab === 'staff' && <StaffAccountsPage token={token} refreshSignal={refreshSignal} locationFilter={locationFilter} />}
          {tab === 'customers' && <GlobalCustomersPage token={token} refreshSignal={refreshSignal} locationFilter={locationFilter} />}
          {tab === 'inventory' && <GlobalInventoryPage token={token} refreshSignal={refreshSignal} locationFilter={locationFilter} />}
          {tab === 'catalog' && <GlobalCatalogPage token={token} refreshSignal={refreshSignal} locationFilter={locationFilter} />}
          {tab === 'delivery' && <DeliveryRulesPage token={token} refreshSignal={refreshSignal} />}
          {tab === 'complaints' && <ComplaintsOversightPage token={token} refreshSignal={refreshSignal} locationFilter={locationFilter} />}
          {tab === 'audit' && <GlobalAuditLogsPage token={token} refreshSignal={refreshSignal} locationFilter={locationFilter} />}
        </div>
      </div>

      <ModalCard
        open={showNotifs}
        onClose={() => setShowNotifs(false)}
        size="md"
        title="Live Activity & Alerts"
        subtitle="Recent network events across all godowns"
        footerRight={
          <button type="button" className="btn btn-outline" onClick={() => setShowNotifs(false)}>
            Close
          </button>
        }
      >
        {recentEvents.length === 0 ? (
          <div style={{ padding: 24, textAlign: 'center', color: 'var(--pos-muted)' }}>
            No recent events recorded.
          </div>
        ) : (
          <div style={{ display: 'grid', gap: 8 }}>
            {recentEvents.map((ev) => (
              <button
                key={ev.id}
                type="button"
                className="modal-section-card"
                style={{
                  textAlign: 'left',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
                onClick={() => {
                  setShowNotifs(false);
                  setTab(ev.entityType === 'BOOKING' ? 'bookings' : 'audit');
                }}
              >
                <div>
                  <div style={{ fontSize: 13, fontWeight: 700 }}>{ev.action}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--pos-muted)' }}>
                    {stripNameSuffix(ev.actorName)} · {ev.locationName || 'Global'}
                  </div>
                </div>
                <span className="pill badge-packed">Jump →</span>
              </button>
            ))}
          </div>
        )}
      </ModalCard>

      <ModalCard
        open={showQuickSearch}
        onClose={() => setShowQuickSearch(false)}
        size="md"
        title="Global Quick Search"
        codeBadge="Ctrl+K"
        subtitle="Jump to any booking, shop, or phone number"
      >
        <input
          className="input"
          placeholder="Search booking #, shop name, or phone..."
          value={quickQuery}
          onChange={(e) => setQuickQuery(e.target.value)}
          autoFocus
        />
        <div style={{ display: 'grid', gap: 8, maxHeight: 280, overflowY: 'auto' }}>
          {quickBookings.map((b) => {
            const meta = BOOKING_STATUS_META[b.status] || { label: b.status, badgeClass: 'badge-muted' };
            return (
              <button
                key={b.id}
                type="button"
                className="modal-section-card"
                style={{
                  textAlign: 'left',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 10,
                }}
                onClick={() => {
                  setShowQuickSearch(false);
                  setTab('bookings');
                }}
              >
                <div>
                  <div className="mono-id" style={{ fontWeight: 700, fontSize: 13 }}>{b.bookingNumber}</div>
                  <div style={{ fontSize: 11.5, color: 'var(--pos-muted)' }}>
                    {b.shopName || b.customerName} · {b.locationName}
                  </div>
                </div>
                <div style={{ textAlign: 'right' }}>
                  <div className="tabular" style={{ fontWeight: 700 }}>{fmtInrPaise(b.grandTotalPaise)}</div>
                  <span className={`pill ${meta.badgeClass}`}>{meta.label}</span>
                </div>
              </button>
            );
          })}
        </div>
      </ModalCard>

      <ModalCard
        open={showLogoutConfirm}
        onClose={() => setShowLogoutConfirm(false)}
        size="sm"
        title="Confirm Logout"
        subtitle="End your Super Admin CRM session? You will need to sign in again."
        footerRight={
          <div style={{ display: 'flex', gap: 10 }}>
            <button type="button" className="btn btn-outline" onClick={() => setShowLogoutConfirm(false)}>
              Cancel
            </button>
            <button type="button" className="btn btn-danger" onClick={handleLogout}>
              Logout
            </button>
          </div>
        }
      >
        <div style={{ fontSize: 13, color: 'var(--pos-muted)' }}>
          Any unsaved modal drafts will be discarded.
        </div>
      </ModalCard>
      <ToastViewport toasts={toast.toasts} onDismiss={toast.dismiss} />
    </div>
  );
}
