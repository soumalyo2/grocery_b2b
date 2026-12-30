import { useState, type FormEvent, type ReactNode } from 'react';
import { Eye, EyeOff, Loader2, Lock, Monitor, Moon, Sun } from 'lucide-react';
import { staffAuthApi } from '../services/api';
import type { UserDto } from '../../../shared/types';

export type AuthThemeMode = 'light' | 'dark' | 'system';

interface AuthShellProps {
  themeMode: AuthThemeMode;
  onChangeThemeMode: (mode: AuthThemeMode) => void;
  children: ReactNode;
}

export function AuthShell({ themeMode, onChangeThemeMode, children }: AuthShellProps) {
  return (
    <div className="auth-shell">
      <aside className="auth-brand-panel" aria-label="M. I. Traders POS & Godown Terminal">
        <div className="auth-brand-inner">
          <div className="auth-brand-top">
            <img
              src="/mi_logo.png"
              alt="M. I. Traders"
              width={44}
              height={44}
              style={{ borderRadius: '50%', objectFit: 'cover', border: '1px solid rgba(255,255,255,0.2)' }}
            />
            <div>
              <div style={{ fontSize: 17, fontWeight: 800, letterSpacing: '-0.01em' }}>M. I. Traders</div>
              <span className="auth-global-pill">POS &amp; GODOWN TERMINAL</span>
            </div>
          </div>

          <div>
            <h1 className="auth-headline">
              Fast counter billing, due recovery, and blind truck receiving.
            </h1>
            <p style={{ fontSize: 13.5, color: 'rgba(226, 232, 240, 0.84)', lineHeight: 1.5, margin: 0, maxWidth: 360 }}>
              Your assigned hub loads automatically after sign-in.
            </p>
          </div>

          <div className="auth-brand-foot">
            Godown Staff access · Every bill and collection is stamped with your staff code.
          </div>
        </div>
      </aside>

      <main className="auth-form-panel">
        <div className="auth-theme-bar">
          <div className="auth-theme-group" role="group" aria-label="Theme mode">
            <button
              type="button"
              className={`auth-theme-btn ${themeMode === 'light' ? 'active' : ''}`}
              onClick={() => onChangeThemeMode('light')}
              title="Light mode"
            >
              <Sun size={13} />
              <span>Light</span>
            </button>
            <button
              type="button"
              className={`auth-theme-btn ${themeMode === 'dark' ? 'active' : ''}`}
              onClick={() => onChangeThemeMode('dark')}
              title="Dark mode"
            >
              <Moon size={13} />
              <span>Dark</span>
            </button>
            <button
              type="button"
              className={`auth-theme-btn ${themeMode === 'system' ? 'active' : ''}`}
              onClick={() => onChangeThemeMode('system')}
              title="System theme"
            >
              <Monitor size={13} />
              <span>System</span>
            </button>
          </div>
        </div>

        <div className="auth-card">
          <div className="auth-mobile-brand">
            <img
              src="/mi_logo.png"
              alt="M. I. Traders"
              width={36}
              height={36}
              style={{ borderRadius: '50%', objectFit: 'cover', border: '1px solid var(--pos-border)' }}
            />
            <div>
              <div style={{ fontSize: 15, fontWeight: 800, color: 'var(--pos-charcoal)' }}>M. I. Traders</div>
              <div style={{ fontSize: 10, fontWeight: 800, letterSpacing: '0.08em', color: 'var(--pos-steel)' }}>
                POS &amp; GODOWN TERMINAL
              </div>
            </div>
          </div>

          {children}
        </div>
      </main>
    </div>
  );
}

interface LoginPageProps {
  sessionNotice?: string | null;
  themeMode: AuthThemeMode;
  onChangeThemeMode: (mode: AuthThemeMode) => void;
  onSuccess: (token: string, user: UserDto) => void;
}

export function LoginPage({ sessionNotice, themeMode, onChangeThemeMode, onSuccess }: LoginPageProps) {
  const [identifier, setIdentifier] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const cleanId = identifier.trim();
    if (!cleanId) {
      setError('Enter your 10-digit phone number or Staff Code (e.g. STF-HWH-001)');
      return;
    }
    if (!password) {
      setError('Enter your password');
      return;
    }

    setLoading(true);
    try {
      const res = await staffAuthApi.staffLogin(cleanId, password);
      if (res.user.role !== 'GODOWN_STAFF' && res.user.role !== 'STAFF') {
        throw new Error('Only Godown Staff accounts can sign into this POS terminal');
      }
      if (!res.user.locationId) {
        throw new Error('This staff account is not assigned to any godown');
      }
      onSuccess(res.token, res.user);
    } catch (err: any) {
      setError(err.message || 'Sign in failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <AuthShell themeMode={themeMode} onChangeThemeMode={onChangeThemeMode}>
      <h2 style={{ fontSize: 21, fontWeight: 800, margin: '0 0 6px', color: 'var(--pos-charcoal)' }}>
        POS Staff Sign In
      </h2>
      <p style={{ fontSize: 13, color: 'var(--pos-muted)', margin: '0 0 22px', lineHeight: 1.45 }}>
        Hub-scoped counter billing &amp; godown terminal.
      </p>

      {sessionNotice && (
        <div className="auth-notice" role="status">
          {sessionNotice}
        </div>
      )}

      <form onSubmit={handleSubmit} noValidate>
        <div className="auth-field">
          <label className="auth-label" htmlFor="staff-identifier">
            Phone or Staff Code
          </label>
          <div className="auth-input-wrap">
            <input
              id="staff-identifier"
              name="staff-identifier"
              type="text"
              autoComplete="username"
              className="auth-input-raw"
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              placeholder="98xxxxxxxx or STF-HWH-001"
              autoFocus
              required
            />
          </div>
        </div>

        <div className="auth-field" style={{ marginBottom: 18 }}>
          <label className="auth-label" htmlFor="staff-password">
            Password
          </label>
          <div className="auth-input-wrap">
            <input
              id="staff-password"
              name="password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              className="auth-input-raw"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
              required
            />
            <button
              type="button"
              className="auth-eye-btn"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
            >
              {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
            </button>
          </div>
        </div>

        {error && (
          <div className="auth-error" role="alert">
            {error}
          </div>
        )}

        <button type="submit" className="auth-submit-btn" disabled={loading}>
          {loading ? <Loader2 size={16} className="auth-spinner" /> : <Lock size={15} />}
          <span>{loading ? 'Signing in...' : 'Sign In to POS'}</span>
        </button>
      </form>

      <div className="auth-helper-note">
        Forgot password or locked out? Ask your Super Admin or Hub Admin.
      </div>
    </AuthShell>
  );
}
