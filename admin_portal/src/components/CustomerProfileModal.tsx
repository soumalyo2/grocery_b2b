import { useEffect } from 'react';
import { X } from 'lucide-react';
import { formatRupees } from '../services/api';
import type { Booking, CustomerSummary } from '../types';

export type CustomerProfileRecord = CustomerSummary & {
  shopName?: string | null;
  ownerName?: string | null;
  gstin?: string | null;
  email?: string | null;
  address?: string | null;
  customerType?: string | null;
  creditLimitPaise?: number | null;
  currentDuePaise?: number | null;
  deliveryZone?: string | null;
  hubName?: string | null;
  lastOrderAt?: string | null;
  lastPaymentAt?: string | null;
  isActive?: boolean;
};

interface Props {
  customer: CustomerProfileRecord;
  bookings?: Booking[];
  locationName?: string;
  onClose: () => void;
}

function getInitials(name: string): string {
  const parts = String(name || 'C').trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0] || ''}${parts[parts.length - 1][0] || ''}`.toUpperCase();
}

function InfoField({ label, value, highlightColor }: { label: string; value: string; highlightColor?: string }) {
  return (
    <div>
      <div
        style={{
          fontSize: 10.5,
          fontWeight: 700,
          textTransform: 'uppercase',
          letterSpacing: '0.07em',
          color: 'var(--pos-muted)',
          marginBottom: 3,
        }}
      >
        {label}
      </div>
      <div
        className="tabular"
        style={{
          fontSize: 12.5,
          fontWeight: 600,
          color: highlightColor || 'var(--pos-charcoal)',
          wordBreak: 'break-word',
        }}
      >
        {value}
      </div>
    </div>
  );
}

export function CustomerProfileModal({ customer, bookings = [], locationName, onClose }: Props) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const displayName = customer.shopName || customer.name;
  const creditLimitPaise = customer.creditLimitPaise ?? 0;
  const pendingDuePaise = customer.currentDuePaise ?? 0;
  const hubLabel = customer.hubName || locationName || '—';
  const latestBooking = bookings[0];
  const lastOrderText = customer.lastOrderAt || customer.lastBookingAt
    ? new Date((customer.lastOrderAt || customer.lastBookingAt) as string).toLocaleString('en-IN')
    : '—';

  return (
    <div
      className="modal-backdrop"
      style={{ zIndex: 70 }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={`Customer profile for ${displayName}`}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '100%',
          maxWidth: 780,
          maxHeight: '90vh',
          background: 'var(--pos-surface)',
          border: '1px solid var(--pos-border)',
          borderRadius: 12,
          boxShadow: '0 24px 48px rgba(26, 46, 64, 0.24)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* Zone 1: Modal Header */}
        <div
          style={{
            padding: '18px 22px',
            borderBottom: '1px solid var(--pos-border)',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'flex-start',
            gap: 14,
            background: 'var(--pos-surface)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 14, minWidth: 0 }}>
            <div
              style={{
                width: 48,
                height: 48,
                borderRadius: '50%',
                background: 'var(--pos-navy)',
                color: '#FFFFFF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 800,
                fontSize: 16,
                flexShrink: 0,
              }}
            >
              {getInitials(displayName)}
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <h2 style={{ fontSize: 18, fontWeight: 800, color: 'var(--pos-charcoal)' }}>
                  {displayName}
                </h2>
                <span className="pill badge-active">
                  {customer.isActive === false ? 'Inactive' : 'Active'}
                </span>
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--pos-muted)', marginTop: 2 }}>
                {customer.shopName ? `${customer.shopName} · B2B Wholesale Buyer` : 'B2B Wholesale Buyer'}
              </div>
              <div style={{ fontSize: 11.5, color: 'var(--pos-muted)', marginTop: 2 }}>
                ID: <strong>{customer.id}</strong>
                {customer.gstin ? ` • GSTIN: ${customer.gstin}` : ''}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close customer profile"
            style={{
              width: 34,
              height: 34,
              borderRadius: 999,
              border: '1px solid var(--pos-border)',
              background: 'var(--pos-bg)',
              color: 'var(--pos-charcoal)',
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <X size={16} />
          </button>
        </div>

        {/* Scrollable Body: Zone 2 (KPI Chips) + Zone 3 (Grouped Info Sections) */}
        <div style={{ padding: '18px 22px', overflowY: 'auto', background: 'var(--pos-bg)' }}>
          {/* Zone 2: 4 KPI Summary Chips Row */}
          <div className="profile-kpi-grid">
            <div className="kpi-chip" title={customer.id}>
              <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--pos-muted)', letterSpacing: '0.07em' }}>
                CUSTOMER ID
              </div>
              <div
                style={{
                  fontSize: '0.78rem',
                  fontWeight: 800,
                  color: 'var(--pos-charcoal)',
                  marginTop: 4,
                  wordBreak: 'break-all',
                }}
              >
                {customer.id}
              </div>
            </div>

            <div className="kpi-chip">
              <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--pos-muted)', letterSpacing: '0.07em' }}>
                CREDIT LIMIT
              </div>
              <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--pos-charcoal)', marginTop: 4 }}>
                {creditLimitPaise > 0 ? formatRupees(creditLimitPaise) : '—'}
              </div>
            </div>

            <div className="kpi-chip">
              <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--pos-muted)', letterSpacing: '0.07em' }}>
                PENDING DUE
              </div>
              <div
                style={{
                  fontSize: 14,
                  fontWeight: 800,
                  color: pendingDuePaise > 0 ? 'var(--pos-due)' : 'var(--pos-sage)',
                  marginTop: 4,
                }}
              >
                {formatRupees(pendingDuePaise)}
              </div>
            </div>

            <div className="kpi-chip">
              <div style={{ fontSize: 10, fontWeight: 700, color: 'var(--pos-muted)', letterSpacing: '0.07em' }}>
                DELIVERY ZONE / HUB
              </div>
              <div style={{ fontSize: 14, fontWeight: 800, color: 'var(--pos-charcoal)', marginTop: 4 }}>
                {customer.deliveryZone || hubLabel}
              </div>
            </div>
          </div>

          {/* Zone 3: Grouped Information Sections */}
          <div style={{ display: 'grid', gap: 14 }}>
            <div className="card" style={{ padding: '16px 18px' }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--pos-navy)', marginBottom: 12 }}>
                Customer Information
              </div>
              <div className="profile-info-grid">
                <InfoField label="Customer ID" value={customer.id} />
                <InfoField label="Shop Name" value={customer.shopName || '—'} />
                <InfoField label="GSTIN" value={customer.gstin || '—'} />
                <InfoField label="Full Name" value={customer.ownerName || customer.name || '—'} />
                <InfoField label="Phone" value={customer.phone || '—'} />
                <InfoField label="Email" value={customer.email || '—'} />
                <InfoField label="Billing / Delivery Address" value={customer.address || '—'} />
              </div>
            </div>

            <div className="card" style={{ padding: '16px 18px' }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--pos-navy)', marginBottom: 12 }}>
                Trade &amp; Order Information
              </div>
              <div className="profile-info-grid">
                <InfoField label="Account Type" value={customer.customerType || '—'} />
                <InfoField label="Total Orders" value={String(customer.totalBookings ?? 0)} />
                <InfoField label="Last Order Date" value={lastOrderText} />
                <InfoField label="Preferred Godown / Hub" value={hubLabel} />
                <InfoField
                  label="Delivery Zone / Route"
                  value={customer.deliveryZone || latestBooking?.locationName || '—'}
                />
                <InfoField
                  label="Lifetime Volume"
                  value={formatRupees(customer.totalSpentPaise ?? 0)}
                />
              </div>
            </div>

            <div className="card" style={{ padding: '16px 18px' }}>
              <div style={{ fontSize: 13, fontWeight: 800, color: 'var(--pos-navy)', marginBottom: 12 }}>
                Financial &amp; Ledger Status
              </div>
              <div className="profile-info-grid">
                <InfoField
                  label="Pending Due / Outstanding"
                  value={formatRupees(pendingDuePaise)}
                  highlightColor={pendingDuePaise > 0 ? 'var(--pos-due)' : 'var(--pos-sage)'}
                />
                <InfoField
                  label="Last Payment"
                  value={
                    customer.lastPaymentAt
                      ? new Date(customer.lastPaymentAt).toLocaleString('en-IN')
                      : '—'
                  }
                />
                <InfoField
                  label="Account / Ledger Status"
                  value={pendingDuePaise > 0 ? 'Due Outstanding' : 'Clear / Active'}
                  highlightColor={pendingDuePaise > 0 ? 'var(--pos-due)' : 'var(--pos-sage)'}
                />
              </div>
            </div>
          </div>
        </div>

        {/* Sticky Footer Bar */}
        <div
          style={{
            padding: '12px 22px',
            borderTop: '1px solid var(--pos-border)',
            background: 'var(--pos-surface)',
            display: 'flex',
            justifyContent: 'flex-end',
          }}
        >
          <button type="button" className="btn btn-primary" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
