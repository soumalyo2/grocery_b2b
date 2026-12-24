import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';

export type ModalCardSize = 'sm' | 'md' | 'lg' | 'xl';

const SIZE_MAX_WIDTH: Record<ModalCardSize, number> = {
  sm: 520,
  md: 720,
  lg: 960,
  xl: 1080,
};

let openModalStackCount = 0;

/**
 * Global Centered Modal Card Standard (All Portals).
 * All inspect, create, edit, approve, import, and confirmation overlays must use ModalCard.
 * Slide-over drawers are disallowed across Super Admin, Hub Admin, and Godown Staff.
 */
export function ModalCard({
  open = true,
  onClose,
  size = 'md',
  title,
  subtitle,
  codeBadge,
  statusPill,
  icon,
  children,
  footerLeft,
  footerRight,
  isDirty = false,
}: {
  open?: boolean;
  onClose: () => void;
  size?: ModalCardSize;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  codeBadge?: React.ReactNode;
  statusPill?: React.ReactNode;
  icon?: React.ReactNode;
  children: React.ReactNode;
  footerLeft?: React.ReactNode;
  footerRight?: React.ReactNode;
  isDirty?: boolean;
}) {
  const cardRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);

  const attemptClose = () => {
    if (isDirty && !window.confirm('You have unsaved changes. Discard and close?')) {
      return;
    }
    onClose();
  };

  useEffect(() => {
    if (!open) return;
    triggerRef.current = document.activeElement as HTMLElement | null;
    openModalStackCount += 1;
    if (openModalStackCount === 1) {
      document.body.style.overflow = 'hidden';
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        attemptClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);

    // Focus card for accessibility
    const timer = setTimeout(() => {
      cardRef.current?.focus();
    }, 10);

    return () => {
      clearTimeout(timer);
      window.removeEventListener('keydown', onKeyDown);
      openModalStackCount = Math.max(0, openModalStackCount - 1);
      if (openModalStackCount === 0) {
        document.body.style.overflow = '';
      }
      triggerRef.current?.focus?.();
    };
  }, [open]);

  if (!open) return null;

  return createPortal(
    <div
      className="modal-card-overlay"
      role="dialog"
      aria-modal="true"
      onClick={attemptClose}
    >
      <div
        ref={cardRef}
        tabIndex={-1}
        className="modal-card-shell"
        style={{ maxWidth: SIZE_MAX_WIDTH[size] }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Zone 1: Fixed Header */}
        <div className="modal-card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: 1 }}>
            {icon && <div className="modal-card-icon">{icon}</div>}
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <h2 style={{ margin: 0, fontSize: 17, fontWeight: 800, color: 'inherit' }}>{title}</h2>
                {codeBadge}
                {statusPill}
              </div>
              {subtitle && (
                <div style={{ fontSize: 12.5, color: 'var(--pos-muted, var(--muted, #666B75))', marginTop: 3 }}>
                  {subtitle}
                </div>
              )}
            </div>
          </div>
          <button
            type="button"
            className="modal-card-close"
            onClick={attemptClose}
            aria-label="Close modal"
            title="Close (Esc)"
          >
            <X size={16} />
          </button>
        </div>

        {/* Zone 2: Scrollable Body */}
        <div className="modal-card-body">{children}</div>

        {/* Zone 3: Fixed Footer */}
        {(footerLeft || footerRight) && (
          <div className="modal-card-footer">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>{footerLeft}</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap', marginLeft: 'auto' }}>
              {footerRight}
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
