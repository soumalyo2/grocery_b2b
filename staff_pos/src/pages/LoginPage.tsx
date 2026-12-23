import { useState, type FormEvent } from 'react';
import { Lock } from 'lucide-react';
import { staffAuthApi } from '../services/api';
import type { UserDto } from '../../../shared/types';

interface LoginPageProps {
  onSuccess: (token: string, user: UserDto) => void;
}

export function LoginPage({ onSuccess }: LoginPageProps) {
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    try {
      const res = await staffAuthApi.login(phone.trim(), password);
      if (res.user.role === 'CUSTOMER') {
        throw new Error('Customer accounts cannot access Staff Counter POS');
      }
      if (res.user.role === 'STAFF' && !res.user.branchId) {
        throw new Error('This staff account is not assigned to any branch');
      }
      onSuccess(res.token, res.user);
    } catch (err: any) {
      setError(err.message || 'Sign in failed');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
      }}
    >
      <form
        onSubmit={handleSubmit}
        className="card"
        style={{ width: '100%', maxWidth: 420, padding: 28 }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 18 }}>
          <img src="/mi_logo.png" alt="M. I. Traders" width={44} height={44} style={{ borderRadius: '50%', objectFit: 'cover', border: '1px solid rgba(255,255,255,0.2)' }} />
          <div>
            <div style={{ fontWeight: 700, fontSize: 17 }}>M. I. Traders — Staff POS</div>
            <div style={{ fontSize: 11, color: 'var(--ink-muted)' }}>
              Branch-Scoped Counter Billing Terminal
            </div>
          </div>
        </div>

        {error && (
          <div
            className="pill-due"
            style={{
              padding: '10px 12px',
              borderRadius: 8,
              marginBottom: 14,
              fontSize: 12,
              fontWeight: 600,
            }}
          >
            {error}
          </div>
        )}

        <div style={{ marginBottom: 12 }}>
          <label style={{ display: 'block', fontSize: 11, fontWeight: 600, marginBottom: 5 }}>
            Staff / Admin Phone
          </label>
          <input
            className="input tabular"
            type="tel"
            placeholder="10-digit mobile number"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            required
            autoFocus
          />
        </div>

        <div style={{ marginBottom: 18 }}>
          <label style={{ display: 'block', fontSize: 11, fontWeight: 600, marginBottom: 5 }}>
            Password
          </label>
          <input
            className="input"
            type="password"
            placeholder="Enter password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
          />
        </div>

        <button
          type="submit"
          className="btn btn-primary"
          disabled={loading}
          style={{ width: '100%', padding: '11px 16px' }}
        >
          <Lock size={14} />
          {loading ? 'Signing in...' : 'Open POS Terminal'}
        </button>
      </form>
    </div>
  );
}
