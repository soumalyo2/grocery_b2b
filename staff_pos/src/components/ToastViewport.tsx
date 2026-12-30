import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, Bell, CheckCircle2, Info, X, XCircle } from 'lucide-react';
import { cleanNotificationCopy, SeenNotificationTracker } from '../../../shared/utils/notificationFormat';

export type ToastTone = 'success' | 'info' | 'warning' | 'error';

export interface ToastItem {
  id: string;
  tone: ToastTone;
  title: string;
  body?: string;
  timeLabel?: string;
  onClick?: () => void;
}

const TONE_META: Record<ToastTone, { bg: string; fg: string; Icon: any }> = {
  success: { bg: 'rgba(93, 114, 96, 0.14)', fg: '#5D7260', Icon: CheckCircle2 },
  info: { bg: 'rgba(75, 107, 136, 0.14)', fg: '#4B6B88', Icon: Info },
  warning: { bg: 'rgba(200, 146, 65, 0.16)', fg: '#C89241', Icon: AlertTriangle },
  error: { bg: 'rgba(180, 67, 50, 0.14)', fg: '#B44332', Icon: XCircle },
};

export function useToastManager() {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const trackerRef = useRef(new SeenNotificationTracker(400));

  const dismiss = useCallback((id: string) => {
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }, []);

  const push = useCallback((item: Omit<ToastItem, 'id'> & { id?: string }) => {
    const id = item.id || `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => {
      const next = [{ ...item, id, timeLabel: item.timeLabel || 'Just now' }, ...prev.filter((t) => t.id !== id)];
      return next.slice(0, 4);
    });
    return id;
  }, []);

  const reset = useCallback(() => {
    trackerRef.current.reset();
    setToasts([]);
  }, []);

  const ingestNotifications = useCallback(
    (
      items: Array<{ id: string; title: string; message?: string; details?: string; tone?: ToastTone; isRead?: boolean }>,
      onOpenItem?: (item: any) => void,
      onOpenSummary?: () => void
    ) => {
      const fresh = trackerRef.current.filterNew(items);
      if (fresh.length === 0) return;

      if (fresh.length > 3) {
        const top2 = fresh.slice(0, 2);
        top2.forEach((n) => {
          push({
            id: `notif-${n.id}`,
            tone: n.tone || 'info',
            title: cleanNotificationCopy(n.title),
            body: cleanNotificationCopy(n.message || n.details || ''),
            onClick: onOpenItem ? () => onOpenItem(n) : undefined,
          });
        });
        push({
          id: `notif-burst-${Date.now()}`,
          tone: 'info',
          title: `+${fresh.length - 2} more new notifications`,
          body: 'Click to open notifications panel.',
          onClick: onOpenSummary,
        });
      } else {
        fresh.forEach((n) => {
          push({
            id: `notif-${n.id}`,
            tone: n.tone || 'info',
            title: cleanNotificationCopy(n.title),
            body: cleanNotificationCopy(n.message || n.details || ''),
            onClick: onOpenItem ? () => onOpenItem(n) : undefined,
          });
        });
      }
    },
    [push]
  );

  return {
    toasts,
    dismiss,
    push,
    reset,
    ingestNotifications,
    success: (title: string, body?: string) => push({ tone: 'success', title, body }),
    info: (title: string, body?: string) => push({ tone: 'info', title, body }),
    warning: (title: string, body?: string) => push({ tone: 'warning', title, body }),
    error: (title: string, body?: string) => push({ tone: 'error', title, body }),
  };
}

function ToastCard({ toast, onDismiss }: { toast: ToastItem; onDismiss: (id: string) => void }) {
  const [paused, setPaused] = useState(false);
  const duration = toast.tone === 'warning' || toast.tone === 'error' ? 6000 : 4000;

  useEffect(() => {
    if (paused) return;
    const t = setTimeout(() => onDismiss(toast.id), duration);
    return () => clearTimeout(t);
  }, [paused, duration, toast.id, onDismiss]);

  const meta = TONE_META[toast.tone] || TONE_META.info;
  const Icon = toast.id.startsWith('notif-') ? Bell : meta.Icon;

  return (
    <div
      className="toast-card"
      role={toast.tone === 'error' ? 'alert' : 'status'}
      aria-live="polite"
      tabIndex={0}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocus={() => setPaused(true)}
      onBlur={() => setPaused(false)}
      onClick={() => {
        if (toast.onClick) {
          toast.onClick();
          onDismiss(toast.id);
        }
      }}
      style={{ cursor: toast.onClick ? 'pointer' : 'default' }}
    >
      <div className="toast-icon-badge" style={{ background: meta.bg, color: meta.fg }}>
        <Icon size={16} />
      </div>
      <div className="toast-body">
        <div className="toast-top">
          <strong className="toast-title">{toast.title}</strong>
          <span className="toast-time">{toast.timeLabel || 'Just now'}</span>
        </div>
        {toast.body && <div className="toast-msg">{toast.body}</div>}
      </div>
      <button
        type="button"
        className="toast-close"
        aria-label="Dismiss notification"
        onClick={(e) => {
          e.stopPropagation();
          onDismiss(toast.id);
        }}
      >
        <X size={14} />
      </button>
    </div>
  );
}

export function ToastViewport({
  toasts,
  onDismiss,
}: {
  toasts: ToastItem[];
  onDismiss: (id: string) => void;
}) {
  if (toasts.length === 0) return null;
  return (
    <div className="toast-viewport" aria-label="Notifications">
      {toasts.slice(0, 4).map((t) => (
        <ToastCard key={t.id} toast={t} onDismiss={onDismiss} />
      ))}
    </div>
  );
}
