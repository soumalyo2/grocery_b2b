import { NativeModules, Platform } from 'react-native';
import type {
  Booking,
  Category,
  Complaint,
  CustomerAddress,
  DeliveryQuote,
  GodownProduct,
  Location,
  NotificationItem,
  User,
} from '../types';

function inferDevHostApiUrl(): string | null {
  const scriptURL: string | undefined = NativeModules?.SourceCode?.scriptURL;
  if (!scriptURL) return null;
  const match = scriptURL.match(/^https?:\/\/([^/:]+)(?::\d+)?/i);
  const host = match?.[1];
  if (!host || host === 'localhost' || host === '127.0.0.1') return null;
  return `http://${host}:4000`;
}

export const DEFAULT_API_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL ||
  inferDevHostApiUrl() ||
  (Platform.OS === 'android' ? 'http://10.0.2.2:4000' : 'http://localhost:4000');

let currentApiBaseUrl = DEFAULT_API_BASE_URL.replace(/\/+$/, '');

export function getApiBaseUrl(): string {
  return currentApiBaseUrl;
}

export function setApiBaseUrl(url: string): string {
  const cleaned = url.trim().replace(/\/+$/, '');
  currentApiBaseUrl = cleaned || DEFAULT_API_BASE_URL.replace(/\/+$/, '');
  return currentApiBaseUrl;
}

async function request<T>(path: string, options: RequestInit = {}, token?: string | null): Promise<T> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (token) headers.Authorization = `Bearer ${token}`;

  const res = await fetch(`${currentApiBaseUrl}${path}`, { ...options, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data as T;
}

export const customerApi = {
  sendOtp: (phone: string) =>
    request<{ phone: string; isExistingCustomer: boolean; demoOtpNote: string; demoOtp: string }>(
      '/api/auth/otp/send',
      { method: 'POST', body: JSON.stringify({ phone }) }
    ),

  verifyOtp: (payload: {
    phone: string;
    otp: string;
    shopName?: string;
    ownerName?: string;
    gstin?: string | null;
  }) =>
    request<{ token: string; user: User }>('/api/auth/otp/verify', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  updateProfile: (token: string, payload: { shopName?: string; ownerName?: string; gstin?: string | null }) =>
    request<{ user: User }>('/api/auth/profile', { method: 'PATCH', body: JSON.stringify(payload) }, token),

  logout: (token: string) => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }, token),
  me: (token: string) => request<{ user: User }>('/api/auth/me', {}, token),

  getLocations: (token: string) => request<{ locations: Location[] }>('/api/customer/locations', {}, token),
  resolvePincode: (token: string, pincode: string) =>
    request<{ serviceable: boolean; match?: any }>(`/api/customer/pincode/${pincode}`, {}, token),

  getAddresses: (token: string) => request<{ addresses: CustomerAddress[] }>('/api/customer/addresses', {}, token),
  addAddress: (
    token: string,
    payload: { label: string; addressLine: string; area: string; pincode: string; isDefault: boolean; locationId?: string }
  ) =>
    request<{ address: CustomerAddress }>('/api/customer/addresses', { method: 'POST', body: JSON.stringify(payload) }, token),

  getCatalog: (token: string, locationId: string, categoryId?: string, search?: string) => {
    const params = new URLSearchParams({ locationId });
    if (categoryId) params.set('categoryId', categoryId);
    if (search) params.set('search', search);
    return request<{ products: GodownProduct[]; categories: Category[] }>(
      `/api/customer/catalog?${params.toString()}`,
      {},
      token
    );
  },

  getQuote: (token: string, payload: { locationId: string; pincode?: string | null; items: { godownProductId: string; qty: number }[] }) =>
    request<{ quote: DeliveryQuote }>('/api/customer/quote', { method: 'POST', body: JSON.stringify(payload) }, token),

  createBooking: (token: string, payload: any) =>
    request<{ booking: Booking }>('/api/customer/bookings', { method: 'POST', body: JSON.stringify(payload) }, token),

  getBookings: (token: string) => request<{ bookings: Booking[] }>('/api/customer/bookings', {}, token),
  getBookingInvoice: (token: string, bookingId: string) =>
    request<{ invoice: any }>(`/api/customer/bookings/${bookingId}/invoice`, {}, token),

  getMyInvoices: (token: string) => request<{ invoices: any[] }>('/api/v1/invoices', {}, token),
  getMyInvoice: (token: string, invoiceId: string) =>
    request<{ invoice: any }>(`/api/v1/invoices/${invoiceId}`, {}, token),
  requestDueSettlement: (
    token: string,
    invoiceId: string,
    payload: { method: 'UPI' | 'CASH_PICKUP'; referenceNote?: string | null }
  ) =>
    request<{ ok: boolean; message: string }>(
      `/api/v1/invoices/${invoiceId}/settlement-request`,
      { method: 'POST', body: JSON.stringify(payload) },
      token
    ),

  requestCancel: (token: string, bookingId: string, reason: string) =>
    request<{ booking: Booking }>(`/api/customer/bookings/${bookingId}/cancel-request`, { method: 'POST', body: JSON.stringify({ reason }) }, token),

  getComplaints: (token: string) => request<{ complaints: Complaint[] }>('/api/customer/complaints', {}, token),
  createComplaint: (token: string, payload: any) =>
    request<{ complaint: Complaint }>('/api/customer/complaints', { method: 'POST', body: JSON.stringify(payload) }, token),
  getComplaintThread: (token: string, complaintId: string) =>
    request<{ complaint: Complaint }>(`/api/customer/complaints/${complaintId}`, {}, token),
  sendComplaintMessage: (token: string, complaintId: string, message: string) =>
    request<{ complaint: Complaint }>(`/api/customer/complaints/${complaintId}/messages`, {
      method: 'POST',
      body: JSON.stringify({ message }),
    }, token),

  getNotifications: (token: string) =>
    request<{ notifications: NotificationItem[] }>('/api/customer/notifications', {}, token),
  markNotificationRead: (token: string, notificationId: string) =>
    request<{ ok: boolean }>(`/api/customer/notifications/${notificationId}/read`, { method: 'POST' }, token),
  markAllNotificationsRead: (token: string) =>
    request<{ ok: boolean }>('/api/customer/notifications/read-all', { method: 'POST' }, token),
};
