export function fmtInrPaise(paise: number | undefined | null): string {
  const num = Number(paise ?? 0) / 100;
  const absStr = Math.abs(num).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return num < 0 ? `-₹${absStr}` : `₹${absStr}`;
}

export function fmtSignedInrPaise(paise: number): string {
  const num = Number(paise || 0) / 100;
  const absStr = Math.abs(num).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  if (num > 0) return `+₹${absStr}`;
  if (num < 0) return `-₹${absStr}`;
  return '₹0.00';
}

export function fmtDateIn(raw?: string | null): string {
  if (!raw) return '—';
  const norm = raw.includes('T') ? (raw.endsWith('Z') ? raw : `${raw}Z`) : `${raw.replace(' ', 'T')}Z`;
  const d = new Date(norm);
  if (Number.isNaN(d.getTime())) return raw;
  return new Intl.DateTimeFormat('en-IN', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(d);
}

export function fmtDateTwoLine(raw?: string | null): { date: string; time: string } {
  if (!raw) return { date: '—', time: '' };
  const norm = raw.includes('T') ? (raw.endsWith('Z') ? raw : `${raw}Z`) : `${raw.replace(' ', 'T')}Z`;
  const d = new Date(norm);
  if (Number.isNaN(d.getTime())) return { date: raw, time: '' };
  return {
    date: new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).format(d),
    time: new Intl.DateTimeFormat('en-IN', {
      timeZone: 'Asia/Kolkata',
      hour: '2-digit',
      minute: '2-digit',
      hour12: true,
    }).format(d),
  };
}

export function pluralizeUnit(qty: number, unit: string): string {
  const clean = (unit || 'Unit').trim();
  const title = clean.charAt(0).toUpperCase() + clean.slice(1).toLowerCase();
  if (Math.abs(qty) === 1) return title;
  if (title.endsWith('s')) return title;
  return `${title}s`;
}

export function formatUnitQty(qty: number, unit: string): string {
  return `${qty} ${pluralizeUnit(qty, unit)}`;
}

export const ORDER_TYPE_LABELS: Record<string, string> = {
  WALK_IN: 'Walk-In',
  ADMIN_ASSISTED: 'Admin Assisted',
  DELIVERY: 'Delivery',
};

export const ACCOUNT_TYPE_LABELS: Record<string, string> = {
  WALKIN_CASH: 'Walk-In Cash',
  REGULAR_B2B: 'Regular B2B',
  CREDIT_B2B: 'Credit B2B',
  HORECA: 'HoReCa',
  DAILY: 'Regular B2B',
  MONTHLY: 'Credit B2B',
};

export const PAYMENT_MODE_LABELS: Record<string, string> = {
  CASH: 'Cash',
  UPI: 'UPI',
  BANK_TRANSFER: 'Bank Transfer',
  CHEQUE: 'Cheque',
  SPLIT: 'Split (Cash + UPI)',
  CREDIT_ADJUSTMENT: 'Credit Adjustment',
};

export const RECEIVING_STATUS_LABELS: Record<string, string> = {
  ARRIVED: 'Ready to Unload',
  UNLOADING: 'Unloading',
  COUNTED_BY_STAFF: 'Count Submitted',
  RECOUNT_REQUESTED: 'Recount Requested',
  RECEIVED: 'GRN Approved',
  DISCREPANCY: 'Discrepancy Flagged',
  REFUSED: 'Refused',
};

export async function compressImageToDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read image'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image'));
      img.onload = () => {
        const maxDim = 1280;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(String(reader.result));
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.75));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function dataUrlToBlob(dataUrl: string): Blob {
  const [meta, b64] = dataUrl.split(',');
  const mime = meta.match(/:(.*?);/)?.[1] || 'image/jpeg';
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return new Blob([arr], { type: mime });
}
