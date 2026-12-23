import { useState } from 'react';
import { adminApi } from '../services/api';
import type { AdminUser } from '../types';

interface Props {
  onLogin: (token: string, user: AdminUser) => void;
}

const DEMO_HINTS = [
  { label: 'Kolkata Central', phone: '9000000001', pass: 'AdminKol@123' },
  { label: 'Howrah Hub', phone: '9000000002', pass: 'AdminHwh@123' },
  { label: 'North 24 Parganas', phone: '9000000003', pass: 'AdminN24@123' },
];

export function LoginPage({ onLogin }: Props) {
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await adminApi.login(phone, password);
      onLogin(res.token, res.user);
    } catch (err: any) {
      setError(err.message || 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="login-page">
      <div className="login-card">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
          <img src="/mi_logo.png" alt="M. I. Traders" width={44} height={44} style={{ borderRadius: '50%', objectFit: 'cover', border: '1px solid rgba(255,255,255,0.2)' }} />
          <div>
            <h1 style={{ fontSize: 20, fontWeight: 800, margin: 0 }}>M. I. Traders — Branch Admin</h1>
            <p style={{ fontSize: 12, color: '#6b7280', margin: 0 }}>
              Sign in with your assigned location admin credentials.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom: 14 }}>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
              Admin Phone
            </label>
            <input
              className="input"
              style={{ width: '100%' }}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="e.g. 9000000001"
              required
            />
          </div>

          <div style={{ marginBottom: 16 }}>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
              Password
            </label>
            <input
              className="input"
              type="password"
              style={{ width: '100%' }}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter password"
              required
            />
          </div>

          {error && (
            <div style={{ background: '#fee2e2', color: '#991b1b', padding: 10, borderRadius: 8, fontSize: 13, marginBottom: 14 }}>
              {error}
            </div>
          )}

          <button className="btn btn-primary" style={{ width: '100%', justifyContent: 'center', padding: '11px' }} disabled={loading}>
            {loading ? 'Signing in...' : 'Sign In'}
          </button>
        </form>

        <div style={{ marginTop: 20, paddingTop: 14, borderTop: '1px solid #e5e7eb' }}>
          <div style={{ fontSize: 11, fontWeight: 700, color: '#6b7280', marginBottom: 8 }}>
            DEMO HUB CREDENTIALS (CLICK TO FILL)
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
            {DEMO_HINTS.map((h) => (
              <button
                key={h.phone}
                type="button"
                className="btn btn-outline"
                style={{ fontSize: 11, padding: '5px 8px' }}
                onClick={() => {
                  setPhone(h.phone);
                  setPassword(h.pass);
                }}
              >
                {h.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
