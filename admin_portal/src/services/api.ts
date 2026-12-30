export const API_URL = import.meta.env.VITE_API_URL || 'http://localhost:4000';

async function apiFetch<T>(path: string, options: RequestInit = {}, token?: string | null): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_URL}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err: any = new Error(data.error || `Request failed (${res.status})`);
    err.status = res.status;
    if (data.code) err.code = data.code;
    Object.assign(err, data);
    throw err;
  }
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

  // Upgraded Godown Inventory V2 (/api/inventory)
  getInventoryV2: (
    token: string,
    params: {
      godownId?: string;
      search?: string;
      category?: string;
      status?: 'all' | 'low' | 'out';
      sort?: string;
      order?: 'asc' | 'desc';
      batchId?: string;
      includeArchived?: boolean;
      page?: number;
      limit?: number;
    }
  ) => {
    const p = new URLSearchParams();
    if (params.godownId) p.set('godown_id', params.godownId);
    if (params.search) p.set('search', params.search);
    if (params.category) p.set('category', params.category);
    if (params.status && params.status !== 'all') p.set('status', params.status);
    if (params.sort) p.set('sort', params.sort);
    if (params.order) p.set('order', params.order);
    if (params.batchId) p.set('batch_id', params.batchId);
    if (params.includeArchived) p.set('include_archived', 'true');
    if (params.page) p.set('page', String(params.page));
    if (params.limit) p.set('limit', String(params.limit));
    const qs = p.toString();
    return apiFetch<{
      items: any[];
      total: number;
      page: number;
      limit: number;
      low_stock_count: number;
      out_of_stock_count: number;
      total_active_skus: number;
      categories: any[];
      godownId: string;
    }>(`/api/inventory${qs ? `?${qs}` : ''}`, {}, token);
  },

  getInventoryMovements: (
    token: string,
    params: { godownId?: string; sku?: string; refId?: string; type?: string; limit?: number }
  ) => {
    const p = new URLSearchParams();
    if (params.godownId) p.set('godown_id', params.godownId);
    if (params.sku) p.set('sku', params.sku);
    if (params.refId) p.set('ref_id', params.refId);
    if (params.type) p.set('type', params.type);
    if (params.limit) p.set('limit', String(params.limit));
    const qs = p.toString();
    return apiFetch<{ movements: any[] }>(`/api/inventory/movements${qs ? `?${qs}` : ''}`, {}, token);
  },

  getSkuReservations: (token: string, sku: string, godownId?: string) => {
    const qs = godownId ? `?godown_id=${encodeURIComponent(godownId)}` : '';
    return apiFetch<{ sku: string; holds: any[]; batches: any[] }>(
      `/api/inventory/${encodeURIComponent(sku)}/reservations${qs}`,
      {},
      token
    );
  },

  patchSkuDetails: (
    token: string,
    sku: string,
    godownId: string | undefined,
    payload: {
      product_name?: string;
      category?: string;
      sales_unit?: string;
      unit_weight_kg?: number;
      godown_rate?: number;
      reorder_level?: number;
      reason?: string;
    }
  ) => {
    const qs = godownId ? `?godown_id=${encodeURIComponent(godownId)}` : '';
    return apiFetch<{ ok: boolean }>(`/api/inventory/${encodeURIComponent(sku)}${qs}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }, token);
  },

  adjustSkuStock: (
    token: string,
    sku: string,
    godownId: string | undefined,
    payload: {
      mode: 'add' | 'remove' | 'set_exact';
      quantity: number;
      reason: string;
      note?: string;
      batch_no?: string;
      expiry_date?: string;
      ref_type?: 'MANUAL_ADJUST' | 'GRN';
    }
  ) => {
    const qs = godownId ? `?godown_id=${encodeURIComponent(godownId)}` : '';
    return apiFetch<any>(`/api/inventory/${encodeURIComponent(sku)}/adjust${qs}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }, token);
  },

  clearSkuStock: (
    token: string,
    sku: string,
    godownId: string | undefined,
    payload: { reason: string; note?: string }
  ) => {
    const qs = godownId ? `?godown_id=${encodeURIComponent(godownId)}` : '';
    return apiFetch<any>(`/api/inventory/${encodeURIComponent(sku)}/clear-stock${qs}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }, token);
  },

  deleteSku: (token: string, sku: string, godownId?: string) => {
    const qs = godownId ? `?godown_id=${encodeURIComponent(godownId)}` : '';
    return apiFetch<{ ok: boolean }>(`/api/inventory/${encodeURIComponent(sku)}${qs}`, {
      method: 'DELETE',
    }, token);
  },

  restoreSku: (token: string, sku: string, godownId?: string) => {
    const qs = godownId ? `?godown_id=${encodeURIComponent(godownId)}` : '';
    return apiFetch<{ ok: boolean }>(`/api/inventory/${encodeURIComponent(sku)}/restore${qs}`, {
      method: 'POST',
    }, token);
  },

  receiveStock: (
    token: string,
    godownId: string | undefined,
    payload: {
      sku: string;
      quantity: number;
      unit_mode?: 'base' | 'pack';
      reason?: string;
      note?: string;
      batch_no?: string;
      expiry_date?: string;
    }
  ) => {
    const qs = godownId ? `?godown_id=${encodeURIComponent(godownId)}` : '';
    return apiFetch<any>(`/api/inventory/receive${qs}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }, token);
  },

  breakPack: (
    token: string,
    godownId: string | undefined,
    payload: { looseProductId: string; packCount: number; idempotencyKey?: string }
  ) => {
    const qs = godownId ? `?godown_id=${encodeURIComponent(godownId)}` : '';
    return apiFetch<{
      looseProductId: string;
      sourceProductId: string;
      packCount: number;
      addedMilli: number;
      looseAvailableMilli: number;
      sourceAvailableQty: number;
    }>(`/api/inventory/break-pack${qs}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }, token);
  },

  clearAllGodown: (
    token: string,
    payload: {
      godown_id: string;
      mode: 'stock_only' | 'archive_products';
      confirm_text: string;
      reason: string;
      note?: string;
    }
  ) =>
    apiFetch<{ clearedCount: number; skippedSkus: string[]; batchRef: string }>(
      '/api/inventory/clear-all',
      { method: 'POST', body: JSON.stringify(payload) },
      token
    ),

  deleteAllGodown: (
    token: string,
    payload: {
      godown_id: string;
      confirm_text: string;
      reason: string;
      note?: string;
    }
  ) =>
    apiFetch<{ clearedCount: number; skippedSkus: string[]; batchRef: string }>(
      '/api/inventory/delete-all',
      { method: 'POST', body: JSON.stringify(payload) },
      token
    ),

  downloadInventoryExport: async (token: string, godownId: string, format: 'xlsx' | 'csv' | 'template') => {
    const res = await fetch(
      `${API_URL}/api/inventory/export?godown_id=${encodeURIComponent(godownId)}&format=${format}`,
      { headers: { Authorization: `Bearer ${token}` } }
    );
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      throw new Error(data.error || 'Export failed');
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download =
      format === 'template'
        ? 'godown-import-template.xlsx'
        : format === 'csv'
        ? `godown-inventory-${godownId}.csv`
        : `godown-inventory-${godownId}.xlsx`;
    a.click();
    URL.revokeObjectURL(url);
  },

  previewInventoryImport: async (
    token: string,
    params: { file: File; godownId: string; mode: string; sheetName?: string; columnMapping?: Record<string, string> }
  ) => {
    const fd = new FormData();
    fd.append('file', params.file);
    fd.append('godown_id', params.godownId);
    fd.append('mode', params.mode);
    if (params.sheetName) fd.append('sheet_name', params.sheetName);
    if (params.columnMapping) fd.append('column_mapping', JSON.stringify(params.columnMapping));

    const res = await fetch(`${API_URL}/api/inventory/import/preview`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: fd,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Preview failed');
    return data;
  },

  commitInventoryImport: (
    token: string,
    payload: { preview_token: string; skip_invalid: boolean; idempotency_key: string }
  ) =>
    apiFetch<{ batchId: string; insertedCount: number; updatedCount: number; failedCount: number }>(
      '/api/inventory/import/commit',
      { method: 'POST', body: JSON.stringify(payload) },
      token
    ),

  getImportHistory: (token: string, godownId: string) =>
    apiFetch<{ batches: any[] }>(
      `/api/inventory/import/history?godown_id=${encodeURIComponent(godownId)}`,
      {},
      token
    ),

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
  markNotificationRead: (token: string, id: string) =>
    apiFetch<{ ok: boolean }>(`/api/admin/notifications/${id}/read`, { method: 'POST' }, token),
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

  uploadMedia: async (token: string, file: File | Blob, entityType: string, entityId: string, godownId?: string) => {
    const fd = new FormData();
    fd.append('file', file, file instanceof File ? file.name : 'evidence.jpg');
    fd.append('entity_type', entityType);
    fd.append('entity_id', entityId);
    if (godownId) fd.append('godown_id', godownId);
    const res = await fetch(`${API_URL}/api/uploads`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: fd,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Upload failed');
    return data as { attachment: { id: string; url: string; mimeType: string; sizeBytes: number } };
  },

  getHubDashboard: (token: string) =>
    apiFetch<{ kpis: { incomingToday: number; awaitingVerification: number; openDiscrepancies: number; activeStaff: number }; priorityQueue: any[] }>(
      '/api/hub/dashboard',
      {},
      token
    ),

  getStaff: (token: string, params?: { isActive?: boolean; search?: string }) => {
    const p = new URLSearchParams();
    if (typeof params?.isActive === 'boolean') p.set('is_active', String(params.isActive));
    if (params?.search) p.set('search', params.search);
    const qs = p.toString();
    return apiFetch<{ staff: any[] }>(`/api/staff${qs ? `?${qs}` : ''}`, {}, token);
  },
  createStaff: (token: string, payload: { name: string; phone: string; password?: string; staff_code?: string; godown_id?: string }) =>
    apiFetch<{ staff: any }>('/api/staff', { method: 'POST', body: JSON.stringify(payload) }, token),
  updateStaff: (token: string, id: string, payload: { name?: string; phone?: string; password?: string }) =>
    apiFetch<{ ok: boolean }>(`/api/staff/${id}`, { method: 'PATCH', body: JSON.stringify(payload) }, token),
  setStaffStatus: (token: string, id: string, isActive: boolean) =>
    apiFetch<{ ok: boolean }>(`/api/staff/${id}/status`, { method: 'PATCH', body: JSON.stringify({ is_active: isActive }) }, token),
  getStaffActivity: (token: string, id: string) =>
    apiFetch<{ staff: any; tasks: any[]; revisions: any[] }>(`/api/staff/${id}/activity`, {}, token),

  getTruckLoads: (token: string, status?: string) =>
    apiFetch<{ truckLoads: any[] }>(`/api/truck-loads${status ? `?status=${encodeURIComponent(status)}` : ''}`, {}, token),
  getTruckLoadDetail: (token: string, id: string) =>
    apiFetch<{ truckLoad: any }>(`/api/truck-loads/${id}`, {}, token),

  getAllocations: (token: string, status?: string) =>
    apiFetch<{ allocations: any[] }>(`/api/allocations${status ? `?status=${encodeURIComponent(status)}` : ''}`, {}, token),
  markAllocationArrived: (token: string, id: string) =>
    apiFetch<{ ok: boolean }>(`/api/allocations/${id}/arrive`, { method: 'POST' }, token),
  refuseAllocation: (token: string, id: string, payload: { reason: string; return_doc_url?: string; attachment_ids?: string[] }) =>
    apiFetch<{ ok: boolean }>(`/api/allocations/${id}/refuse`, { method: 'POST', body: JSON.stringify(payload) }, token),
  assignAllocationStaff: (token: string, id: string, payload: { lead_staff_id: string; helper_ids?: string[]; reassign_reason?: string }) =>
    apiFetch<{ ok: boolean }>(`/api/allocations/${id}/assign`, { method: 'POST', body: JSON.stringify(payload) }, token),
  startUnloading: (token: string, id: string) =>
    apiFetch<{ ok: boolean }>(`/api/allocations/${id}/start-unloading`, { method: 'POST' }, token),
  submitStaffCount: (
    token: string,
    id: string,
    payload: {
      good_qty: number;
      damaged_qty: number;
      weighbridge_weight_kg?: number;
      attachment_ids?: string[];
      note?: string;
      client_submission_id?: string;
    }
  ) => apiFetch<{ ok: boolean; idempotentReplay?: boolean; weightVariancePct?: number | null }>(`/api/allocations/${id}/count`, { method: 'POST', body: JSON.stringify(payload) }, token),
  requestRecount: (token: string, id: string, reason: string) =>
    apiFetch<{ ok: boolean }>(`/api/allocations/${id}/request-recount`, { method: 'POST', body: JSON.stringify({ reason }) }, token),
  reopenCount: (token: string, id: string, reason: string) =>
    apiFetch<{ ok: boolean }>(`/api/allocations/${id}/reopen-count`, { method: 'POST', body: JSON.stringify({ reason }) }, token),
  approveAllocationGrn: (
    token: string,
    id: string,
    payload: {
      approve_idempotency_key: string;
      approved_good_qty?: number;
      approved_damaged_qty?: number;
      admin_override_reason?: string;
      admin_note?: string;
      weighbridge_weight_kg?: number;
      attachment_ids?: string[];
    }
  ) => apiFetch<{ grn: any }>(`/api/allocations/${id}/approve`, { method: 'POST', body: JSON.stringify(payload) }, token),

  quarantineOut: (
    token: string,
    sku: string,
    godownId: string | undefined,
    payload: { quantity: number; reason: string; reference_doc: string; attachment_ids?: string[]; note?: string }
  ) => {
    const qs = godownId ? `?godown_id=${encodeURIComponent(godownId)}` : '';
    return apiFetch<{ ok: boolean }>(`/api/inventory/${encodeURIComponent(sku)}/quarantine-out${qs}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }, token);
  },

  getScopedStockMovements: (token: string, params?: { sku?: string; truckLoadId?: string; grnRefId?: string; refType?: string }) => {
    const p = new URLSearchParams();
    if (params?.sku) p.set('sku', params.sku);
    if (params?.truckLoadId) p.set('truck_load_id', params.truckLoadId);
    if (params?.grnRefId) p.set('grn_ref_id', params.grnRefId);
    if (params?.refType) p.set('ref_type', params.refType);
    const qs = p.toString();
    return apiFetch<{ movements: any[] }>(`/api/stock-movements${qs ? `?${qs}` : ''}`, {}, token);
  },

  // Hub Customers v2
  getHubZones: (token: string) => apiFetch<{ zones: any[] }>('/api/hub/zones', {}, token),
  getHubCustomers: (
    token: string,
    params?: { page?: number; limit?: number; search?: string; status?: string; zoneRouteId?: string; sort?: string; order?: string }
  ) => {
    const p = new URLSearchParams();
    if (params?.page) p.set('page', String(params.page));
    if (params?.limit) p.set('limit', String(params.limit));
    if (params?.search) p.set('search', params.search);
    if (params?.status && params.status !== 'all') p.set('status', params.status);
    if (params?.zoneRouteId) p.set('zone_route_id', params.zoneRouteId);
    if (params?.sort) p.set('sort', params.sort);
    if (params?.order) p.set('order', params.order);
    const qs = p.toString();
    return apiFetch<{ items: any[]; pagination: any; kpis: any }>(`/api/customers${qs ? `?${qs}` : ''}`, {}, token);
  },
  checkCustomerPhone: (token: string, phone: string) =>
    apiFetch<{ exists: boolean; same_hub?: boolean; customer_id?: string; customer_code?: string; shop_name?: string; message?: string }>(
      `/api/customers/check-phone?phone=${encodeURIComponent(phone)}`,
      {},
      token
    ),
  createHubCustomer: (token: string, payload: any) =>
    apiFetch<{ customer: any; geofence_warning?: boolean; temporary_password?: string }>(
      '/api/customers',
      { method: 'POST', body: JSON.stringify(payload) },
      token
    ),
  getHubCustomerDetail: (token: string, id: string) =>
    apiFetch<{ customer: any; order_summary: any; due_breakdown: any }>(`/api/customers/${id}`, {}, token),
  updateHubCustomer: (token: string, id: string, payload: any) =>
    apiFetch<{ customer: any; order_summary: any; due_breakdown: any }>(
      `/api/customers/${id}`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      token
    ),
  resetHubCustomerPassword: (token: string, id: string) =>
    apiFetch<{ temporary_password: string }>(`/api/customers/${id}/reset-password`, { method: 'POST' }, token),
  getHubCustomerOrders: (
    token: string,
    id: string,
    params?: { page?: number; limit?: number; status?: string; dateFrom?: string; dateTo?: string; search?: string }
  ) => {
    const p = new URLSearchParams();
    if (params?.page) p.set('page', String(params.page));
    if (params?.limit) p.set('limit', String(params.limit));
    if (params?.status && params.status !== 'all') p.set('status', params.status);
    if (params?.dateFrom) p.set('date_from', params.dateFrom);
    if (params?.dateTo) p.set('date_to', params.dateTo);
    if (params?.search) p.set('search', params.search);
    const qs = p.toString();
    return apiFetch<{ summary: any; items: any[]; pagination: any }>(`/api/customers/${id}/orders${qs ? `?${qs}` : ''}`, {}, token);
  },
  getHubCustomerDues: (token: string, id: string, page = 1, limit = 20) =>
    apiFetch<{ items: any[]; pagination: any; due_breakdown: any }>(
      `/api/customers/${id}/dues?page=${page}&limit=${limit}`,
      {},
      token
    ),
  setHubCustomerStatus: (token: string, id: string, isActive: boolean) =>
    apiFetch<{ ok: boolean }>(`/api/customers/${id}/status`, { method: 'PATCH', body: JSON.stringify({ is_active: isActive }) }, token),
  archiveHubCustomer: (token: string, id: string) =>
    apiFetch<{ ok: boolean }>(`/api/customers/${id}`, { method: 'DELETE' }, token),
  restoreHubCustomer: (token: string, id: string) =>
    apiFetch<{ ok: boolean }>(`/api/customers/${id}/restore`, { method: 'POST' }, token),
  downloadCustomersExport: async (
    token: string,
    format: 'xlsx' | 'csv',
    params?: { search?: string; status?: string; zoneRouteId?: string }
  ) => {
    const p = new URLSearchParams({ format });
    if (params?.search) p.set('search', params.search);
    if (params?.status && params.status !== 'all') p.set('status', params.status);
    if (params?.zoneRouteId) p.set('zone_route_id', params.zoneRouteId);
    const res = await fetch(`${API_URL}/api/customers/export?${p.toString()}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (!res.ok) throw new Error('Export failed');
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hub-customers.${format}`;
    a.click();
    URL.revokeObjectURL(url);
  },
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
