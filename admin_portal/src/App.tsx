import { useCallback, useEffect, useState } from 'react';
import {
  Bell,
  LayoutDashboard,
  ClipboardList,
  Boxes,
  Users,
  AlertTriangle,
  BarChart3,
  ShieldCheck,
  Search,
  LogOut,
  FileText,
  Banknote,
  Truck,
  ClipboardCheck,
  UserCog,
  Sun,
  Moon,
  Monitor,
} from 'lucide-react';
import { API_URL, adminApi, formatRupees } from './services/api';
import { Breadcrumbs } from './components/Breadcrumbs';
import { ToastViewport, useToastManager } from './components/ToastViewport';
import { LoginPage } from './pages/LoginPage';
import { DashboardPage } from './pages/DashboardPage';
import { BookingsPage } from './pages/BookingsPage';
import { InventoryPage } from './pages/InventoryPage';
import { CustomersPage } from './pages/CustomersPage';
import { AuditLogsPage, ComplaintsPage, ReportsPage } from './pages/CatalogReportsAuditPage';
import { AdminAssistedOrderPage, BranchInvoicesPage, DueCollectionsPage } from './pages/PosOperationsPage';
import { OperationsOverviewPage } from './pages/OperationsOverviewPage';
import { ReceivingGrnPage } from './pages/ReceivingGrnPage';
import { StaffManagementPage } from './pages/StaffManagementPage';
import { GodownStaffPortal } from './pages/GodownStaffPortal';
import { ModalCard } from './components/ModalCard';

type NavTab =
  | 'dashboard'
  | 'ops'
  | 'incoming'
  | 'receiving'
  | 'staff'
  | 'bookings'
  | 'assisted'
  | 'invoices'
  | 'inventory'
  | 'customers'
  | 'dues'
  | 'complaints'
  | 'reports'
  | 'audit';

export default function App() {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem('admin_token'));
  const [user, setUser] = useState<any | null>(null);
  const [booting, setBooting] = useState(Boolean(localStorage.getItem('admin_token')));
  const [tab, setTab] = useState<NavTab>('dashboard');
  const [selectedAllocId, setSelectedAllocId] = useState<string | undefined>(undefined);
  const [preselectedCustomerId, setPreselectedCustomerId] = useState<string | undefined>(undefined);
  const [themeMode, setThemeMode] = useState<'light' | 'dark' | 'system'>(() => (localStorage.getItem('admin_theme') as any) || 'light');
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [sseConnected, setSseConnected] = useState(false);
  const [lastSyncedAt, setLastSyncedAt] = useState<string>(new Date().toLocaleTimeString('en-IN'));

  const [location, setLocation] = useState<any | null>(null);
  const [metrics, setMetrics] = useState<any | null>(null);
  const [recentBookings, setRecentBookings] = useState<any[]>([]);
  const [lowStockItems, setLowStockItems] = useState<any[]>([]);
  const [notifications, setNotifications] = useState<any[]>([]);

  const [showNotifs, setShowNotifs] = useState(false);
  const [showQuickSearch, setShowQuickSearch] = useState(false);
  const [quickQuery, setQuickQuery] = useState('');
  const [quickBookings, setQuickBookings] = useState<any[]>([]);
  const [showLogoutConfirm, setShowLogoutConfirm] = useState(false);
  const toast = useToastManager();

  useEffect(() => {
    localStorage.setItem('admin_theme', themeMode);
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

  const loadDashboard = useCallback(async (authToken: string) => {
    const [res, notRes] = await Promise.all([
      adminApi.getDashboard(authToken),
      adminApi.getNotifications(authToken).catch(() => ({ notifications: [] })),
    ]);
    setLocation(res.location);
    setMetrics(res.metrics);
    setRecentBookings(res.recentBookings);
    setLowStockItems(res.lowStockItems);
    const notifs = notRes.notifications || [];
    setNotifications(notifs);
    toast.ingestNotifications(
      notifs.map((n: any) => ({
        id: String(n.id),
        title: n.title || 'Hub Notification',
        message: n.message || '',
        tone: String(n.title || '').toLowerCase().includes('complaint') ? 'warning' : 'info',
      })),
      async (item) => {
        await adminApi.markNotificationRead(authToken, item.id).catch(() => {});
        const t = String(item.title || '').toLowerCase();
        if (t.includes('complaint')) setTab('complaints');
        else if (t.includes('stock')) setTab('inventory');
        else if (t.includes('truck') || t.includes('alloc')) setTab('incoming');
        else setTab('bookings');
      },
      () => setShowNotifs(true)
    );
    setLastSyncedAt(new Date().toLocaleTimeString('en-IN'));
  }, [toast.ingestNotifications]);

  useEffect(() => {
    if (!token) {
      setBooting(false);
      return;
    }
    adminApi
      .me(token)
      .then(async (res) => {
        if (!['LOCATION_ADMIN', 'SUPER_ADMIN', 'GODOWN_STAFF'].includes(res.user.role)) throw new Error('Unauthorized');
        setUser(res.user);
        if (res.user.role !== 'GODOWN_STAFF') {
          await loadDashboard(token);
        }
      })
      .catch(() => {
        localStorage.removeItem('admin_token');
        setToken(null);
        setUser(null);
      })
      .finally(() => setBooting(false));
  }, [token, loadDashboard]);

  useEffect(() => {
    if (!token || !user) return;
    const es = new EventSource(`${API_URL}/api/events/stream?token=${encodeURIComponent(token)}`);
    es.onopen = () => setSseConnected(true);
    es.onerror = () => setSseConnected(false);

    const handleSync = () => {
      loadDashboard(token);
      setRefreshSignal((s) => s + 1);
    };

    ['BOOKING_CREATED', 'BOOKING_UPDATED', 'DELIVERY_UPDATED', 'STOCK_UPDATED', 'RATE_UPDATED', 'PRODUCT_CREATED', 'COMPLAINT_UPDATED'].forEach((ev) =>
      es.addEventListener(ev, handleSync)
    );
    return () => es.close();
  }, [token, user, loadDashboard]);

  useEffect(() => {
    if (!token || !showQuickSearch) return;
    adminApi.getBookings(token, { search: quickQuery }).then((r) => setQuickBookings(r.bookings.slice(0, 6)));
  }, [token, showQuickSearch, quickQuery]);

  const handleLogin = async (newToken: string, newUser: any) => {
    localStorage.setItem('admin_token', newToken);
    setToken(newToken);
    setUser(newUser);
    if (newUser.role !== 'GODOWN_STAFF') {
      await loadDashboard(newToken);
    }
  };

  const handleLogout = async () => {
    if (token) await adminApi.logout(token).catch(() => {});
    localStorage.removeItem('admin_token');
    toast.reset();
    setToken(null);
    setUser(null);
    setMetrics(null);
    setShowLogoutConfirm(false);
  };

  if (booting) return <div style={{ padding: 40, textAlign: 'center' }}>Loading Godown Admin Portal...</div>;
  if (!token || !user) return <LoginPage onLogin={handleLogin} themeMode={themeMode} onChangeThemeMode={setThemeMode} />;
  if (user.role === 'GODOWN_STAFF') {
    return <GodownStaffPortal token={token} user={user} onLogout={handleLogout} />;
  }

  const fmtBadge = (n: number) => (n > 0 ? String(n).padStart(2, '0') : undefined);

  const groups: {
    id: string;
    label: string;
    items: { id: NavTab; label: string; icon: any; badge?: string; alert?: boolean }[];
  }[] = [
    {
      id: 'overview',
      label: 'Overview',
      items: [
        { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
        { id: 'ops', label: 'Operations Overview', icon: ClipboardCheck },
      ],
    },
    {
      id: 'receiving',
      label: 'Trucks & Receiving',
      items: [
        { id: 'incoming', label: 'Incoming Deliveries', icon: Truck },
        { id: 'receiving', label: 'Receiving & GRN', icon: ClipboardCheck },
        { id: 'staff', label: 'Staff Management', icon: UserCog },
      ],
    },
    {
      id: 'orders',
      label: 'Orders & Fulfilment',
      items: [
        {
          id: 'bookings',
          label: 'Bookings & Dispatch',
          icon: ClipboardList,
          badge: fmtBadge(metrics?.pendingBookings || 0),
        },
        {
          id: 'assisted',
          label: 'Create Order',
          icon: ClipboardList,
        },
        {
          id: 'invoices',
          label: 'Invoices & Returns',
          icon: FileText,
        },
      ],
    },
    {
      id: 'warehouse',
      label: 'Warehouse',
      items: [
        {
          id: 'inventory',
          label: 'Inventory',
          icon: Boxes,
          badge: fmtBadge(metrics?.lowStockCount || 0),
          alert: true,
        },
        { id: 'reports', label: 'Reports', icon: BarChart3 },
      ],
    },
    {
      id: 'customers',
      label: 'Customers & Support',
      items: [
        { id: 'customers', label: 'Customers', icon: Users },
        { id: 'dues', label: 'Due Collections', icon: Banknote },
        { id: 'complaints', label: 'Complaints', icon: AlertTriangle },
      ],
    },
    {
      id: 'governance',
      label: 'Governance',
      items: [{ id: 'audit', label: 'Audit Logs', icon: ShieldCheck }],
    },
  ];

  return (
    <div className="layout">
      <aside className="sidebar">
        <div className="brand">
          <img src="/mi_logo.png" alt="M. I. Traders" width={34} height={34} style={{ flexShrink: 0, borderRadius: '50%', objectFit: 'cover', border: '1px solid rgba(255,255,255,0.2)' }} />
          <div>
            <h2>M. I. Traders</h2>
            <span>{location?.name || user.locationName || 'Branch Admin'}</span>
          </div>
        </div>

        <nav className="sidebar-scroll">
          {groups.map((grp) => (
            <div key={grp.id} className="nav-group">
              <div className="nav-group-label">{grp.label}</div>
              {grp.items.map((item) => {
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
                    {item.badge && (
                      <span className={`nav-badge ${item.alert ? 'nav-badge-alert' : ''}`}>
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          ))}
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
              return (
                <Breadcrumbs
                  rootLabel="Hub Admin"
                  onRootClick={() => setTab('dashboard')}
                  groupLabel={activeGrp?.label}
                  groupItems={activeGrp?.items.map((i) => ({ id: i.id, label: i.label }))}
                  activeItemId={tab}
                  onSelectGroupItem={(id) => setTab(id as NavTab)}
                  pageLabel={activeIt?.label || 'Dashboard'}
                />
              );
            })()}
            <span className="pill pill-accepted">
              {(location?.name || user.locationName || 'HUB').toUpperCase()} · {location?.code || 'HUB'}
            </span>
            <button
              type="button"
              className={`sync-pill ${sseConnected ? 'sync-live' : 'sync-warn'}`}
              onClick={() => {
                loadDashboard(token);
                setRefreshSignal((s) => s + 1);
              }}
              title={`Last synced at ${lastSyncedAt} — click to refresh`}
            >
              <span
                style={{
                  width: 8,
                  height: 8,
                  borderRadius: 99,
                  background: sseConnected ? '#4E7A5B' : '#B8843B',
                  display: 'inline-block',
                }}
              />
              <span>{sseConnected ? 'Live Sync' : 'Reconnecting...'}</span>
            </button>
          </div>

          <div className="topbar-right">
            <div style={{ display: 'inline-flex', border: '1px solid var(--pos-border)', borderRadius: 8, overflow: 'hidden' }}>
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
                    color: themeMode === tm.id ? '#FFFFFF' : 'var(--pos-muted)',
                  }}
                >
                  {tm.icon}
                </button>
              ))}
            </div>

            <button type="button" className="kbd-trigger" onClick={() => setShowQuickSearch(true)}>
              <Search size={14} />
              <span>Search</span>
              <span className="kbd-chip">Ctrl+K</span>
            </button>

            <button
              type="button"
              className="icon-pill-btn"
              onClick={() => setShowNotifs(true)}
              title="Notifications"
            >
              <Bell size={16} />
              {notifications.length > 0 && <span className="bell-dot" />}
            </button>

            <div className="profile-chip">
              <span>{user.name}</span>
              <span className="pill pill-pending">HUB ADMIN</span>
            </div>
          </div>
        </header>

        <main className="main-scroll crm-main">
          <div className="content">
            {tab === 'dashboard' && metrics && (
              <DashboardPage
                token={token}
                location={location}
                metrics={metrics}
                recentBookings={recentBookings}
                lowStockItems={lowStockItems}
                onDataChanged={() => {
                  loadDashboard(token);
                  setRefreshSignal((s) => s + 1);
                }}
                onOpenBookings={() => setTab('bookings')}
                onOpenInventory={() => setTab('inventory')}
              />
            )}
            {tab === 'ops' && (
              <OperationsOverviewPage
                token={token}
                refreshSignal={refreshSignal}
                onOpenReceiving={(allocId) => {
                  setSelectedAllocId(allocId);
                  setTab('receiving');
                }}
                onOpenStaff={() => setTab('staff')}
                onOpenInventory={() => setTab('inventory')}
              />
            )}
            {tab === 'incoming' && (
              <ReceivingGrnPage
                token={token}
                location={location}
                mode="incoming"
                refreshSignal={refreshSignal}
                onDataChanged={() => loadDashboard(token)}
              />
            )}
            {tab === 'receiving' && (
              <ReceivingGrnPage
                token={token}
                location={location}
                mode="receiving"
                refreshSignal={refreshSignal}
                initialAllocationId={selectedAllocId}
                onDataChanged={() => loadDashboard(token)}
              />
            )}
            {tab === 'staff' && (
              <StaffManagementPage token={token} location={location} refreshSignal={refreshSignal} />
            )}
            {tab === 'bookings' && (
              <BookingsPage token={token} refreshSignal={refreshSignal} onDataChanged={() => loadDashboard(token)} />
            )}
            {tab === 'assisted' && (
              <AdminAssistedOrderPage
                token={token}
                locationId={location?.id || user?.locationId}
                userRole={user?.role}
                initialCustomerId={preselectedCustomerId}
                onDataChanged={() => loadDashboard(token)}
                onNavigateBookings={() => setTab('bookings')}
              />
            )}
            {tab === 'invoices' && (
              <BranchInvoicesPage token={token} refreshSignal={refreshSignal} onDataChanged={() => loadDashboard(token)} />
            )}
            {tab === 'inventory' && (
              <InventoryPage token={token} location={location} userRole={user?.role} refreshSignal={refreshSignal} onDataChanged={() => loadDashboard(token)} />
            )}
            {tab === 'customers' && (
              <CustomersPage
                token={token}
                location={location}
                refreshSignal={refreshSignal}
                onNavigateCreateOrder={(customerId) => {
                  setPreselectedCustomerId(customerId);
                  setTab('assisted');
                }}
                onNavigateDueCollections={(customerId) => {
                  setPreselectedCustomerId(customerId);
                  setTab('dues');
                }}
              />
            )}
            {tab === 'dues' && (
              <DueCollectionsPage
                token={token}
                refreshSignal={refreshSignal}
                initialCustomerId={preselectedCustomerId}
                onDataChanged={() => loadDashboard(token)}
              />
            )}
            {tab === 'complaints' && <ComplaintsPage token={token} refreshSignal={refreshSignal} />}
            {tab === 'reports' && metrics && <ReportsPage metrics={metrics} />}
            {tab === 'audit' && <AuditLogsPage token={token} refreshSignal={refreshSignal} />}
          </div>
        </main>
      </div>

      {showNotifs && (
        <ModalCard
          open={true}
          onClose={() => setShowNotifs(false)}
          size="md"
          title="Hub Alerts & Notifications"
          icon={<Bell size={18} />}
          footerRight={<button type="button" className="btn btn-outline" onClick={() => setShowNotifs(false)}>Close</button>}
        >
          {notifications.length === 0 ? (
            <div className="empty-state">No alerts for this hub yet.</div>
          ) : (
            <div style={{ display: 'grid', gap: 8 }}>
              {notifications.map((n) => (
                <div
                  key={n.id}
                  className="shift-row"
                  onClick={() => {
                    setShowNotifs(false);
                    setTab('bookings');
                  }}
                >
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 700, fontSize: 13 }}>{n.title}</div>
                    <div style={{ fontSize: 12, color: 'var(--muted)' }}>{n.message}</div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </ModalCard>
      )}

      {showQuickSearch && (
        <div className="modal-backdrop" onClick={() => setShowQuickSearch(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ fontSize: 16, fontWeight: 700, marginBottom: 10 }}>Hub Quick Search (Ctrl+K)</h3>
            <input
              className="input"
              style={{ width: '100%', marginBottom: 12 }}
              placeholder="Search booking # or shop..."
              value={quickQuery}
              onChange={(e) => setQuickQuery(e.target.value)}
              autoFocus
            />
            <div style={{ display: 'grid', gap: 6, maxHeight: 240, overflowY: 'auto' }}>
              {quickBookings.map((b) => (
                <div
                  key={b.id}
                  className="shift-row"
                  onClick={() => {
                    setShowQuickSearch(false);
                    setTab('bookings');
                  }}
                >
                  <div style={{ flex: 1 }}>
                    <div style={{ fontWeight: 700 }}>{b.bookingNumber}</div>
                    <div style={{ fontSize: 11, color: 'var(--muted)' }}>{b.shopName || b.customerName}</div>
                  </div>
                  <span className="num-col">{formatRupees(b.grandTotalPaise)}</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {showLogoutConfirm && (
        <div className="modal-backdrop" onClick={() => setShowLogoutConfirm(false)}>
          <div className="modal-card" onClick={(e) => e.stopPropagation()}>
            <h3 style={{ fontSize: 17, fontWeight: 700, marginBottom: 6 }}>Confirm Logout</h3>
            <p style={{ fontSize: 13, color: 'var(--muted)', marginBottom: 16 }}>
              End your {location?.name || 'Godown'} Admin session?
            </p>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
              <button className="btn btn-outline" onClick={() => setShowLogoutConfirm(false)}>Cancel</button>
              <button className="btn btn-danger" onClick={handleLogout}>Logout</button>
            </div>
          </div>
        </div>
      )}
      <ToastViewport toasts={toast.toasts} onDismiss={toast.dismiss} />
    </div>
  );
}
