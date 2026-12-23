export const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:4000';

async function apiFetch<T>(path: string, options: RequestInit = {}, token?: string | null): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_URL}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data as T;
}

export const adminApi = {
  login: (phone: string, password: string) =>
    apiFetch<{ token: string; user: any }>('/api/auth/login', {
      method: 'POST',
      headers: { 'x-portal-role': 'LOCATION_ADMIN' },
      body: JSON.stringify({ phone, password }),
    }),
  logout: (token: string) => apiFetch('/api/auth/logout', { method: 'POST' }, token),
  me: (token: string) => apiFetch<{ user: any }>('/api/auth/me', {}, token),

  getDashboard: (token: string) => apiFetch<any>('/api/admin/dashboard', {}, token),

  getBookings: (token: string, filters: { status?: string; search?: string; dateFrom?: string; dateTo?: string }) => {
    const p = new URLSearchParams();
    if (filters.status) p.set('status', filters.status);
    if (filters.search) p.set('search', filters.search);
    if (filters.dateFrom) p.set('dateFrom', filters.dateFrom);
    if (filters.dateTo) p.set('dateTo', filters.dateTo);
    const qs = p.toString();
    return apiFetch<{ bookings: any[] }>(`/api/admin/bookings${qs ? `?${qs}` : ''}`, {}, token);
  },

  acceptBooking: (token: string, id: string) =>
    apiFetch<{ booking: any }>(`/api/admin/bookings/${id}/accept`, { method: 'POST' }, token),

  rejectBooking: (token: string, id: string, reason: string) =>
    apiFetch<{ booking: any }>(`/api/admin/bookings/${id}/reject`, { method: 'POST', body: JSON.stringify({ reason }) }, token),

  decideCancellation: (token: string, id: string, approve: boolean, note?: string) =>
    apiFetch<{ booking: any }>(`/api/admin/bookings/${id}/cancellation-decision`, { method: 'POST', body: JSON.stringify({ approve, note }) }, token),

  updateDelivery: (token: string, id: string, payload: { status: string; vehicleId?: string | null; driverId?: string | null; deliverySlotId?: string | null; note?: string }) =>
    apiFetch<{ booking: any }>(`/api/admin/bookings/${id}/delivery`, { method: 'POST', body: JSON.stringify(payload) }, token),

  getDeliveryResources: (token: string) =>
    apiFetch<{ vehicles: any[]; drivers: any[]; slots: any[] }>('/api/admin/delivery-resources', {}, token),

  getInventory: (token: string, filters: { categoryId?: string; search?: string; lowStockOnly?: boolean }) => {
    const p = new URLSearchParams();
    if (filters.categoryId) p.set('categoryId', filters.categoryId);
    if (filters.search) p.set('search', filters.search);
    if (filters.lowStockOnly) p.set('lowStockOnly', 'true');
    const qs = p.toString();
    return apiFetch<{ items: any[]; categories: any[] }>(`/api/admin/inventory${qs ? `?${qs}` : ''}`, {}, token);
  },

  adjustInventory: (token: string, payload: { godownProductId: string; deltaQty: number; reason: string }) =>
    apiFetch('/api/admin/inventory/adjust', { method: 'POST', body: JSON.stringify(payload) }, token),

  getLedger: (token: string) => apiFetch<{ ledger: any[] }>('/api/admin/inventory/ledger', {}, token),

  getCategories: (token: string) => apiFetch<{ categories: any[] }>('/api/admin/categories', {}, token),
  createProduct: (token: string, payload: any) =>
    apiFetch<{ productId: string; sku: string; items: any[] }>('/api/admin/products', {
      method: 'POST',
      body: JSON.stringify(payload),
    }, token),

  getCustomers: (token: string, search?: string) =>
    apiFetch<{ customers: any[] }>(`/api/admin/customers${search ? `?search=${encodeURIComponent(search)}` : ''}`, {}, token),

  getCustomerBookings: (token: string, customerId: string) =>
    apiFetch<{ bookings: any[] }>(`/api/admin/customers/${customerId}/bookings`, {}, token),

  getComplaints: (token: string, filters?: { status?: string; search?: string }) => {
    const p = new URLSearchParams();
    if (filters?.status) p.set('status', filters.status);
    if (filters?.search) p.set('search', filters.search);
    const qs = p.toString();
    return apiFetch<{ complaints: any[] }>(`/api/admin/complaints${qs ? `?${qs}` : ''}`, {}, token);
  },
  updateComplaint: (token: string, id: string, status: string, resolutionNotes: string) =>
    apiFetch<{ complaint: any }>(`/api/admin/complaints/${id}`, { method: 'PATCH', body: JSON.stringify({ status, resolutionNotes }) }, token),
  sendComplaintMessage: (token: string, id: string, message: string) =>
    apiFetch<{ complaint: any }>(`/api/admin/complaints/${id}/messages`, {
      method: 'POST',
      body: JSON.stringify({ message }),
    }, token),

  getNotifications: (token: string) => apiFetch<{ notifications: any[] }>('/api/admin/notifications', {}, token),
  getAuditLogs: (token: string) => apiFetch<{ logs: any[] }>('/api/admin/audit-logs', {}, token),
  getInvoice: (token: string, bookingId: string) =>
    apiFetch<{ invoice: any }>(`/api/admin/invoices/${bookingId}`, {}, token),

  // Multi-Branch POS Invoices, Due Collections & Returns (/api/v1/invoices)
  getPosContext: (token: string) =>
    apiFetch<any>('/api/v1/invoices/pos-context', {}, token),
  createPosInvoice: (token: string, payload: any) =>
    apiFetch<{ invoice: any }>('/api/v1/invoices', {
      method: 'POST',
      body: JSON.stringify(payload),
    }, token),
  getPosInvoices: (token: string) =>
    apiFetch<{ invoices: any[] }>('/api/v1/invoices', {}, token),
  getPosInvoice: (token: string, id: string) =>
    apiFetch<{ invoice: any }>(`/api/v1/invoices/${id}`, {}, token),
  getDueSummary: (token: string) =>
    apiFetch<{ customers: any[] }>('/api/v1/invoices/due-summary', {}, token),
  collectInstallment: (
    token: string,
    invoiceId: string,
    payload: {
      customerId: string;
      paymentMode: string;
      amountPaise: number;
      referenceNo?: string | null;
      notes?: string | null;
    }
  ) =>
    apiFetch<{ invoice: any }>(`/api/v1/invoices/${invoiceId}/payments`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }, token),
  processReturn: (
    token: string,
    invoiceId: string,
    payload: {
      invoiceItemId: string;
      returnQty: number;
      refundMode?: string | null;
      reason: string;
    }
  ) =>
    apiFetch<{ invoice: any }>(`/api/v1/invoices/${invoiceId}/returns`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }, token),
  updateCustomerBilling: (
    token: string,
    customerId: string,
    payload: { customerType?: 'DAILY' | 'MONTHLY'; creditLimitPaise?: number }
  ) =>
    apiFetch<{ customer: any }>(`/api/v1/invoices/customers/${customerId}/billing`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }, token),
};

export function rupeesInputToPaise(raw: string): number {
  const cleaned = raw.replace(/[^0-9.]/g, '').trim();
  if (!cleaned) return 0;
  const [wholePart = '0', fracPart = ''] = cleaned.split('.');
  const whole = Number.parseInt(wholePart || '0', 10) || 0;
  const fracPadded = (fracPart + '00').slice(0, 2);
  const frac = Number.parseInt(fracPadded, 10) || 0;
  return whole * 100 + frac;
}

export function formatRupees(paise: number | undefined | null): string {
  const safe = Number(paise ?? 0);
  const val = Number.isFinite(safe) ? safe / 100 : 0;
  return `₹${val.toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function exportRowsToCsv(filename: string, headers: string[], rows: (string | number)[][]) {
  const esc = (v: string | number) => `"${String(v).replace(/"/g, '""')}"`;
  const csv = [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function formatBaseQty(millis: number, unit: string): string {
  const val = millis / 1000;
  return `${Number.isInteger(val) ? val : val.toFixed(2).replace(/\.?0+$/, '')} ${unit}`;
}
