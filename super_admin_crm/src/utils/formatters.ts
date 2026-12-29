export function fmtInrPaise(paise: number | undefined | null): string {
  const num = Number(paise ?? 0) / 100;
  const abs = Math.abs(num).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return num < 0 ? `-₹${abs}` : `₹${abs}`;
}

export function fmtSignedInrPaise(paise: number | undefined | null): string {
  const num = Number(paise ?? 0) / 100;
  const abs = Math.abs(num).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  if (num > 0) return `+₹${abs}`;
  if (num < 0) return `-₹${abs}`;
  return '₹0.00';
}

export function fmtDateIn(raw?: string | null): string {
  if (!raw) return '—';
  const norm = raw.includes('T')
    ? raw.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(raw)
      ? raw
      : `${raw}Z`
    : `${raw.replace(' ', 'T')}Z`;
  const d = new Date(norm);
  if (Number.isNaN(d.getTime())) return raw;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d);
}

export function fmtDateTimeTwoLine(raw?: string | null, withSeconds = false): { date: string; time: string } {
  if (!raw) return { date: '—', time: '' };
  const norm = raw.includes('T')
    ? raw.endsWith('Z') || /[+-]\d{2}:\d{2}$/.test(raw)
      ? raw
      : `${raw}Z`
    : `${raw.replace(' ', 'T')}Z`;
  const d = new Date(norm);
  if (Number.isNaN(d.getTime())) return { date: raw, time: '' };
  const date = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d);
  const time = new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    hour: '2-digit',
    minute: '2-digit',
    ...(withSeconds ? { second: '2-digit' } : {}),
    hour12: true,
  }).format(d);
  return { date, time: withSeconds ? `${time} IST` : time };
}

export function fmtDayMonthShort(yyyyMmDd: string): string {
  const parts = String(yyyyMmDd || '').split('-');
  if (parts.length !== 3) return yyyyMmDd;
  return `${parts[2]}/${parts[1]}`;
}

export function pluralizeUnit(unit: string): string {
  const clean = (unit || 'Unit').trim();
  const title = clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase();
  if (/(ch|sh|x|s|z)$/i.test(title)) return `${title}es`;
  return `${title}s`;
}

export function formatUnitQty(qty: number, unit: string): string {
  const n = Number(qty || 0);
  const clean = (unit || 'Unit').trim();
  const title = clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase();
  return Math.abs(n) === 1 ? `${n} ${title}` : `${n} ${pluralizeUnit(title)}`;
}

export function formatWeightKg(value: number, isGrams = false): string {
  const kg = isGrams ? Number(value || 0) / 1000 : Number(value || 0);
  return `${kg.toLocaleString('en-IN', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} kg`;
}

export function stripNameSuffix(name?: string | null): string {
  if (!name) return '—';
  return name
    .replace(/\s*\((Super Admin|Hub Admin|Godown Admin|Location Admin|Howrah Admin|Kolkata Admin|North 24 Parganas Admin)\)/gi, '')
    .trim();
}

export const ROLE_LABELS: Record<string, string> = {
  SUPER_ADMIN: 'Super Admin',
  LOCATION_ADMIN: 'Hub Admin',
  GODOWN_STAFF: 'Godown Staff',
  STAFF: 'Counter Staff',
  CUSTOMER: 'Customer',
};

export const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  WALKIN_CASH: 'Walk-In Cash',
  REGULAR_B2B: 'Regular B2B',
  CREDIT_B2B: 'Credit B2B',
  HORECA: 'HoReCa',
  DAILY: 'Regular B2B',
  MONTHLY: 'Credit B2B',
};

export const BOOKING_STATUS_META: Record<string, { label: string; badgeClass: string }> = {
  PENDING: { label: 'Pending', badgeClass: 'badge-preparing' },
  ACCEPTED: { label: 'Accepted', badgeClass: 'badge-packed' },
  PREPARING: { label: 'Preparing', badgeClass: 'badge-preparing' },
  PACKED: { label: 'Packed', badgeClass: 'badge-packed' },
  VEHICLE_ASSIGNED: { label: 'Vehicle Assigned', badgeClass: 'badge-transit' },
  OUT_FOR_DELIVERY: { label: 'Out for Delivery', badgeClass: 'badge-transit' },
  DELIVERED: { label: 'Delivered', badgeClass: 'badge-delivered' },
  REJECTED: { label: 'Rejected', badgeClass: 'badge-due' },
  CANCELLED: { label: 'Cancelled', badgeClass: 'badge-due' },
  CANCELLATION_REQUESTED: { label: 'Cancel Requested', badgeClass: 'badge-due' },
};

export const TRUCK_STATUS_META: Record<string, { label: string; badgeClass: string }> = {
  DRAFT: { label: 'Draft', badgeClass: 'badge-muted' },
  IN_TRANSIT: { label: 'In Transit', badgeClass: 'badge-transit' },
  PARTIALLY_RECEIVED: { label: 'Partially Received', badgeClass: 'badge-preparing' },
  DISCREPANCY: { label: 'Discrepancy', badgeClass: 'badge-due' },
  REFUSED: { label: 'Refused', badgeClass: 'badge-due' },
  COMPLETED: { label: 'Completed', badgeClass: 'badge-delivered' },
  ARRIVED: { label: 'Arrived', badgeClass: 'badge-packed' },
  UNLOADING: { label: 'Unloading', badgeClass: 'badge-preparing' },
  COUNTED_BY_STAFF: { label: 'Count Submitted', badgeClass: 'badge-packed' },
  RECOUNT_REQUESTED: { label: 'Recount Requested', badgeClass: 'badge-due' },
  RECEIVED: { label: 'GRN Approved', badgeClass: 'badge-delivered' },
};

export const COMPLAINT_STATUS_META: Record<string, { label: string; badgeClass: string }> = {
  OPEN: { label: 'Open', badgeClass: 'badge-due' },
  IN_REVIEW: { label: 'In Review', badgeClass: 'badge-preparing' },
  ESCALATED: { label: 'Escalated', badgeClass: 'badge-due' },
  RESOLVED: { label: 'Resolved', badgeClass: 'badge-delivered' },
};
