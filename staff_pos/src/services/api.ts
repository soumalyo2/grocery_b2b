import type {
  Branch,
  CollectDueInstallmentPayload,
  CreateInvoicePayload,
  CustomerType,
  ItemRate,
  ProcessReturnPayload,
  UserDto,
} from '../../../shared/types';

export const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');
export const API_URL = API_BASE;

export function rupeesInputToPaise(raw: string): number {
  const cleaned = raw.replace(/[^0-9.]/g, '').trim();
  if (!cleaned) return 0;
  const [wholePart = '0', fracPart = ''] = cleaned.split('.');
  const whole = Number.parseInt(wholePart || '0', 10) || 0;
  const fracPadded = (fracPart + '00').slice(0, 2);
  const frac = Number.parseInt(fracPadded, 10) || 0;
  return whole * 100 + frac;
}

export function paiseToInputString(paise: number): string {
  if (!paise) return '';
  return (paise / 100).toFixed(2);
}

export function formatPaise(paise: number): string {
  return `₹${(paise / 100).toLocaleString('en-IN', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

let onUnauthorizedHandler: (() => void) | null = null;

export function setOnUnauthorized(handler: (() => void) | null): void {
  onUnauthorizedHandler = handler;
}

async function request<T>(path: string, options: RequestInit = {}, token?: string | null): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && token && onUnauthorizedHandler) {
      onUnauthorizedHandler();
    }
    const err = new Error(data.error || `Request failed (${res.status})`) as Error & {
      status?: number;
      code?: string;
      existingCustomerId?: string;
      sameHub?: boolean;
    };
    err.status = res.status;
    if (data.code) err.code = data.code;
    if (data.existingCustomerId) err.existingCustomerId = data.existingCustomerId;
    if (typeof data.sameHub === 'boolean') err.sameHub = data.sameHub;
    throw err;
  }
  return data as T;
}

export interface PosGodown {
  id: string;
  name: string;
  code: string;
  address: string;
  branchId: string;
}

export interface PosCategory {
  id: string;
  name: string;
  slug: string;
  sortOrder: number;
}

export interface PosProduct {
  id: string;
  sku: string;
  name: string;
  categoryId: string;
  baseUnit: 'kg' | 'L';
  rates: ItemRate[];
  stockByGodown: Record<string, number>;
}

export interface PosCustomer {
  id: string;
  name: string;
  phone: string;
  shopName: string;
  ownerName: string;
  gstin: string | null;
  customerType: CustomerType;
  creditLimitPaise: number;
  currentDuePaise: number;
}

export interface PosContextResponse {
  branch: Branch;
  godowns: PosGodown[];
  categories: PosCategory[];
  products: PosProduct[];
  customers: PosCustomer[];
}

export interface InvoiceRecord {
  id: string;
  invoice_number: string;
  branch_id: string;
  branch_name?: string;
  godown_id: string;
  godown_name?: string;
  customer_id: string;
  customer_name?: string;
  customer_phone?: string;
  order_type: 'WALK_IN' | 'DELIVERY' | 'ADMIN_ASSISTED';
  fulfillment_type?: 'WALK_IN' | 'DELIVERY' | 'PICKUP';
  delivery_note?: string | null;
  subtotal_paise: number;
  delivery_fee_paise: number;
  is_tax_enabled: number;
  tax_amount_paise: number;
  total_amount_paise: number;
  previous_due_paise: number;
  paid_amount_paise: number;
  due_amount_paise: number;
  is_locked: number;
  notes: string | null;
  created_at: string;
  items?: any[];
  payments?: any[];
  returns?: any[];
}

export interface CustomerDueSummaryItem {
  customerId: string;
  name: string;
  phone: string;
  shopName: string;
  ownerName: string;
  customerType: CustomerType;
  creditLimitPaise: number;
  currentDuePaise: number;
  openDueInvoicesCount: number;
  openInvoices: Array<{
    id: string;
    invoiceNumber: string;
    totalAmountPaise: number;
    paidAmountPaise: number;
    dueAmountPaise: number;
    orderType: string;
    createdAt: string;
  }>;
}

export const staffAuthApi = {
  staffLogin: (identifier: string, password: string) =>
    request<{ token: string; user: UserDto }>('/api/auth/staff/login', {
      method: 'POST',
      body: JSON.stringify({ identifier, password }),
    }),
  changeStaffPassword: (token: string, currentPassword: string, newPassword: string) =>
    request<{ token: string; user: UserDto }>(
      '/api/auth/staff/change-password',
      {
        method: 'POST',
        body: JSON.stringify({ currentPassword, newPassword }),
      },
      token
    ),
  me: (token: string) => request<{ user: UserDto }>('/api/auth/staff/me', {}, token),
  logout: (token: string) =>
    request<{ ok: boolean }>('/api/auth/staff/logout', { method: 'POST' }, token),
};

export const staffPosApi = {
  getContext: (token: string) =>
    request<PosContextResponse>('/api/v1/invoices/pos-context', {}, token),
  createInvoice: (
    token: string,
    payload: CreateInvoicePayload & {
      fulfillmentType?: 'WALK_IN' | 'DELIVERY' | 'PICKUP';
      deliveryNote?: string | null;
    }
  ) =>
    request<{ invoice: InvoiceRecord }>(
      '/api/v1/invoices',
      { method: 'POST', body: JSON.stringify(payload) },
      token
    ),
  updateInvoiceDispatch: (
    token: string,
    invoiceId: string,
    payload: {
      ewayBillNo?: string | null;
      transportMode?: string | null;
      supplyType?: string | null;
      transactionType?: string | null;
      approxDistanceKm?: number | null;
      ewayGeneratedAt?: string | null;
      ewayValidUpto?: string | null;
      transporterId?: string | null;
      transporterName?: string | null;
      transportDocNo?: string | null;
      transportDocDate?: string | null;
      vehicleNo?: string | null;
      cewbNo?: string | null;
    }
  ) =>
    request<{ invoice: any }>(
      `/api/v1/invoices/${invoiceId}/dispatch`,
      { method: 'PATCH', body: JSON.stringify(payload) },
      token
    ),
  listInvoices: (token: string) =>
    request<{ invoices: InvoiceRecord[] }>('/api/v1/invoices', {}, token),
  getInvoice: (token: string, id: string) =>
    request<{ invoice: InvoiceRecord }>(`/api/v1/invoices/${id}`, {}, token),
  getDueSummary: (token: string) =>
    request<{ customers: CustomerDueSummaryItem[] }>('/api/v1/invoices/due-summary', {}, token),
  collectInstallment: (token: string, payload: CollectDueInstallmentPayload) =>
    request<{ invoice: InvoiceRecord }>(
      `/api/v1/invoices/${payload.invoiceId}/payments`,
      {
        method: 'POST',
        body: JSON.stringify({
          customerId: payload.customerId,
          paymentMode: payload.paymentMode,
          amountPaise: payload.amountPaise,
          referenceNo: payload.referenceNo,
          notes: payload.notes,
        }),
      },
      token
    ),
  processReturn: (token: string, payload: ProcessReturnPayload) =>
    request<{ invoice: InvoiceRecord }>(
      `/api/v1/invoices/${payload.invoiceId}/returns`,
      {
        method: 'POST',
        body: JSON.stringify({
          invoiceItemId: payload.invoiceItemId,
          returnQty: payload.returnQty,
          refundMode: payload.refundMode ?? null,
          reason: payload.reason,
        }),
      },
      token
    ),

  // Collect Due (/api/dues)
  getDuesCustomers: (token: string) =>
    request<{ items: any[]; kpis: any }>('/api/dues/customers', {}, token),
  getCustomerOpenDueItems: (token: string, customerId: string) =>
    request<{ customer: any; items: any[] }>(`/api/dues/customers/${customerId}/open-items`, {}, token),
  collectDue: (
    token: string,
    payload: {
      customer_id: string;
      allocation_mode: 'SPECIFIC' | 'FIFO';
      target_id?: string;
      idempotency_key: string;
      note?: string;
      payments: { payment_mode: 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CHEQUE'; amount_paise: number; reference_no?: string }[];
    }
  ) => request<{ receipt: any }>('/api/dues/collect', { method: 'POST', body: JSON.stringify(payload) }, token),
  listDueReceipts: (
    token: string,
    params?: { search?: string; mode?: string; dateFrom?: string; dateTo?: string; page?: number; limit?: number }
  ) => {
    const p = new URLSearchParams();
    if (params?.search) p.set('search', params.search);
    if (params?.mode) p.set('mode', params.mode);
    if (params?.dateFrom) p.set('date_from', params.dateFrom);
    if (params?.dateTo) p.set('date_to', params.dateTo);
    if (params?.page) p.set('page', String(params.page));
    if (params?.limit) p.set('limit', String(params.limit));
    const qs = p.toString();
    return request<{ items: any[]; pagination: any }>(`/api/dues/receipts${qs ? `?${qs}` : ''}`, {}, token);
  },

  // Truck Receiving (/api/allocations & /api/uploads)
  getAllocations: (token: string, status?: string) =>
    request<{ allocations: any[] }>(`/api/allocations${status ? `?status=${encodeURIComponent(status)}` : ''}`, {}, token),
  startUnloading: (token: string, id: string) =>
    request<{ ok: boolean }>(`/api/allocations/${id}/start-unloading`, { method: 'POST' }, token),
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
  ) => request<{ ok: boolean; idempotentReplay?: boolean }>(`/api/allocations/${id}/count`, { method: 'POST', body: JSON.stringify(payload) }, token),
  uploadMedia: async (token: string, file: File | Blob, entityType: string, entityId: string, godownId?: string) => {
    const fd = new FormData();
    fd.append('file', file, file instanceof File ? file.name : 'evidence.jpg');
    fd.append('entity_type', entityType);
    fd.append('entity_id', entityId);
    if (godownId) fd.append('godown_id', godownId);
    const res = await fetch(`${API_BASE}/api/uploads`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
      body: fd,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Upload failed');
    return data as { attachment: { id: string; url: string } };
  },

  // Staff Customer Onboarding (/api/staff)
  getDeliveryZones: (token: string, godownId?: string) =>
    request<{ zones: Array<{ id: string; zone_name: string; pincode: string; delivery_days?: string }> }>(
      `/api/staff/delivery-zones${godownId ? `?godown_id=${encodeURIComponent(godownId)}` : ''}`,
      {},
      token
    ),
  checkCustomerPhone: (token: string, phone: string, godownId?: string) =>
    request<{
      exists: boolean;
      same_hub?: boolean;
      customer_id?: string;
      customer_code?: string;
      shop_name?: string;
      message?: string;
    }>(
      `/api/staff/customers/check-phone?phone=${encodeURIComponent(phone)}${godownId ? `&godown_id=${encodeURIComponent(godownId)}` : ''}`,
      {},
      token
    ),
  createStaffCustomer: (
    token: string,
    payload: {
      godown_id?: string;
      shop_name: string;
      owner_name: string;
      account_type: 'WALKIN_CASH' | 'REGULAR_B2B' | 'CREDIT_B2B' | 'HORECA';
      phone: string;
      email?: string;
      gstin?: string;
      zone_route_id?: string;
      address?: string;
      landmark?: string;
      pincode?: string;
      credit_limit?: number;
      opening_due_amount?: number;
      opening_due_note?: string;
      portal_login_enabled: boolean;
    }
  ) =>
    request<{
      customer: { customer_id: string; customer_code?: string; shop_name: string; phone: string; account_type?: string };
      geofence_warning: boolean;
      temporary_password?: string;
    }>('/api/staff/customers', { method: 'POST', body: JSON.stringify(payload) }, token),
};
