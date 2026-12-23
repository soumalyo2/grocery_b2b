import { useState } from 'react';
import { crmApi } from '../services/api';

export function LoginPage({ onLogin }: { onLogin: (token: string, user: any) => void }) {
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await crmApi.login(phone, password);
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
            <h1 style={{ fontSize: 20, fontWeight: 800, margin: 0 }}>M. I. Traders — Super Admin CRM</h1>
            <p style={{ fontSize: 12, color: '#64748b', margin: 0 }}>
              Global control plane across Kolkata Central, Howrah Hub & North 24 Parganas.
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit}>
          <div style={{ marginBottom: 14 }}>
            <label style={{ display: 'block', fontSize: 12, fontWeight: 700, marginBottom: 6 }}>
              Super Admin Phone
            </label>
            <input
              className="input"
              style={{ width: '100%' }}
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              placeholder="e.g. 9999900000"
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

          <button className="btn btn-primary" style={{ width: '100%', justifyContent: 'center', padding: 11 }} disabled={loading}>
            {loading ? 'Signing in...' : 'Sign In to Global CRM'}
          </button>
        </form>

        <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px solid #e2e8f0' }}>
          <button
            type="button"
            className="btn btn-outline"
            style={{ fontSize: 12 }}
            onClick={() => {
              setPhone('9999900000');
              setPassword('SuperAdmin@123');
            }}
          >
            Fill Demo Super Admin (9999900000)
          </button>
        </div>
      </div>
    </div>
  );
}
