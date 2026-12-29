import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, Lock } from 'lucide-react';
import { staffAuthApi } from '../services/api';
import type { UserDto } from '../../../shared/types';

interface LoginPageProps {
  sessionNotice?: string | null;
  onSuccess: (token: string, user: UserDto) => void;
}

export function LoginPage({ sessionNotice, onSuccess }: LoginPageProps) {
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
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 20,
        background: 'var(--pos-bg)',
      }}
    >
      <form
        onSubmit={handleSubmit}
        noValidate
        className="card"
        style={{ width: '100%', maxWidth: 420, padding: 28 }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 18 }}>
          <img
            src="/mi_logo.png"
            alt="M. I. Traders"
            width={44}
            height={44}
            style={{
              borderRadius: '50%',
              objectFit: 'cover',
              border: '1px solid var(--pos-border)',
            }}
          />
          <div>
            <div style={{ fontWeight: 700, fontSize: 17, color: 'var(--pos-navy)' }}>
              M. I. Traders — POS Staff Login
            </div>
            <div style={{ fontSize: 11.5, color: 'var(--pos-muted)' }}>
              Hub-Scoped Counter Billing &amp; Godown Terminal
            </div>
          </div>
        </div>

        {sessionNotice && !error && (
          <div
            style={{
              padding: '10px 12px',
              borderRadius: 8,
              marginBottom: 14,
              fontSize: 12,
              fontWeight: 600,
              background: 'rgba(200, 146, 65, 0.14)',
              border: '1px solid rgba(200, 146, 65, 0.35)',
              color: 'var(--pos-charcoal)',
            }}
          >
            {sessionNotice}
          </div>
        )}

        <div style={{ marginBottom: 12 }}>
          <label style={{ display: 'block', fontSize: 11.5, fontWeight: 600, marginBottom: 5 }}>
            Phone or Staff Code
          </label>
          <input
            className="input tabular"
            type="text"
            placeholder="98xxxxxxxx or STF-HWH-001"
            value={identifier}
            onChange={(e) => {
              setIdentifier(e.target.value);
              if (error) setError(null);
            }}
            autoFocus
          />
        </div>

        <div style={{ marginBottom: 10 }}>
          <label style={{ display: 'block', fontSize: 11.5, fontWeight: 600, marginBottom: 5 }}>
            Password
          </label>
          <div style={{ position: 'relative' }}>
            <input
              className="input"
              type={showPassword ? 'text' : 'password'}
              placeholder="Enter password"
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (error) setError(null);
              }}
              style={{ paddingRight: 38 }}
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              style={{
                position: 'absolute',
                right: 8,
                top: '50%',
                transform: 'translateY(-50%)',
                background: 'none',
                border: 'none',
                color: 'var(--pos-muted)',
                cursor: 'pointer',
                padding: 4,
                display: 'inline-flex',
                alignItems: 'center',
              }}
            >
              {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
            </button>
          </div>
        </div>

        {error && (
          <div
            style={{
              marginBottom: 12,
              fontSize: 12,
              fontWeight: 600,
              color: 'var(--pos-due)',
            }}
          >
            {error}
          </div>
        )}

        <button
          type="submit"
          className="btn btn-primary"
          disabled={loading}
          style={{ width: '100%', padding: '11px 16px', marginTop: 6 }}
        >
          <Lock size={14} />
          {loading ? 'Signing in...' : 'Sign In to POS'}
        </button>

        <div
          style={{
            marginTop: 14,
            fontSize: 11.5,
            color: 'var(--pos-muted)',
            textAlign: 'center',
            lineHeight: 1.45,
          }}
        >
          Need access or a password reset? Contact your Hub Admin or Super Admin.
        </div>
      </form>
    </div>
  );
}
