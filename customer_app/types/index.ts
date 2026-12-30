export type BaseUnit = 'kg' | 'L';
export type BookingStatus =
  | 'PENDING'
  | 'ACCEPTED'
  | 'PREPARING'
  | 'PACKED'
  | 'VEHICLE_ASSIGNED'
  | 'OUT_FOR_DELIVERY'
  | 'DELIVERED'
  | 'REJECTED'
  | 'CANCELLATION_REQUESTED'
  | 'CANCELLED';

export interface User {
  id: string;
  name: string;
  phone: string;
  role: 'CUSTOMER';
  shopName?: string | null;
  ownerName?: string | null;
  gstin?: string | null;
  customerType?: 'DAILY' | 'MONTHLY';
  creditLimitPaise?: number;
  currentDuePaise?: number;
  isActive: boolean;
  createdAt: string;
}

export interface Location {
  id: string;
  name: string;
  code: string;
  address: string;
  isActive: boolean;
}

export interface CustomerAddress {
  id: string;
  label: string;
  addressLine: string;
  area: string;
  pincode: string;
  resolvedLocationId: string | null;
  resolvedLocationName: string | null;
  isDefault: boolean;
}

export interface Category {
  id: string;
  name: string;
  slug: string;
  sortOrder: number;
}

export interface OtherGodownStock {
  godownId: string;
  code: string;
  name: string;
  availableQty: number;
  phone: string;
}

export interface GodownProduct {
  godownProductId: string;
  productId: string;
  sku: string;
  name: string;
  variety: string | null;
  categoryId: string;
  categoryName: string;
  locationId: string;
  baseUnit: BaseUnit;
  salesUnit: string;
  conversionFactorMillis: number;
  minOrderQty: number;
  maxOrderQty: number;
  shippingWeightGrams: number;
  ratePaise: number;
  ratePerBaseUnitPaise: number;
  isEnabled: boolean;
  availableSalesQty: number;
  reservedSalesQty: number;
  lowStockThreshold: number;
  isLowStock: boolean;
  isLoose?: boolean;
  packLabel?: string | null;
  packSizeMilli?: number | null;
  minQtyMilli?: number | null;
  qtyStepMilli?: number | null;
  allowCustomQty?: boolean;
  availableQtyMilli?: number;
  description: string;
  imageKey: string;
  otherGodownsStock?: OtherGodownStock[];
}

export interface DeliveryQuote {
  locationId: string;
  subtotalPaise: number;
  deliveryChargePaise: number;
  totalShippingWeightGrams: number;
  totalBaseUnitQtyMillis: number;
  grandTotalPaise: number;
  ruleApplied: string;
}

export interface BookingItem {
  id: string;
  godownProductId: string;
  productId: string;
  productNameSnapshot: string;
  sku: string;
  salesUnitSnapshot: string;
  baseUnitSnapshot: BaseUnit;
  conversionFactorMillisSnapshot: number;
  ratePaiseSnapshot: number;
  qty: number;
  baseUnitQtyMillis: number;
  shippingWeightGrams: number;
  lineTotalPaise: number;
}

export interface Booking {
  id: string;
  bookingNumber: string;
  customerId: string;
  locationId: string;
  locationName: string;
  status: BookingStatus;
  subtotalPaise: number;
  deliveryChargePaise: number;
  totalShippingWeightGrams: number;
  grandTotalPaise: number;
  deliveryAddressSnapshot: string | null;
  deliveryPincode: string | null;
  customerNotes: string | null;
  rejectionReason: string | null;
  cancellationReason: string | null;
  vehicleNumber: string | null;
  driverName: string | null;
  driverPhone: string | null;
  deliverySlotLabel: string | null;
  createdAt: string;
  items: BookingItem[];
  history?: { id: string; toStatus: BookingStatus; reason: string | null; createdAt: string }[];
}

export interface ComplaintMessage {
  id: string;
  complaintId: string;
  senderUserId: string;
  senderRole: 'CUSTOMER' | 'LOCATION_ADMIN' | 'SUPER_ADMIN';
  senderName: string;
  message: string;
  statusChangeTo: string | null;
  createdAt: string;
}

export interface Complaint {
  id: string;
  bookingId: string;
  bookingNumber: string;
  category: 'SHORTAGE' | 'DAMAGED_GOODS' | 'INCORRECT_ITEMS' | 'OTHER';
  description: string;
  affectedQuantity?: string | null;
  status: string;
  resolutionNotes: string | null;
  latestAdminResponse?: string | null;
  messages?: ComplaintMessage[];
  createdAt: string;
  updatedAt?: string;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}
