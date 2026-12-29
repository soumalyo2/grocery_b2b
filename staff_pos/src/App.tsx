import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  FileText,
  Home,
  LogOut,
  MapPin,
  Monitor,
  Moon,
  Radio,
  ShoppingCart,
  Sun,
  Truck,
} from 'lucide-react';
import type { UserDto } from '../../shared/types';
import { API_URL, staffAuthApi, staffPosApi, type PosGodown } from './services/api';
import { LoginPage } from './pages/LoginPage';
import { PosHomePage, type PosLauncherAction } from './pages/PosHomePage';
import { PosBillingPage } from './pages/PosBillingPage';
import { InvoicesPage } from './pages/InvoicesPage';
import { DueCollectionPage } from './pages/DueCollectionPage';
import { TruckReceivingPage } from './pages/TruckReceivingPage';

const TOKEN_KEY = 'staff_pos_token';
const THEME_KEY = 'staff_pos_theme';

type PosView = 'home' | 'billing' | 'dues' | 'invoices' | 'receiving';
type ThemeMode = 'light' | 'dark' | 'system';

export function App() {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY));
  const [user, setUser] = useState<UserDto | null>(null);
  const [booting, setBooting] = useState<boolean>(Boolean(token));
  const [view, setView] = useState<PosView>('home');

  const [themeMode, setThemeMode] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem(THEME_KEY);
    return saved === 'dark' || saved === 'light' || saved === 'system' ? saved : 'light';
  });

  const [godown, setGodown] = useState<PosGodown | null>(null);
  const [sseConnected, setSseConnected] = useState(false);
  const [refreshSignal, setRefreshSignal] = useState(0);
  const [dueFocusCustomerId, setDueFocusCustomerId] = useState<string | undefined>(undefined);

  // Home summary stats
  const [todayBillsCount, setTodayBillsCount] = useState(0);
  const [todayCollectionPaise, setTodayCollectionPaise] = useState(0);
  const [pendingDueAccountsCount, setPendingDueAccountsCount] = useState(0);
  const [assignedTrucksCount, setAssignedTrucksCount] = useState(0);
  const [recentBills, setRecentBills] = useState<any[]>([]);

  // Apply Light / Dark / System theme
  useEffect(() => {
    localStorage.setItem(THEME_KEY, themeMode);
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const isDark = themeMode === 'dark' || (themeMode === 'system' && mq.matches);
      document.documentElement.setAttribute('data-theme', isDark ? 'dark' : 'light');
    };
    apply();
    mq.addEventListener?.('change', apply);
    return () => mq.removeEventListener?.('change', apply);
  }, [themeMode]);

  // Verify session on mount
  useEffect(() => {
    if (!token) {
      setBooting(false);
      return;
    }
    let cancelled = false;
    setBooting(true);
    staffAuthApi
      .me(token)
      .then((res) => {
        if (!cancelled) setUser(res.user);
      })
      .catch(() => {
        if (!cancelled) {
          localStorage.removeItem(TOKEN_KEY);
          setToken(null);
          setUser(null);
        }
      })
      .finally(() => {
        if (!cancelled) setBooting(false);
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  const canBill = Boolean(user && user.canBillPos !== false && user.role !== 'GODOWN_STAFF');
  const canCollect = Boolean(user && user.canCollectDue !== false && user.role !== 'GODOWN_STAFF');
  const canReceive = Boolean(
    user &&
      (user.canReceiveTrucks ||
        user.role === 'GODOWN_STAFF' ||
        user.role === 'SUPER_ADMIN' ||
        user.role === 'LOCATION_ADMIN')
  );

  // Load scoped godown & Home summary metrics
  const loadSummary = useCallback(async () => {
    if (!token || !user) return;
    try {
      const [ctxRes, invRes, duesRes, allocRes] = await Promise.all([
        staffPosApi.getContext(token).catch(() => null),
        canBill ? staffPosApi.listInvoices(token).catch(() => null) : Promise.resolve(null),
        canCollect ? staffPosApi.getDuesCustomers(token).catch(() => null) : Promise.resolve(null),
        canReceive ? staffPosApi.getAllocations(token).catch(() => null) : Promise.resolve(null),
      ]);

      if (ctxRes?.godowns?.length) {
        const matched =
          ctxRes.godowns.find((g) => g.id === user.locationId) || ctxRes.godowns[0];
        setGodown(matched);
      }

      if (invRes?.invoices) {
        const todayStr = new Date().toISOString().slice(0, 10);
        const todays = invRes.invoices.filter((inv) =>
          (inv.created_at || '').slice(0, 10) === todayStr
        );
        setTodayBillsCount(todays.length);
        setTodayCollectionPaise(
          todays.reduce((sum, inv) => sum + Number(inv.paid_amount_paise || 0), 0)
        );
        setRecentBills(invRes.invoices.slice(0, 8));
      }

      if (duesRes?.items) {
        setPendingDueAccountsCount(duesRes.items.length);
      }

      if (allocRes?.allocations) {
        const active = allocRes.allocations.filter((a: any) =>
          ['ARRIVED', 'UNLOADING', 'RECOUNT_REQUESTED', 'DISCREPANCY'].includes(a.status)
        );
        setAssignedTrucksCount(active.length);
      }
    } catch {
      // handled per-call
    }
  }, [token, user, canBill, canCollect, canReceive]);

  useEffect(() => {
    void loadSummary();
  }, [loadSummary, refreshSignal]);

  // Scoped SSE Live Sync
  useEffect(() => {
    if (!token || !user) {
      setSseConnected(false);
      return;
    }
    const url = `${API_URL}/api/events/stream?token=${encodeURIComponent(token)}`;
    const es = new EventSource(url);
    es.onopen = () => setSseConnected(true);
    es.onerror = () => setSseConnected(false);
    es.onmessage = () => {
      setRefreshSignal((s) => s + 1);
    };
    const triggerRefresh = () => setRefreshSignal((s) => s + 1);
    const events = [
      'INVOICE_CREATED',
      'DUE_COLLECTED',
      'ALLOCATION_UPDATED',
      'INVENTORY_UPDATED',
      'RETURN_PROCESSED',
    ];
    events.forEach((ev) => es.addEventListener(ev, triggerRefresh));

    return () => {
      events.forEach((ev) => es.removeEventListener(ev, triggerRefresh));
      es.close();
      setSseConnected(false);
    };
  }, [token, user]);

  function navigateAction(action: PosLauncherAction) {
    if (action === 'walk_in' && canBill) setView('billing');
    else if (action === 'dues' && canCollect) setView('dues');
    else if (action === 'invoices' && canBill) setView('invoices');
    else if (action === 'truck_receiving' && canReceive) setView('receiving');
  }

  async function handleLogout() {
    if (token) {
      await staffAuthApi.logout(token).catch(() => {});
    }
    localStorage.removeItem(TOKEN_KEY);
    setToken(null);
    setUser(null);
    setGodown(null);
    setView('home');
  }

  const navItems = useMemo(() => {
    const items: Array<{ id: PosView; label: string; icon: JSX.Element }> = [
      { id: 'home', label: 'Home', icon: <Home size={13} /> },
    ];
    if (canBill) {
      items.push({ id: 'billing', label: 'Walk-In Bill', icon: <ShoppingCart size={13} /> });
    }
    if (canCollect) {
      items.push({ id: 'dues', label: 'Collect Due', icon: <Banknote size={13} /> });
    }
    if (canBill) {
      items.push({ id: 'invoices', label: 'Bills & Returns', icon: <FileText size={13} /> });
    }
    if (canReceive) {
      items.push({ id: 'receiving', label: 'Truck Receiving', icon: <Truck size={13} /> });
    }
    return items;
  }, [canBill, canCollect, canReceive]);

  const cycleTheme = () => {
    setThemeMode((prev) => (prev === 'light' ? 'dark' : prev === 'dark' ? 'system' : 'light'));
  };

  if (booting) {
    return (
      <div style={{ padding: 40, textAlign: 'center', color: 'var(--pos-muted)' }}>
        Verifying POS session...
      </div>
    );
  }

  if (!token || !user) {
    return (
      <LoginPage
        onSuccess={(newToken, loggedInUser) => {
          localStorage.setItem(TOKEN_KEY, newToken);
          setToken(newToken);
          setUser(loggedInUser);
          setView('home');
        }}
      />
    );
  }

  const godownName = godown?.name || user.locationName || 'Assigned Godown';
  const godownCode = godown?.code || 'HUB';

  return (
    <div style={{ minHeight: '100vh', display: 'flex', flexDirection: 'column', background: 'var(--pos-bg)' }}>
      <header
        style={{
          minHeight: 58,
          flexShrink: 0,
          background: 'var(--pos-navy)',
          color: '#FFFFFF',
          borderBottom: '1px solid rgba(255,255,255,0.08)',
          padding: '8px 20px',
          display: 'flex',
          flexWrap: 'wrap',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 12,
          position: 'sticky',
          top: 0,
          zIndex: 50,
        }}
      >
        {/* Brand & Strictly Scoped Godown Badge */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <img
            src="/mi_logo.png"
            alt="M. I. Traders"
            width={34}
            height={34}
            style={{
              borderRadius: '50%',
              objectFit: 'cover',
              border: '1px solid rgba(255,255,255,0.25)',
              flexShrink: 0,
            }}
          />
          <span style={{ fontWeight: 800, fontSize: 14, letterSpacing: '0.01em' }}>
            M. I. Traders · POS
          </span>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              background: 'rgba(255,255,255,0.12)',
              color: 'var(--pos-sand)',
              border: '1px solid rgba(222,203,183,0.25)',
              borderRadius: 999,
              padding: '3px 10px',
              fontSize: 11,
              fontWeight: 700,
            }}
          >
            <MapPin size={11} color="var(--pos-ochre)" />
            {godownName} · {godownCode}
          </span>
        </div>

        {/* 5-item Permission-Gated Top Navigation */}
        <nav
          aria-label="POS Navigation"
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            flexWrap: 'wrap',
            background: 'rgba(255,255,255,0.06)',
            padding: 4,
            borderRadius: 10,
            border: '1px solid rgba(255,255,255,0.08)',
          }}
        >
          {navItems.map((item) => {
            const isActive = view === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id !== 'dues') setDueFocusCustomerId(undefined);
                  setView(item.id);
                }}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  background: isActive ? 'var(--pos-ochre)' : 'transparent',
                  color: isActive ? '#FFFFFF' : 'rgba(255,255,255,0.82)',
                  border: 'none',
                  borderRadius: 7,
                  padding: '6px 11px',
                  fontSize: 12,
                  fontWeight: isActive ? 700 : 600,
                  fontFamily: 'inherit',
                  cursor: 'pointer',
                  transition: 'background 140ms ease, color 140ms ease',
                }}
              >
                {item.icon}
                {item.label}
              </button>
            );
          })}
        </nav>

        {/* SSE Status + Theme Toggle + Profile Pill + Logout */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              padding: '4px 9px',
              borderRadius: 999,
              fontSize: 11,
              fontWeight: 600,
              background: sseConnected ? 'rgba(93,114,96,0.28)' : 'rgba(200,146,65,0.22)',
              color: sseConnected ? '#D4E8D6' : '#F6D9A6',
              border: '1px solid rgba(255,255,255,0.14)',
            }}
            title={sseConnected ? 'Real-time godown sync active' : 'Reconnecting to sync stream'}
          >
            <Radio size={11} />
            {sseConnected ? 'Live Sync' : 'Reconnecting...'}
          </span>

          <button
            type="button"
            onClick={cycleTheme}
            title={`Theme: ${themeMode} (click to switch)`}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              background: 'rgba(255,255,255,0.1)',
              color: '#FFFFFF',
              border: '1px solid rgba(255,255,255,0.2)',
              borderRadius: 8,
              padding: '5px 9px',
              fontSize: 11,
              fontWeight: 600,
              fontFamily: 'inherit',
              cursor: 'pointer',
              textTransform: 'capitalize',
            }}
          >
            {themeMode === 'light' ? <Sun size={12} /> : themeMode === 'dark' ? <Moon size={12} /> : <Monitor size={12} />}
            {themeMode}
          </button>

          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              background: 'rgba(255,255,255,0.08)',
              border: '1px solid rgba(255,255,255,0.16)',
              borderRadius: 999,
              padding: '4px 10px',
            }}
          >
            <span style={{ fontWeight: 700, fontSize: 12, color: '#FFFFFF' }}>{user.name}</span>
            {user.staffCode && (
              <span className="mono-id" style={{ fontSize: 10.5, color: 'var(--pos-sand)' }}>
                {user.staffCode}
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => void handleLogout()}
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              background: 'rgba(255,255,255,0.1)',
              color: '#FFFFFF',
              border: '1px solid rgba(255,255,255,0.2)',
              borderRadius: 8,
              padding: '6px 12px',
              fontSize: 11.5,
              fontWeight: 600,
              fontFamily: 'inherit',
              cursor: 'pointer',
            }}
          >
            <LogOut size={13} />
            Logout
          </button>
        </div>
      </header>

      <main style={{ flex: 1, padding: 18, maxWidth: 1480, width: '100%', margin: '0 auto' }}>
        {view === 'home' && (
          <PosHomePage
            token={token}
            user={user}
            godownName={godownName}
            godownCode={godownCode}
            todayBillsCount={todayBillsCount}
            todayCollectionPaise={todayCollectionPaise}
            pendingDueAccountsCount={pendingDueAccountsCount}
            assignedTrucksCount={assignedTrucksCount}
            recentBills={recentBills}
            onNavigate={navigateAction}
          />
        )}
        {view === 'billing' && canBill && (
          <PosBillingPage
            token={token}
            userRole={user.role}
            selectedGodownId={godown?.id || user.locationId || undefined}
            refreshSignal={refreshSignal}
            onBillFinalized={() => setRefreshSignal((s) => s + 1)}
          />
        )}
        {view === 'dues' && canCollect && (
          <DueCollectionPage
            token={token}
            godownName={godownName}
            refreshSignal={refreshSignal}
            sseConnected={sseConnected}
            initialCustomerId={dueFocusCustomerId}
            onDataChanged={() => setRefreshSignal((s) => s + 1)}
          />
        )}
        {view === 'invoices' && canBill && (
          <InvoicesPage
            token={token}
            godownName={godownName}
            refreshSignal={refreshSignal}
            onCollectDueForCustomer={(customerId) => {
              setDueFocusCustomerId(customerId);
              setView('dues');
            }}
          />
        )}
        {view === 'receiving' && canReceive && (
          <TruckReceivingPage
            token={token}
            godownId={godown?.id || user.locationId || ''}
            refreshSignal={refreshSignal}
          />
        )}
      </main>
    </div>
  );
}
