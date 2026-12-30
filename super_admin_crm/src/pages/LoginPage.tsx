import { useState } from 'react';
import { Eye, EyeOff, Loader2, Lock, Monitor, Moon, Phone, Sun } from 'lucide-react';
import { crmApi } from '../services/api';

type ThemeMode = 'light' | 'dark' | 'system';

export function LoginPage({
  onLogin,
  themeMode = 'light',
  onChangeThemeMode,
}: {
  onLogin: (token: string, user: any) => void;
  themeMode?: ThemeMode;
  onChangeThemeMode?: (mode: ThemeMode) => void;
}) {
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanPhone = phone.replace(/\D/g, '').slice(-10);
    if (!/^[6-9]\d{9}$/.test(cleanPhone)) {
      setError('Enter a valid 10-digit registered mobile number.');
      return;
    }
    if (!password) {
      setError('Enter your password.');
      return;
    }

    setLoading(true);
    try {
      const res = await crmApi.login(cleanPhone, password);
      onLogin(res.token, res.user);
    } catch (err: any) {
      setError(err.message || 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="auth-shell">
      {/* Left Brand Panel (Desktop >= 960px) */}
      <aside className="auth-brand-panel" aria-label="M. I. Traders Brand">
        <div className="auth-brand-inner">
          <div className="auth-brand-top">
            <img
              src="/mi_logo.png"
              alt="M. I. Traders"
              width={44}
              height={44}
              style={{
                borderRadius: '50%',
                objectFit: 'cover',
                border: '1px solid rgba(255,255,255,0.24)',
                flexShrink: 0,
              }}
            />
            <div>
              <div style={{ fontSize: 17, fontWeight: 800 }}>M. I. Traders</div>
              <span className="auth-global-pill">GLOBAL CONTROL</span>
            </div>
          </div>

          <div>
            <h2 className="auth-headline">
              Central command for multi-hub inventory, dispatch &amp; billing.
            </h2>
            <div className="auth-hub-pills">
              <span className="auth-hub-pill">Kolkata Central · KOL</span>
              <span className="auth-hub-pill">Howrah Hub · HWH</span>
              <span className="auth-hub-pill">North 24 Parganas · N24</span>
            </div>
          </div>

          <div className="auth-brand-foot">
            Authorized access only · All logins are recorded in Global Audit Logs.
          </div>
        </div>
      </aside>

      {/* Right Form Panel */}
      <main className="auth-form-panel">
        {onChangeThemeMode && (
          <div className="auth-theme-bar">
            <div style={{ display: 'inline-flex', border: '1px solid var(--pos-border)', borderRadius: 8, overflow: 'hidden', background: 'var(--pos-surface)' }}>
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
                  onClick={() => onChangeThemeMode(tm.id)}
                  style={{
                    padding: '6px 9px',
                    border: 'none',
                    cursor: 'pointer',
                    background: themeMode === tm.id ? 'var(--pos-navy)' : 'transparent',
                    color: themeMode === tm.id ? '#FFFFFF' : 'var(--pos-muted)',
                  }}
                >
                  {tm.icon}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="auth-card">
          {/* Compact Mobile Header (< 960px) */}
          <div className="auth-mobile-brand">
            <img
              src="/mi_logo.png"
              alt="M. I. Traders"
              width={36}
              height={36}
              style={{
                borderRadius: '50%',
                objectFit: 'cover',
                border: '1px solid var(--pos-border)',
                flexShrink: 0,
              }}
            />
            <div>
              <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--pos-charcoal)' }}>
                M. I. Traders
              </div>
              <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--pos-muted)' }}>
                Global Control
              </div>
            </div>
          </div>

          <h1 style={{ fontSize: 21, fontWeight: 800, margin: '0 0 4px', color: 'var(--pos-charcoal)' }}>
            Super Admin Sign In
          </h1>
          <p style={{ fontSize: 12.5, color: 'var(--pos-muted)', margin: '0 0 22px' }}>
            Enter your registered phone number and password.
          </p>

          <form onSubmit={handleSubmit} noValidate>
            <div style={{ marginBottom: 14 }}>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 6, color: 'var(--pos-charcoal)' }}>
                Super Admin Phone
              </label>
              <div className="auth-input-wrap">
                <Phone size={15} color="var(--pos-muted)" style={{ flexShrink: 0 }} />
                <span className="auth-prefix">+91</span>
                <input
                  className="auth-input-raw tabular"
                  type="tel"
                  inputMode="numeric"
                  maxLength={10}
                  autoComplete="username"
                  value={phone}
                  onChange={(e) => {
                    setPhone(e.target.value.replace(/\D/g, '').slice(0, 10));
                    if (error) setError(null);
                  }}
                  placeholder="9999900000"
                  autoFocus
                />
              </div>
            </div>

            <div style={{ marginBottom: 16 }}>
              <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 6, color: 'var(--pos-charcoal)' }}>
                Password
              </label>
              <div className="auth-input-wrap">
                <Lock size={15} color="var(--pos-muted)" style={{ flexShrink: 0 }} />
                <input
                  className="auth-input-raw"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="current-password"
                  value={password}
                  onChange={(e) => {
                    setPassword(e.target.value);
                    if (error) setError(null);
                  }}
                  placeholder="Enter password"
                />
                <button
                  type="button"
                  className="auth-eye-btn"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  onClick={() => setShowPassword((v) => !v)}
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            {error && (
              <div className="auth-error" role="alert">
                {error}
              </div>
            )}

            <button
              type="submit"
              className="btn auth-submit-btn"
              disabled={loading}
            >
              {loading ? (
                <>
                  <Loader2 size={15} className="auth-spinner" />
                  Signing in...
                </>
              ) : (
                'Sign In to Global CRM'
              )}
            </button>
          </form>

          {import.meta.env.DEV && (
            <>
              <div className="auth-dev-divider">DEVELOPMENT ACCESS</div>
              <button
                type="button"
                className="btn btn-outline"
                style={{ width: '100%', justifyContent: 'center', fontSize: 12 }}
                onClick={() => {
                  setPhone('9999900000');
                  setPassword('SuperAdmin@123');
                  setError(null);
                }}
              >
                Fill Demo Super Admin (9999900000)
              </button>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
