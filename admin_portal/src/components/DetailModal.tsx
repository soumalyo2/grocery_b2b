import { useEffect, type ReactNode } from 'react';
import { X } from 'lucide-react';

export interface DetailModalKpi {
  label: string;
  value: string;
  valueColor?: string;
  title?: string;
  compact?: boolean;
}

interface DetailModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  metaLine?: string;
  badgeText?: string;
  badgeClassName?: string;
  icon?: ReactNode;
  initials?: string;
  kpis?: DetailModalKpi[];
  footerActions?: ReactNode;
  maxWidth?: number;
  children: ReactNode;
}

export function DetailModal({
  open,
  onClose,
  title,
  subtitle,
  metaLine,
  badgeText,
  badgeClassName = 'pill badge-active',
  icon,
  initials,
  kpis = [],
  footerActions,
  maxWidth = 760,
  children,
}: DetailModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        background: 'rgba(26, 46, 64, 0.45)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        zIndex: 70,
      }}
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        style={{
          width: '92vw',
          maxWidth,
          maxHeight: '88vh',
          background: 'var(--pos-surface)',
          border: '1px solid var(--pos-border)',
          borderRadius: 16,
          boxShadow: '0 24px 48px rgba(26, 46, 64, 0.24)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        {/* 1. Header */}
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
                width: 46,
                height: 46,
                borderRadius: '50%',
                background: 'var(--pos-navy)',
                color: '#FFFFFF',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontWeight: 800,
                fontSize: 15,
                flexShrink: 0,
              }}
            >
              {icon || initials || title.slice(0, 2).toUpperCase()}
            </div>
            <div style={{ minWidth: 0 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <h2 style={{ fontSize: 18, fontWeight: 800, color: 'var(--pos-charcoal)', margin: 0 }}>
                  {title}
                </h2>
                {badgeText && <span className={badgeClassName}>{badgeText}</span>}
              </div>
              {subtitle && (
                <div style={{ fontSize: 12.5, color: 'var(--pos-muted)', marginTop: 2 }}>
                  {subtitle}
                </div>
              )}
              {metaLine && (
                <div style={{ fontSize: 11.5, color: 'var(--pos-muted)', marginTop: 2 }}>
                  {metaLine}
                </div>
              )}
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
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

        {/* Scrollable Body: 2. KPI Chips + 3. Grouped Info Cards */}
        <div style={{ padding: '18px 22px', overflowY: 'auto', background: 'var(--pos-bg)', flex: 1 }}>
          {kpis.length > 0 && (
            <div className="profile-kpi-grid">
              {kpis.map((k) => (
                <div key={k.label} className="kpi-chip" title={k.title || k.value}>
                  <div
                    style={{
                      fontSize: 10,
                      fontWeight: 700,
                      color: 'var(--pos-muted)',
                      letterSpacing: '0.07em',
                      textTransform: 'uppercase',
                    }}
                  >
                    {k.label}
                  </div>
                  <div
                    className="tabular"
                    style={{
                      fontSize: k.compact ? '0.78rem' : 14,
                      fontWeight: 800,
                      color: k.valueColor || 'var(--pos-charcoal)',
                      marginTop: 4,
                      wordBreak: k.compact ? 'break-all' : 'normal',
                    }}
                  >
                    {k.value}
                  </div>
                </div>
              ))}
            </div>
          )}

          <div style={{ display: 'grid', gap: 14 }}>{children}</div>
        </div>

        {/* 4. Sticky Footer Bar */}
        <div
          style={{
            padding: '12px 22px',
            borderTop: '1px solid var(--pos-border)',
            background: 'var(--pos-surface)',
            display: 'flex',
            justifyContent: 'flex-end',
            alignItems: 'center',
            gap: 10,
            flexWrap: 'wrap',
          }}
        >
          {footerActions}
          <button type="button" className="btn btn-outline" onClick={onClose}>
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
