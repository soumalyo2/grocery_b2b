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

export const crmApi = {
  login: (phone: string, password: string) =>
    apiFetch<{ token: string; user: any }>('/api/auth/login', {
      method: 'POST',
      headers: { 'x-portal-role': 'SUPER_ADMIN' },
      body: JSON.stringify({ phone, password }),
    }),
  logout: (token: string) => apiFetch('/api/auth/logout', { method: 'POST' }, token),
  me: (token: string) => apiFetch<{ user: any }>('/api/auth/me', {}, token),

  getDashboard: (token: string, locationId?: string) =>
    apiFetch<{ metrics: any; recentBookings: any[]; recentLogs: any[] }>(
      `/api/super-admin/dashboard${locationId ? `?locationId=${locationId}` : ''}`,
      {},
      token
    ),

  getLocations: (token: string) => apiFetch<{ locations: any[] }>('/api/super-admin/locations', {}, token),
  setLocationStatus: (token: string, id: string, isActive: boolean) =>
    apiFetch(`/api/super-admin/locations/${id}/status`, { method: 'PATCH', body: JSON.stringify({ isActive }) }, token),

  getPincodes: (token: string) => apiFetch<{ pincodes: any[] }>('/api/super-admin/pincodes', {}, token),
  addPincode: (token: string, payload: { pincode: string; areaName: string; locationId: string; extraChargePaise: number }) =>
    apiFetch('/api/super-admin/pincodes', { method: 'POST', body: JSON.stringify(payload) }, token),

  getDeliveryRules: (token: string) => apiFetch<{ rules: any[] }>('/api/super-admin/delivery-rules', {}, token),
  updateDeliveryRule: (token: string, locationId: string, payload: any) =>
    apiFetch(`/api/super-admin/delivery-rules/${locationId}`, { method: 'PUT', body: JSON.stringify(payload) }, token),

  getAdmins: (token: string) => apiFetch<{ admins: any[] }>('/api/super-admin/admins', {}, token),
  createAdmin: (token: string, payload: any) =>
    apiFetch('/api/super-admin/admins', { method: 'POST', body: JSON.stringify(payload) }, token),
  updateAdmin: (token: string, id: string, payload: any) =>
    apiFetch(`/api/super-admin/admins/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }, token),
  resetAdminPassword: (token: string, id: string, newPassword: string) =>
    apiFetch(`/api/super-admin/admins/${id}/reset-password`, { method: 'POST', body: JSON.stringify({ newPassword }) }, token),

  getCustomers: (token: string, search?: string) =>
    apiFetch<{ customers: any[] }>(`/api/super-admin/customers${search ? `?search=${encodeURIComponent(search)}` : ''}`, {}, token),
  getCustomerBookings: (token: string, customerId: string) =>
    apiFetch<{ bookings: any[] }>(`/api/super-admin/customers/${customerId}/bookings`, {}, token),
  resetCustomerPassword: (token: string, customerId: string, payload: { newPassword: string; reason: string }) =>
    apiFetch<{ ok: boolean }>(`/api/super-admin/customers/${customerId}/reset-password`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }, token),
  deleteCustomer: (token: string, customerId: string, reason: string) =>
    apiFetch<{ mode: 'ARCHIVED' | 'HARD_DELETED'; bookingCount: number }>(`/api/super-admin/customers/${customerId}`, {
      method: 'DELETE',
      body: JSON.stringify({ reason }),
    }, token),

  getBookings: (token: string, filters: { locationId?: string; status?: string; search?: string }) => {
    const p = new URLSearchParams();
    if (filters.locationId) p.set('locationId', filters.locationId);
    if (filters.status) p.set('status', filters.status);
    if (filters.search) p.set('search', filters.search);
    const qs = p.toString();
    return apiFetch<{ bookings: any[] }>(`/api/super-admin/bookings${qs ? `?${qs}` : ''}`, {}, token);
  },
  overrideBooking: (token: string, id: string, newStatus: 'ACCEPTED' | 'REJECTED' | 'CANCELLED', reason: string) =>
    apiFetch<{ booking: any }>(`/api/super-admin/bookings/${id}/override`, { method: 'POST', body: JSON.stringify({ newStatus, reason }) }, token),

  getGodownProducts: (token: string, filters: { locationId?: string; search?: string; lowStockOnly?: boolean }) => {
    const p = new URLSearchParams();
    if (filters.locationId) p.set('locationId', filters.locationId);
    if (filters.search) p.set('search', filters.search);
    if (filters.lowStockOnly) p.set('lowStockOnly', 'true');
    const qs = p.toString();
    return apiFetch<{ items: any[]; categories: any[] }>(`/api/super-admin/catalog/godown-products${qs ? `?${qs}` : ''}`, {}, token);
  },
  getProductsOverview: (token: string) =>
    apiFetch<{ products: any[]; categories: any[] }>('/api/super-admin/catalog/products-overview', {}, token),
  createProduct: (token: string, payload: any) =>
    apiFetch<{ productId: string; sku: string; items: any[] }>('/api/super-admin/catalog/products', {
      method: 'POST',
      body: JSON.stringify(payload),
    }, token),
  assignProductToHub: (token: string, productId: string, payload: { locationId: string; initialStockQty: number; lowStockThreshold: number }) =>
    apiFetch<{ item: any }>(`/api/super-admin/catalog/products/${productId}/assign-hub`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }, token),
  updateGodownProduct: (token: string, godownProductId: string, payload: any) =>
    apiFetch<{ item: any }>(`/api/super-admin/catalog/godown-products/${godownProductId}`, { method: 'PATCH', body: JSON.stringify(payload) }, token),
  getRateHistory: (token: string, locationId?: string) =>
    apiFetch<{ history: any[] }>(`/api/super-admin/catalog/rate-history${locationId ? `?locationId=${locationId}` : ''}`, {}, token),

  adjustInventory: (token: string, payload: { locationId: string; godownProductId: string; deltaQty: number; reason: string }) =>
    apiFetch('/api/super-admin/inventory/adjust', { method: 'POST', body: JSON.stringify(payload) }, token),
  transferStock: (token: string, payload: { fromLocationId: string; toLocationId: string; productId: string; qty: number; reason: string }) =>
    apiFetch('/api/super-admin/inventory/transfer', { method: 'POST', body: JSON.stringify(payload) }, token),

  getComplaints: (token: string, filters?: string | { locationId?: string; status?: string; search?: string; escalatedOnly?: boolean }) => {
    const p = new URLSearchParams();
    if (typeof filters === 'string') {
      if (filters) p.set('locationId', filters);
    } else if (filters) {
      if (filters.locationId) p.set('locationId', filters.locationId);
      if (filters.status) p.set('status', filters.status);
      if (filters.search) p.set('search', filters.search);
      if (filters.escalatedOnly) p.set('escalatedOnly', 'true');
    }
    const qs = p.toString();
    return apiFetch<{ complaints: any[] }>(`/api/super-admin/complaints${qs ? `?${qs}` : ''}`, {}, token);
  },
  updateComplaint: (token: string, id: string, status: string, resolutionNotes: string) =>
    apiFetch<{ complaint: any }>(`/api/super-admin/complaints/${id}`, { method: 'PATCH', body: JSON.stringify({ status, resolutionNotes }) }, token),
  sendComplaintMessage: (token: string, id: string, message: string) =>
    apiFetch<{ complaint: any }>(`/api/super-admin/complaints/${id}/messages`, {
      method: 'POST',
      body: JSON.stringify({ message }),
    }, token),

  getAuditLogs: (token: string, filters: { locationId?: string; action?: string }) => {
    const p = new URLSearchParams();
    if (filters.locationId) p.set('locationId', filters.locationId);
    if (filters.action) p.set('action', filters.action);
    const qs = p.toString();
    return apiFetch<{ logs: any[] }>(`/api/super-admin/audit-logs${qs ? `?${qs}` : ''}`, {}, token);
  },
  getInvoice: (token: string, bookingId: string) =>
    apiFetch<{ invoice: any }>(`/api/super-admin/invoices/${bookingId}`, {}, token),

  // Phase 4: Branches, Godown Assignment, Dynamic Item Rates & Customer Billing Cycle
  getBranches: (token: string) =>
    apiFetch<{ branches: any[] }>('/api/v1/super-admin/branches', {}, token),
  createBranch: (
    token: string,
    payload: { code: string; name: string; address: string; city: string; pincode: string; gstin?: string | null }
  ) =>
    apiFetch<{ branch: any }>('/api/v1/super-admin/branches', {
      method: 'POST',
      body: JSON.stringify(payload),
    }, token),
  updateBranch: (token: string, id: string, payload: any) =>
    apiFetch<{ branch: any }>(`/api/v1/super-admin/branches/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }, token),
  assignLocationBranch: (token: string, locationId: string, branchId: string | null) =>
    apiFetch<{ location: any }>(`/api/v1/super-admin/locations/${locationId}/branch`, {
      method: 'PATCH',
      body: JSON.stringify({ branchId }),
    }, token),
  assignAdminBranch: (token: string, userId: string, branchId: string | null) =>
    apiFetch<{ user: any }>(`/api/v1/super-admin/admins/${userId}/branch`, {
      method: 'PATCH',
      body: JSON.stringify({ branchId }),
    }, token),
  getItemRates: (token: string, productId?: string) =>
    apiFetch<{ itemRates: any[] }>(
      `/api/v1/super-admin/item-rates${productId ? `?productId=${encodeURIComponent(productId)}` : ''}`,
      {},
      token
    ),
  createItemRate: (token: string, payload: any) =>
    apiFetch<{ itemRate: any }>('/api/v1/super-admin/item-rates', {
      method: 'POST',
      body: JSON.stringify(payload),
    }, token),
  updateItemRate: (token: string, id: string, payload: any) =>
    apiFetch<{ itemRate: any }>(`/api/v1/super-admin/item-rates/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }, token),
  updateCustomerBilling: (
    token: string,
    customerId: string,
    payload: { customerType?: 'DAILY' | 'MONTHLY'; creditLimitPaise?: number }
  ) =>
    apiFetch<{ customer: any }>(`/api/v1/super-admin/customers/${customerId}/billing`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }, token),
};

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
