import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Banknote,
  FileText,
  Home,
  LogOut,
  MapPin,
  ShoppingCart,
  Truck,
} from 'lucide-react';
import { staffAuthApi, staffPosApi, type PosGodown } from './services/api';
import { LoginPage } from './pages/LoginPage';
import { PosHomePage, type PosLauncherAction } from './pages/PosHomePage';
import { PosBillingPage } from './pages/PosBillingPage';
import { InvoicesPage } from './pages/InvoicesPage';
import { DueCollectionPage } from './pages/DueCollectionPage';
import type { OrderType, UserDto } from '../../shared/types';

type PosView = 'home' | 'billing' | 'invoices' | 'dues';

const TOKEN_KEY = 'bg_staff_pos_token';

export function App() {
  const [token, setToken] = useState<string | null>(() => localStorage.getItem(TOKEN_KEY));
  const [user, setUser] = useState<UserDto | null>(null);
  const [view, setView] = useState<PosView>('home');
  const [billingOrderType, setBillingOrderType] = useState<OrderType>('WALK_IN');
  const [booting, setBooting] = useState(Boolean(localStorage.getItem(TOKEN_KEY)));

  const [godowns, setGodowns] = useState<PosGodown[]>([]);
  const [activeGodownId, setActiveGodownId] = useState<string>('');
  const [branchLabel, setBranchLabel] = useState<string>('');

  useEffect(() => {
    if (!token) {
      setBooting(false);
      return;
    }
    staffAuthApi
      .me(token)
      .then((res) => {
        if (res.user.role === 'CUSTOMER') {
          throw new Error('Unauthorized role');
        }
        setUser(res.user);
      })
      .catch(() => {
        localStorage.removeItem(TOKEN_KEY);
        setToken(null);
        setUser(null);
      })
      .finally(() => setBooting(false));
  }, [token]);

  useEffect(() => {
    if (!token || !user) return;
    staffPosApi
      .getContext(token)
      .then((ctx) => {
        setGodowns(ctx.godowns);
        if (ctx.branch?.name) setBranchLabel(ctx.branch.name);
        setActiveGodownId((prev) => prev || ctx.godowns[0]?.id || '');
      })
      .catch(() => {});
  }, [token, user]);

  const navigateAction = useCallback((action: PosLauncherAction) => {
    if (action === 'walk_in') {
      setBillingOrderType('WALK_IN');
      setView('billing');
    } else if (action === 'delivery') {
      setBillingOrderType('DELIVERY');
      setView('billing');
    } else if (action === 'dues') {
      setView('dues');
    } else if (action === 'invoices') {
      setView('invoices');
    }
  }, []);

  const activeNavKey = useMemo(() => {
    if (view === 'billing') {
      return billingOrderType === 'DELIVERY' ? 'delivery' : 'walk_in';
    }
    return view;
  }, [view, billingOrderType]);

  const activeGodown = useMemo(
    () => godowns.find((g) => g.id === activeGodownId) ?? godowns[0] ?? null,
    [godowns, activeGodownId]
  );

  async function handleLogout() {
    if (token) {
      await staffAuthApi.logout(token).catch(() => {});
    }
    localStorage.removeItem(TOKEN_KEY);
    setToken(null);
    setUser(null);
    setView('home');
  }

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
              background: 'rgba(255,255,255,0.12)',
              color: 'var(--pos-sand)',
              border: '1px solid rgba(222,203,183,0.25)',
              borderRadius: 999,
              padding: '3px 10px',
              fontSize: 11,
              fontWeight: 700,
            }}
          >
            {user.branchName || branchLabel || user.locationName || 'Branch Scoped'}
          </span>
        </div>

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
          {(
            [
              { id: 'home', label: 'Home', icon: <Home size={13} />, onClick: () => setView('home') },
              {
                id: 'walk_in',
                label: 'Walk-In Bill',
                icon: <ShoppingCart size={13} />,
                onClick: () => navigateAction('walk_in'),
              },
              {
                id: 'delivery',
                label: 'Delivery Order',
                icon: <Truck size={13} />,
                onClick: () => navigateAction('delivery'),
              },
              {
                id: 'dues',
                label: 'Collect Due',
                icon: <Banknote size={13} />,
                onClick: () => navigateAction('dues'),
              },
              {
                id: 'invoices',
                label: 'Bills & Returns',
                icon: <FileText size={13} />,
                onClick: () => navigateAction('invoices'),
              },
            ] as const
          ).map((item) => {
            const isActive = activeNavKey === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={item.onClick}
                style={{
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                  background: isActive ? 'var(--pos-ochre)' : 'transparent',
                  color: isActive ? '#FFFFFF' : 'rgba(255,255,255,0.8)',
                  border: 'none',
                  borderRadius: 7,
                  padding: '6px 11px',
                  fontSize: 11.5,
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

        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          {godowns.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <MapPin size={13} color="var(--pos-ochre)" />
              <select
                value={activeGodownId}
                onChange={(e) => setActiveGodownId(e.target.value)}
                aria-label="Active Godown"
                style={{
                  background: 'rgba(255,255,255,0.1)',
                  color: '#FFFFFF',
                  border: '1px solid rgba(255,255,255,0.22)',
                  borderRadius: 8,
                  padding: '5px 10px',
                  fontFamily: 'inherit',
                  fontSize: 11.5,
                  fontWeight: 600,
                  outline: 'none',
                  cursor: 'pointer',
                }}
              >
                {godowns.map((g) => (
                  <option key={g.id} value={g.id} style={{ color: '#1A2E40', background: '#FFFFFF' }}>
                    {g.name} ({g.code})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div style={{ textAlign: 'right', paddingLeft: 4 }}>
            <div style={{ fontWeight: 700, fontSize: 12, color: '#FFFFFF' }}>{user.name}</div>
            <div style={{ fontSize: 10, color: 'rgba(255,255,255,0.68)' }}>{user.role}</div>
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
            staffName={user.name}
            godownLabel={activeGodown ? `${activeGodown.name} (${activeGodown.code})` : undefined}
            onNavigate={navigateAction}
          />
        )}
        {view === 'billing' && (
          <PosBillingPage
            token={token}
            initialOrderType={billingOrderType}
            selectedGodownId={activeGodownId}
            onChangeGodownId={setActiveGodownId}
          />
        )}
        {view === 'invoices' && <InvoicesPage token={token} userRole={user.role} />}
        {view === 'dues' && <DueCollectionPage token={token} />}
      </main>
    </div>
  );
}
