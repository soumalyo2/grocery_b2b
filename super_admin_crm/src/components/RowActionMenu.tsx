import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { MoreHorizontal } from 'lucide-react';

export interface RowActionItem {
  label: string;
  icon?: React.ReactNode;
  danger?: boolean;
  disabled?: boolean;
  onClick: () => void;
}

export function RowActionMenu({ items }: { items: RowActionItem[] }) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState<{ top: number; left: number; flipUp: boolean }>({
    top: 0,
    left: 0,
    flipUp: false,
  });
  const btnRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDocClick = (e: MouseEvent) => {
      if (
        menuRef.current &&
        !menuRef.current.contains(e.target as Node) &&
        btnRef.current &&
        !btnRef.current.contains(e.target as Node)
      ) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    const onScroll = () => setOpen(false);
    document.addEventListener('mousedown', onDocClick);
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open]);

  function toggleMenu() {
    if (open) {
      setOpen(false);
      return;
    }
    const rect = btnRef.current?.getBoundingClientRect();
    if (!rect) return;
    const estimatedHeight = items.length * 36 + 16;
    const flipUp = window.innerHeight - rect.bottom < estimatedHeight + 16;
    setCoords({
      top: flipUp ? rect.top - 6 : rect.bottom + 6,
      left: Math.min(window.innerWidth - 208, Math.max(12, rect.right - 196)),
      flipUp,
    });
    setOpen(true);
  }

  return (
    <>
      <button
        ref={btnRef}
        type="button"
        className="btn btn-outline"
        style={{ padding: '4px 8px', minWidth: 30 }}
        aria-label="More actions"
        onClick={toggleMenu}
      >
        <MoreHorizontal size={15} />
      </button>
      {open &&
        createPortal(
          <div
            ref={menuRef}
            className="portal-action-menu"
            style={{
              position: 'fixed',
              top: coords.top,
              left: coords.left,
              transform: coords.flipUp ? 'translateY(-100%)' : 'none',
              zIndex: 1200,
              minWidth: 196,
              background: 'var(--pos-surface)',
              border: '1px solid var(--pos-border)',
              borderRadius: 10,
              boxShadow: '0 10px 28px rgba(26, 46, 64, 0.18)',
              padding: 6,
              display: 'grid',
              gap: 2,
            }}
          >
            {items.map((it, idx) => (
              <button
                key={idx}
                type="button"
                disabled={it.disabled}
                onClick={() => {
                  setOpen(false);
                  it.onClick();
                }}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                  width: '100%',
                  textAlign: 'left',
                  padding: '7px 10px',
                  borderRadius: 7,
                  border: 'none',
                  background: 'transparent',
                  color: it.danger ? 'var(--pos-due)' : 'var(--pos-charcoal)',
                  fontSize: 12.5,
                  fontWeight: 600,
                  cursor: it.disabled ? 'not-allowed' : 'pointer',
                  opacity: it.disabled ? 0.5 : 1,
                }}
              >
                {it.icon}
                <span>{it.label}</span>
              </button>
            ))}
          </div>,
          document.body
        )}
    </>
  );
}
