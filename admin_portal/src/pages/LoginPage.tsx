import { useState } from 'react';
import { Eye, EyeOff, Loader2, Lock, Monitor, Moon, Sun } from 'lucide-react';
import { adminApi } from '../services/api';
import type { AdminUser } from '../types';

type ThemeMode = 'light' | 'dark' | 'system';

interface Props {
  onLogin: (token: string, user: AdminUser) => void;
  themeMode: ThemeMode;
  onChangeThemeMode: (mode: ThemeMode) => void;
}

const DEMO_HINTS = [
  { label: 'Kolkata Central', phone: '9000000001', pass: 'AdminKol@123' },
  { label: 'Howrah Hub', phone: '9000000002', pass: 'AdminHwh@123' },
  { label: 'North 24 Parganas', phone: '9000000003', pass: 'AdminN24@123' },
];

export function LoginPage({ onLogin, themeMode, onChangeThemeMode }: Props) {
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    const cleanPhone = phone.replace(/\D/g, '').slice(-10);
    if (cleanPhone.length < 10) {
      setError('Please enter a valid 10-digit hub admin phone number.');
      return;
    }
    setLoading(true);
    try {
      const res = await adminApi.login(cleanPhone, password);
      onLogin(res.token, res.user);
    } catch (err: any) {
      setError(err.message || 'Login failed. Check your phone number and password.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-shell">
      <aside className="auth-brand-panel" aria-label="M. I. Traders Hub Admin Portal">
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
              <span className="auth-global-pill">HUB ADMIN PORTAL</span>
            </div>
          </div>

          <div>
            <h1 className="auth-headline">
              Hub operations, order dispatch, inventory &amp; customer dues.
            </h1>
            <div className="auth-hub-pills">
              <span className="auth-hub-pill">Kolkata Central · KOL</span>
              <span className="auth-hub-pill">Howrah Hub · HWH</span>
              <span className="auth-hub-pill">North 24 Parganas · N24</span>
            </div>
          </div>

          <div className="auth-brand-foot">
            Hub Admin access · All actions are scoped to your assigned godown and logged.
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
                HUB ADMIN PORTAL
              </div>
            </div>
          </div>

          <h2 style={{ fontSize: 21, fontWeight: 800, margin: '0 0 6px', color: 'var(--pos-charcoal)' }}>
            Hub Admin Sign In
          </h2>
          <p style={{ fontSize: 13, color: 'var(--pos-muted)', margin: '0 0 22px', lineHeight: 1.45 }}>
            Sign in with your assigned hub admin phone number and password.
          </p>

          <form onSubmit={handleSubmit} noValidate>
            <div className="auth-field">
              <label className="auth-label" htmlFor="hub-admin-phone">
                Hub Admin Phone
              </label>
              <div className="auth-input-wrap">
                <span className="auth-prefix">+91</span>
                <input
                  id="hub-admin-phone"
                  name="hub-admin-phone"
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  autoComplete="tel-national"
                  className="auth-input-raw"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value.replace(/\D/g, '').slice(0, 10))}
                  placeholder="9000000001"
                  required
                />
              </div>
            </div>

            <div className="auth-field" style={{ marginBottom: 18 }}>
              <label className="auth-label" htmlFor="hub-admin-password">
                Password
              </label>
              <div className="auth-input-wrap">
                <input
                  id="hub-admin-password"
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
              <span>{loading ? 'Signing in...' : 'Sign In to Hub Admin'}</span>
            </button>
          </form>

          {import.meta.env.DEV && (
            <div>
              <div className="auth-dev-divider">DEVELOPMENT ACCESS</div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                {DEMO_HINTS.map((h) => (
                  <button
                    key={h.phone}
                    type="button"
                    className="btn btn-outline"
                    style={{ fontSize: 11, padding: '5px 10px' }}
                    onClick={() => {
                      setPhone(h.phone);
                      setPassword(h.pass);
                      setError(null);
                    }}
                  >
                    {h.label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
