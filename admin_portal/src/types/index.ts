export interface AdminUser {
  id: string;
  name: string;
  phone: string;
  role: 'LOCATION_ADMIN' | 'SUPER_ADMIN';
  locationId: string | null;
  locationName: string | null;
  isActive: boolean;
}

export interface LocationInfo {
  id: string;
  name: string;
  code: string;
  address: string;
  isActive: boolean;
}

export interface DashboardMetrics {
  totalCustomers: number;
  totalBookings: number;
  pendingBookings: number;
  acceptedBookings: number;
  rejectedBookings: number;
  activeBookingValuePaise: number;
  totalSkus: number;
  lowStockCount: number;
  inventoryValuePaise: number;
  reservedValuePaise: number;
  bookingTrends: { day: string; count: number; valuePaise: number }[];
  productDemand: {
    productId: string;
    productName: string;
    sku: string;
    unit: string;
    totalQtyMillis: number;
    totalValuePaise: number;
    orderCount: number;
  }[];
}

export interface BookingItem {
  id: string;
  productId: string;
  productName: string;
  sku: string;
  unit: 'kg' | 'L';
  qtyMillis: number;
  unitPricePaise: number;
  lineTotalPaise: number;
}

export interface Booking {
  id: string;
  bookingNumber: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  locationId: string;
  locationName: string;
  status: 'PENDING' | 'ACCEPTED' | 'REJECTED';
  totalPaise: number;
  rejectionReason: string | null;
  decidedByName: string | null;
  decidedAt: string | null;
  createdAt: string;
  items: BookingItem[];
}

export interface InventoryItem {
  id: string;
  sku: string;
  name: string;
  categoryId: string;
  categoryName: string;
  unit: 'kg' | 'L';
  pricePaise: number;
  availableMillis: number;
  reservedMillis: number;
  lowStockThresholdMillis: number;
  isLowStock: boolean;
  isActive: boolean;
}

export interface StockLedgerEntry {
  id: string;
  productName: string;
  sku: string;
  unit: string;
  changeType: string;
  deltaAvailableMillis: number;
  deltaReservedMillis: number;
  afterAvailableMillis: number;
  afterReservedMillis: number;
  reason: string | null;
  actorName: string;
  createdAt: string;
}

export interface CustomerSummary {
  id: string;
  name: string;
  phone: string;
  totalBookings: number;
  totalSpentPaise: number;
  lastBookingAt: string | null;
  createdAt: string;
}

export interface AuditLog {
  id: string;
  actorName: string;
  actorRole: string;
  locationName: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  details: string | null;
  createdAt: string;
}
