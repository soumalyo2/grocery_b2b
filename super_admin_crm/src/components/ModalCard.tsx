import React, { useEffect, useId, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, Copy, X } from 'lucide-react';

export type ModalCardSize = 'sm' | 'md' | 'lg' | 'xl';

const SIZE_MAX_WIDTH: Record<ModalCardSize, number> = {
  sm: 520,
  md: 720,
  lg: 960,
  xl: 1080,
};

const modalStack: string[] = [];
let previousBodyOverflow = '';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'textarea:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

/**
 * Global Centered Modal Card Standard.
 * Supports nested modal stacking, Tab focus trapping, focus restoration,
 * copyable short-code pill, and inline unsaved-changes guard (zero window.confirm).
 */
export function ModalCard({
  open,
  isOpen,
  onClose,
  size = 'md',
  title,
  subtitle,
  codeBadge,
  code,
  statusPill,
  statusBadge,
  icon,
  children,
  footerLeft,
  footerRight,
  isDirty = false,
  closeOnBackdrop = true,
  closeOnEsc = true,
}: {
  open?: boolean;
  isOpen?: boolean;
  onClose: () => void;
  size?: ModalCardSize;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  codeBadge?: React.ReactNode;
  code?: string;
  statusPill?: React.ReactNode;
  statusBadge?: React.ReactNode;
  icon?: React.ReactNode;
  children: React.ReactNode;
  footerLeft?: React.ReactNode;
  footerRight?: React.ReactNode;
  isDirty?: boolean;
  closeOnBackdrop?: boolean;
  closeOnEsc?: boolean;
}) {
  const visible = isOpen ?? open ?? true;
  const modalId = useId();
  const titleId = useId();
  const subtitleId = useId();

  const cardRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  const onCloseRef = useRef(onClose);
  const isDirtyRef = useRef(isDirty);

  const [depth, setDepth] = useState(0);
  const [copied, setCopied] = useState(false);
  const [showDiscardGuard, setShowDiscardGuard] = useState(false);

  onCloseRef.current = onClose;
  isDirtyRef.current = isDirty;

  const requestClose = () => {
    if (isDirtyRef.current) {
      setShowDiscardGuard(true);
      return;
    }
    onCloseRef.current?.();
  };

  useEffect(() => {
    if (!visible) {
      setShowDiscardGuard(false);
      setCopied(false);
      return;
    }

    triggerRef.current = document.activeElement as HTMLElement | null;

    if (modalStack.length === 0) {
      previousBodyOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }

    const currentDepth = modalStack.length;
    modalStack.push(modalId);
    setDepth(currentDepth);

    const raf = requestAnimationFrame(() => {
      const card = cardRef.current;
      if (!card) return;
      const firstFocusable = card.querySelector<HTMLElement>(FOCUSABLE_SELECTOR);
      (firstFocusable || card).focus({ preventScroll: true });
    });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (modalStack[modalStack.length - 1] !== modalId) return;

      if (event.key === 'Escape' && closeOnEsc) {
        event.preventDefault();
        requestClose();
        return;
      }

      if (event.key === 'Tab') {
        const card = cardRef.current;
        if (!card) return;
        const focusables = Array.from(card.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
        if (focusables.length === 0) {
          event.preventDefault();
          return;
        }
        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        if (event.shiftKey && document.activeElement === first) {
          event.preventDefault();
          last.focus();
        } else if (!event.shiftKey && document.activeElement === last) {
          event.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      cancelAnimationFrame(raf);
      document.removeEventListener('keydown', handleKeyDown);

      const idx = modalStack.lastIndexOf(modalId);
      if (idx !== -1) modalStack.splice(idx, 1);

      if (modalStack.length === 0) {
        document.body.style.overflow = previousBodyOverflow;
      }

      if (triggerRef.current && typeof triggerRef.current.focus === 'function') {
        try {
          triggerRef.current.focus({ preventScroll: true });
        } catch {
          // ignore
        }
      }
    };
  }, [visible, modalId, closeOnEsc]);

  if (!visible || typeof document === 'undefined') return null;

  const displayCode = code ?? (typeof codeBadge === 'string' ? codeBadge : undefined);
  const displayStatus = statusBadge ?? statusPill;
  const hasFooter = Boolean(footerLeft || footerRight);

  const handleCopyCode = async () => {
    if (!displayCode) return;
    try {
      await navigator.clipboard.writeText(displayCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // ignore
    }
  };

  return createPortal(
    <div
      className="modal-card-overlay"
      style={{ zIndex: 1000 + depth * 10 }}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      aria-describedby={subtitle ? subtitleId : undefined}
      onMouseDown={(e) => {
        if (!closeOnBackdrop) return;
        if (e.target !== e.currentTarget) return;
        if (modalStack[modalStack.length - 1] !== modalId) return;
        requestClose();
      }}
    >
      <div
        ref={cardRef}
        tabIndex={-1}
        className="modal-card-shell"
        style={{ maxWidth: SIZE_MAX_WIDTH[size] }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-card-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0, flex: 1 }}>
            {icon && <div className="modal-card-icon">{icon}</div>}
            <div style={{ minWidth: 0, flex: 1 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <h3 id={titleId} className="modal-card-title">{title}</h3>
                {displayCode ? (
                  <button
                    type="button"
                    className="modal-card-code"
                    onClick={() => void handleCopyCode()}
                    title="Copy reference code"
                    style={{ display: 'inline-flex', alignItems: 'center', gap: 5, border: '1px solid var(--pos-border)', cursor: 'pointer' }}
                  >
                    <span>{displayCode}</span>
                    {copied ? <Check size={11} /> : <Copy size={11} />}
                  </button>
                ) : (
                  codeBadge && <span className="modal-card-code">{codeBadge}</span>
                )}
                {displayStatus}
              </div>
              {subtitle && (
                <div id={subtitleId} className="modal-card-subtitle">
                  {subtitle}
                </div>
              )}
            </div>
          </div>
          <button type="button" className="modal-card-close" aria-label="Close modal" onClick={requestClose}>
            <X size={16} />
          </button>
        </div>

        <div className="modal-card-body">{children}</div>

        {showDiscardGuard && (
          <div
            role="alert"
            style={{
              flexShrink: 0,
              display: 'flex',
              flexWrap: 'wrap',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 10,
              padding: '10px 20px',
              background: '#fdf3e1',
              borderTop: '1px solid #e7c27d',
              color: '#6f4910',
              fontSize: 12.5,
              fontWeight: 600,
            }}
          >
            <span>You have unsaved changes. Discard them and close?</span>
            <div style={{ display: 'flex', gap: 8 }}>
              <button type="button" className="btn btn-outline" onClick={() => setShowDiscardGuard(false)}>
                Keep Editing
              </button>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => {
                  setShowDiscardGuard(false);
                  onCloseRef.current?.();
                }}
              >
                Discard & Close
              </button>
            </div>
          </div>
        )}

        {hasFooter && (
          <div className="modal-card-footer">
            <div>{footerLeft}</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
              {footerRight}
            </div>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
}
