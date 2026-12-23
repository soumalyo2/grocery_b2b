import type {
  Branch,
  CollectDueInstallmentPayload,
  CreateInvoicePayload,
  CustomerType,
  ItemRate,
  ProcessReturnPayload,
  UserDto,
} from '../../../shared/types';

const API_BASE = (import.meta.env.VITE_API_URL || '').replace(/\/+$/, '');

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

async function request<T>(path: string, options: RequestInit = {}, token?: string | null): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${API_BASE}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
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
  login: (phone: string, password: string) =>
    request<{ token: string; user: UserDto }>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ phone, password }),
    }),
  me: (token: string) => request<{ user: UserDto }>('/api/v1/auth/me', {}, token),
  logout: (token: string) =>
    request<{ ok: boolean }>('/api/v1/auth/logout', { method: 'POST' }, token),
};

export const staffPosApi = {
  getContext: (token: string) =>
    request<PosContextResponse>('/api/v1/invoices/pos-context', {}, token),
  createInvoice: (token: string, payload: CreateInvoicePayload) =>
    request<{ invoice: InvoiceRecord }>(
      '/api/v1/invoices',
      { method: 'POST', body: JSON.stringify(payload) },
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
};
