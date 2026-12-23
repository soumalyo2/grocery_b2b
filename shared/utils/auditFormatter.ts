export type AuditTone = 'sage' | 'teal' | 'amber' | 'terracotta' | 'neutral';

export interface FormattedAction {
  label: string;
  tone: AuditTone;
}

export interface FormattedAuditDetails {
  summary: string;
  chips: { label: string; value: string }[];
  entityRef: string | null;
  prettyRaw: string | null;
}

const ACTION_MAP: Record<string, FormattedAction> = {
  BOOKING_CREATED: { label: 'New Booking', tone: 'sage' },
  BOOKING_ACCEPTED: { label: 'Booking Accepted', tone: 'sage' },
  BOOKING_REJECTED: { label: 'Booking Rejected', tone: 'terracotta' },
  BOOKING_CANCELLED: { label: 'Booking Cancelled', tone: 'terracotta' },
  BOOKING_OVERRIDDEN: { label: 'Booking Override', tone: 'amber' },
  DELIVERY_STATUS_UPDATED: { label: 'Delivery Updated', tone: 'teal' },
  DELIVERY_UPDATED: { label: 'Delivery Updated', tone: 'teal' },
  GODOWN_PRODUCT_CONFIG_UPDATED: { label: 'Product Visibility', tone: 'amber' },
  PRODUCT_CREATED: { label: 'New Product', tone: 'sage' },
  PRODUCT_HUB_ASSIGNED: { label: 'Hub Assigned', tone: 'teal' },
  STOCK_ADJUSTED: { label: 'Stock Adjusted', tone: 'amber' },
  STOCK_TRANSFERRED: { label: 'Stock Transferred', tone: 'teal' },
  COMPLAINT_CREATED: { label: 'New Complaint', tone: 'terracotta' },
  COMPLAINT_UPDATED: { label: 'Complaint Updated', tone: 'teal' },
  COMPLAINT_MESSAGE_SENT: { label: 'Complaint Reply', tone: 'teal' },
  ADMIN_LOGIN: { label: 'Admin Signed In', tone: 'neutral' },
  CUSTOMER_LOGIN_OTP: { label: 'Customer Signed In', tone: 'neutral' },
  CUSTOMER_PASSWORD_RESET: { label: 'Password Reset by Super Admin', tone: 'amber' },
  CUSTOMER_ACCOUNT_DELETED: { label: 'Account Deleted / Archived', tone: 'terracotta' },
};

export const AUDIT_ACTION_OPTIONS: { value: string; label: string }[] = [
  { value: '', label: 'All Actions' },
  { value: 'BOOKING_CREATED', label: 'New Booking' },
  { value: 'BOOKING_ACCEPTED', label: 'Booking Accepted' },
  { value: 'BOOKING_REJECTED', label: 'Booking Rejected' },
  { value: 'DELIVERY_STATUS_UPDATED', label: 'Delivery Updated' },
  { value: 'GODOWN_PRODUCT_CONFIG_UPDATED', label: 'Product Visibility' },
  { value: 'PRODUCT_CREATED', label: 'New Product' },
  { value: 'STOCK_ADJUSTED', label: 'Stock Adjusted' },
  { value: 'COMPLAINT_CREATED', label: 'New Complaint' },
  { value: 'COMPLAINT_UPDATED', label: 'Complaint Updated' },
  { value: 'ADMIN_LOGIN', label: 'Admin Signed In' },
  { value: 'CUSTOMER_LOGIN_OTP', label: 'Customer Signed In' },
  { value: 'CUSTOMER_PASSWORD_RESET', label: 'Password Reset by Super Admin' },
  { value: 'CUSTOMER_ACCOUNT_DELETED', label: 'Account Deleted / Archived' },
];

export function toTitleCase(input: string): string {
  return input
    .toLowerCase()
    .split(/[_\s]+/)
    .filter(Boolean)
    .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
    .join(' ');
}

export function formatActionLabel(action: string): FormattedAction {
  if (ACTION_MAP[action]) return ACTION_MAP[action];
  return { label: toTitleCase(action || 'Event'), tone: 'neutral' };
}

export function formatRoleLabel(role: string): string {
  if (role === 'SUPER_ADMIN') return 'Super Admin';
  if (role === 'LOCATION_ADMIN') return 'Hub Admin';
  if (role === 'CUSTOMER') return 'Customer';
  return toTitleCase(role || '');
}

export function formatEntityLabel(entityType: string): string {
  if (entityType === 'BOOKING') return 'Order';
  if (entityType === 'COMPLAINT') return 'Complaint';
  if (entityType === 'USER') return 'Account';
  if (entityType === 'GODOWN_PRODUCT') return 'Hub Product';
  if (entityType === 'PRODUCT') return 'Product';
  return toTitleCase(entityType || '');
}

function formatPaiseInr(paise: unknown): string | null {
  const num = Number(paise);
  if (!Number.isFinite(num)) return null;
  return `₹${(num / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

function formatPhone(raw: unknown): string {
  const digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.length === 10) {
    return `+91 ${digits.slice(0, 5)} ${digits.slice(5)}`;
  }
  return String(raw ?? '');
}

function extractBookingRef(obj: Record<string, unknown>, rawText: string): string | null {
  const candidate = obj.bookingNumber ?? obj.orderNumber ?? obj.bookingRef;
  if (typeof candidate === 'string' && candidate.trim()) return candidate.trim();
  const match = rawText.match(/\bBG-[A-Z0-9-]+\b/i);
  return match ? match[0] : null;
}

export function formatAuditDetails(action: string, rawDetails: unknown): FormattedAuditDetails {
  if (rawDetails === null || rawDetails === undefined || rawDetails === '') {
    return { summary: 'No additional details', chips: [], entityRef: null, prettyRaw: null };
  }

  let parsed: Record<string, unknown> | null = null;
  let prettyRaw: string | null = null;

  if (typeof rawDetails === 'object' && !Array.isArray(rawDetails)) {
    parsed = rawDetails as Record<string, unknown>;
    prettyRaw = JSON.stringify(parsed, null, 2);
  } else if (typeof rawDetails === 'string') {
    const trimmed = rawDetails.trim();
    try {
      const json = JSON.parse(trimmed);
      if (json && typeof json === 'object' && !Array.isArray(json)) {
        parsed = json as Record<string, unknown>;
        prettyRaw = JSON.stringify(parsed, null, 2);
      } else {
        return { summary: trimmed, chips: [], entityRef: null, prettyRaw: trimmed };
      }
    } catch {
      const match = trimmed.match(/\bBG-[A-Z0-9-]+\b/i);
      return { summary: trimmed, chips: [], entityRef: match ? match[0] : null, prettyRaw: trimmed };
    }
  }

  if (!parsed) {
    return { summary: String(rawDetails), chips: [], entityRef: null, prettyRaw: String(rawDetails) };
  }

  const rawText = prettyRaw || '';
  const entityRef = extractBookingRef(parsed, rawText);
  const chips: { label: string; value: string }[] = [];

  if (action === 'BOOKING_CREATED') {
    const total = formatPaiseInr(parsed.grandTotalPaise ?? parsed.totalPaise);
    const ref = entityRef ? `Order ${entityRef}` : 'Order';
    return {
      summary: total ? `${ref} placed · ${total}` : `${ref} placed`,
      chips: total ? [{ label: 'Total', value: total }] : [],
      entityRef,
      prettyRaw,
    };
  }

  if (action === 'BOOKING_ACCEPTED') {
    const ref = entityRef ? `Order ${entityRef}` : 'Order';
    return {
      summary: `${ref} accepted for dispatch`,
      chips: [],
      entityRef,
      prettyRaw,
    };
  }

  if (action === 'BOOKING_REJECTED' || action === 'BOOKING_CANCELLED') {
    const ref = entityRef ? `Order ${entityRef}` : 'Order';
    const reason = parsed.reason ? ` — "${String(parsed.reason)}"` : '';
    return {
      summary: `${ref} ${action === 'BOOKING_REJECTED' ? 'rejected' : 'cancelled'}${reason}`,
      chips: [],
      entityRef,
      prettyRaw,
    };
  }

  if (action === 'DELIVERY_STATUS_UPDATED' || action === 'DELIVERY_UPDATED') {
    const statusLabel = parsed.status ? toTitleCase(String(parsed.status)) : 'Updated';
    const refPart = entityRef ? ` (${entityRef})` : '';
    if (parsed.vehicleNumber) chips.push({ label: 'Vehicle', value: String(parsed.vehicleNumber) });
    return {
      summary: `Marked as ${statusLabel}${refPart}`,
      chips,
      entityRef,
      prettyRaw,
    };
  }

  if (action === 'GODOWN_PRODUCT_CONFIG_UPDATED') {
    const parts: string[] = [];
    if (typeof parsed.isEnabled === 'boolean') {
      parts.push(parsed.isEnabled ? 'Enabled product at hub' : 'Disabled product at hub');
    }
    const rate = formatPaiseInr(parsed.ratePaise);
    if (rate) parts.push(`Rate: ${rate}`);
    if (parsed.salesUnit) parts.push(`Unit: ${String(parsed.salesUnit)}`);
    if (parsed.reason) parts.push(`"${String(parsed.reason)}"`);
    return {
      summary: parts.length > 0 ? parts.join(' · ') : 'Updated hub product configuration',
      chips,
      entityRef,
      prettyRaw,
    };
  }

  if (action === 'COMPLAINT_CREATED') {
    const cat = parsed.category ? toTitleCase(String(parsed.category)) : 'Issue';
    const refPart = entityRef ? ` on ${entityRef}` : '';
    return {
      summary: `Reported ${cat}${refPart}`,
      chips: [],
      entityRef,
      prettyRaw,
    };
  }

  if (action === 'COMPLAINT_UPDATED') {
    const statusLabel = parsed.status ? toTitleCase(String(parsed.status)) : 'Updated';
    const notes = parsed.resolutionNotes ? ` — "${String(parsed.resolutionNotes)}"` : '';
    return {
      summary: `Marked as ${statusLabel}${notes}`,
      chips: [],
      entityRef,
      prettyRaw,
    };
  }

  if (action === 'COMPLAINT_MESSAGE_SENT') {
    const refPart = entityRef ? ` on ${entityRef}` : '';
    return {
      summary: `${formatRoleLabel(String(parsed.senderRole || ''))} replied${refPart}`,
      chips: [],
      entityRef,
      prettyRaw,
    };
  }

  if (action === 'ADMIN_LOGIN' || action === 'CUSTOMER_LOGIN_OTP') {
    const phone = parsed.phone ? formatPhone(parsed.phone) : null;
    return {
      summary: phone ? `Phone: ${phone}` : 'Signed in',
      chips: [],
      entityRef,
      prettyRaw,
    };
  }

  if (action === 'CUSTOMER_PASSWORD_RESET') {
    const shop = String(parsed.shopName || 'Customer');
    const phone = parsed.phone ? formatPhone(parsed.phone) : '';
    const rsn = parsed.reason ? ` — "${String(parsed.reason)}"` : '';
    return {
      summary: `Password reset for ${shop}${phone ? ` (${phone})` : ''}${rsn}`,
      chips: [],
      entityRef,
      prettyRaw,
    };
  }

  if (action === 'CUSTOMER_ACCOUNT_DELETED') {
    const modeLabel = parsed.mode === 'ARCHIVED' ? 'Archived' : 'Deleted';
    const shop = String(parsed.shopName || 'Customer');
    const phone = parsed.phone ? formatPhone(parsed.phone) : '';
    const rsn = parsed.reason ? ` — "${String(parsed.reason)}"` : '';
    return {
      summary: `${modeLabel} ${shop}${phone ? ` (${phone})` : ''}${rsn}`,
      chips: [],
      entityRef,
      prettyRaw,
    };
  }

  // Generic key-value fallback (no raw JSON braces)
  const kvParts: string[] = [];
  for (const [k, v] of Object.entries(parsed)) {
    if (v === null || v === undefined || v === '') continue;
    if (k.toLowerCase().endsWith('paise')) {
      const formatted = formatPaiseInr(v);
      if (formatted) {
        kvParts.push(`${toTitleCase(k.replace(/paise$/i, ''))}: ${formatted}`);
        continue;
      }
    }
    kvParts.push(`${toTitleCase(k)}: ${String(v)}`);
  }

  return {
    summary: kvParts.join(' · ') || 'Event recorded',
    chips,
    entityRef,
    prettyRaw,
  };
}

export function normalizeUtcTimestamp(iso: string): string {
  const trimmed = (iso || '').trim();
  if (!trimmed) return trimmed;
  // SQLite CURRENT_TIMESTAMP / datetime('now') produces "YYYY-MM-DD HH:MM:SS" in UTC without Z
  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}/.test(trimmed)) {
    return `${trimmed.replace(' ', 'T')}Z`;
  }
  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?$/.test(trimmed)) {
    return `${trimmed}Z`;
  }
  return trimmed;
}

export function formatIstDateTime(iso: string): string {
  const date = new Date(normalizeUtcTimestamp(iso));
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date);
}

export function formatAuditTimestamp(iso: string): { short: string; full: string } {
  const date = new Date(normalizeUtcTimestamp(iso));
  if (Number.isNaN(date.getTime())) return { short: iso, full: iso };

  const full = formatIstDateTime(iso);
  const istDateFmt = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kolkata',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const sameDay = istDateFmt.format(date) === istDateFmt.format(new Date());

  const timeStr = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  }).format(date);

  if (sameDay) {
    return { short: `Today, ${timeStr}`, full };
  }

  const dayMonth = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: 'numeric',
    month: 'short',
  }).format(date);
  return { short: `${dayMonth}, ${timeStr}`, full };
}
