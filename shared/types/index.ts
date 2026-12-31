export type UserRole = 'CUSTOMER' | 'LOCATION_ADMIN' | 'STAFF' | 'GODOWN_STAFF' | 'SUPER_ADMIN';
export * from './pos';
export * from './truck';
export * from './warehouseMap';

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

export type BaseUnit = 'kg' | 'L' | 'pcs';

export interface LocationDto {
  id: string;
  name: string;
  code: string;
  address: string;
  isActive: boolean;
  createdAt: string;
}

export interface UserDto {
  id: string;
  name: string;
  phone: string;
  role: UserRole;
  locationId: string | null;
  locationCode?: string | null;
  locationName?: string | null;
  branchId?: string | null;
  branchName?: string | null;
  customerType?: 'DAILY' | 'MONTHLY';
  creditLimitPaise?: number;
  currentDuePaise?: number;
  shopName?: string | null;
  ownerName?: string | null;
  gstin?: string | null;
  email?: string | null;
  staffCode?: string | null;
  sessionVersion?: number;
  mustChangePassword?: boolean;
  lastLoginAt?: string | null;
  canBillPos?: boolean;
  canCollectDue?: boolean;
  canReceiveTrucks?: boolean;
  isActive: boolean;
  createdAt: string;
}

export interface CustomerAddressDto {
  id: string;
  customerId: string;
  label: string;
  addressLine: string;
  area: string;
  pincode: string;
  resolvedLocationId: string | null;
  resolvedLocationName: string | null;
  isDefault: boolean;
  createdAt: string;
}

export interface ServiceablePincodeDto {
  id: string;
  pincode: string;
  areaName: string;
  locationId: string;
  locationName: string;
  extraChargePaise: number;
  isActive: boolean;
}

export interface CategoryDto {
  id: string;
  name: string;
  slug: string;
  sortOrder: number;
}

export interface OtherGodownStockDto {
  godownId: string;
  code: string;
  name: string;
  availableQty: number;
  phone: string;
}

export interface GodownProductDto {
  godownProductId: string;
  productId: string;
  sku: string;
  name: string;
  variety: string | null;
  categoryId: string;
  categoryName: string;
  locationId: string;
  locationName?: string;
  baseUnit: BaseUnit;
  salesUnit: string;
  conversionFactorMillis: number;
  allowFractionalSalesUnit: boolean;
  minOrderQty: number;
  maxOrderQty: number;
  shippingWeightGrams: number;
  ratePaise: number;
  ratePerBaseUnitPaise: number;
  isEnabled: boolean;
  isGlobalActive: boolean;
  availableSalesQty: number;
  reservedSalesQty: number;
  lowStockThreshold: number;
  isLowStock: boolean;
  description: string;
  imageKey: string;
  isLoose?: boolean;
  packLabel?: string | null;
  packSizeMilli?: number | null;
  minQtyMilli?: number | null;
  qtyStepMilli?: number | null;
  allowCustomQty?: boolean;
  sourceProductId?: string | null;
  availableQtyMilli?: number;
  reservedQtyMilli?: number;
  otherGodownsStock?: OtherGodownStockDto[];
}

export interface DeliveryRuleDto {
  id: string;
  locationId: string;
  locationName?: string;
  baseWeightGrams: number;
  baseChargePaise: number;
  additionalSlabGrams: number;
  additionalSlabChargePaise: number;
  minChargePaise: number;
  freeDeliveryThresholdPaise: number | null;
  isActive: boolean;
}

export interface DeliveryQuoteDto {
  locationId: string;
  subtotalPaise: number;
  deliveryChargePaise: number;
  totalShippingWeightGrams: number;
  totalBaseUnitQtyMillis: number;
  grandTotalPaise: number;
  ruleApplied: string;
}

export interface BookingItemDto {
  id: string;
  bookingId: string;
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
  qtyMilli?: number | null;
  displayUnit?: string | null;
  isLooseLine?: boolean;
  ratePerBaseUnitPaise?: number | null;
  shippingWeightGrams: number;
  lineTotalPaise: number;
}

export interface BookingStatusHistoryDto {
  id: string;
  bookingId: string;
  fromStatus: BookingStatus | null;
  toStatus: BookingStatus;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  reason: string | null;
  createdAt: string;
}

export interface BookingDto {
  id: string;
  bookingNumber: string;
  customerId: string;
  customerName: string;
  customerPhone: string;
  shopName: string | null;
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
  decidedBy: string | null;
  decidedByName: string | null;
  decidedAt: string | null;
  createdAt: string;
  updatedAt: string;
  items: BookingItemDto[];
  history?: BookingStatusHistoryDto[];
}

export interface ComplaintMessageDto {
  id: string;
  complaintId: string;
  senderUserId: string;
  senderRole: UserRole;
  senderName: string;
  message: string;
  statusChangeTo: string | null;
  createdAt: string;
}

export interface ComplaintDto {
  id: string;
  bookingId: string;
  bookingNumber: string;
  customerId: string;
  customerName: string;
  customerPhone?: string;
  locationId: string;
  locationName: string;
  category: 'SHORTAGE' | 'DAMAGED_GOODS' | 'INCORRECT_ITEMS' | 'OTHER';
  description: string;
  affectedQuantity: string | null;
  attachmentNote: string | null;
  status: 'OPEN' | 'IN_REVIEW' | 'RESOLVED' | 'ESCALATED';
  resolutionNotes: string | null;
  latestAdminResponse?: string | null;
  messages?: ComplaintMessageDto[];
  createdAt: string;
  updatedAt: string;
}

export interface NotificationDto {
  id: string;
  userId: string | null;
  locationId: string | null;
  targetRole: string | null;
  title: string;
  message: string;
  isRead: boolean;
  createdAt: string;
}

export interface AuditLogDto {
  id: string;
  actorId: string;
  actorName: string;
  actorRole: UserRole;
  locationId: string | null;
  locationName: string | null;
  action: string;
  entityType: string;
  entityId: string | null;
  details: string | null;
  createdAt: string;
}

export interface SSEEventPayload {
  type:
    | 'BOOKING_CREATED'
    | 'BOOKING_UPDATED'
    | 'DELIVERY_UPDATED'
    | 'STOCK_UPDATED'
    | 'RATE_UPDATED'
    | 'UNIT_UPDATED'
    | 'PRODUCT_CREATED'
    | 'PRODUCT_UPDATED'
    | 'DELIVERY_RULE_UPDATED'
    | 'COMPLAINT_UPDATED'
    | 'LOCATION_UPDATED'
    | 'ADMIN_UPDATED'
    | 'WAREHOUSE_MAP_UPDATED'
    | 'CONNECTED';
  locationId?: string | null;
  bookingId?: string;
  productId?: string;
  warehouseId?: string;
  eventType?: string;
  sku?: string;
  deltaMilli?: number;
  timestamp: string;
  message?: string;
}

export interface OperationalInvoiceItemDto {
  productId: string;
  productName: string;
  sku: string;
  salesUnit: string;
  baseUnit: BaseUnit;
  salesQty: number;
  baseQtyFormatted: string;
  unitPriceInr: string;
  lineTotalInr: string;
}

export interface OperationalInvoiceDto {
  invoiceReference: string;
  challanReference: string;
  bookingId: string;
  bookingNumber: string;
  invoiceDate: string;
  buyerId: string;
  buyerName: string;
  buyerShopName: string;
  buyerPhone: string;
  deliveryAddress: string;
  deliveryPincode: string | null;
  godownId: string;
  godownName: string;
  godownCode: string;
  godownAddress: string;
  godownLegalName?: string | null;
  godownGstin?: string | null;
  godownState?: string | null;
  godownCity?: string | null;
  godownPhone?: string | null;
  godownMobile?: string | null;
  godownPincode?: string | null;
  buyerGstin?: string | null;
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
  roundOffPaise?: number;
  bookingStatus: BookingStatus;
  reservationStatus: 'ACTIVE' | 'RELEASED' | 'CONFIRMED';
  vehicleNumber: string | null;
  driverName: string | null;
  driverPhone: string | null;
  deliverySlotLabel: string | null;
  notes: string | null;
  totalWeightKg: string;
  subtotalInr: string;
  deliveryChargeInr: string;
  totalAmountInr: string;
  isOperationalBill: true;
  items: OperationalInvoiceItemDto[];
}
