export type PosRole = 'SUPER_ADMIN' | 'LOCATION_ADMIN' | 'STAFF' | 'CUSTOMER';

export type CustomerType = 'DAILY' | 'MONTHLY';

export type OrderType = 'WALK_IN' | 'DELIVERY' | 'ADMIN_ASSISTED';

export type PaymentMode = 'CASH' | 'UPI' | 'BANK_TRANSFER' | 'CREDIT_ADJUSTMENT';

export type RefundMode = 'CASH' | 'UPI' | 'STORE_CREDIT' | null;

export type ItemRateUnitType = 'BOX' | 'BAG' | 'KG' | 'G' | 'LITER' | 'ML' | 'PIECE';

export type ItemRateBaseUnit = 'box' | 'kg' | 'liter';

export interface Branch {
  id: string;
  code: string;
  name: string;
  address: string;
  city: string;
  pincode: string;
  gstin?: string | null;
  isActive: boolean;
  createdAt: string;
}

export interface ItemRate {
  id: string;
  productId: string;
  unitType: ItemRateUnitType;
  isLoose: boolean;
  baseUnit: ItemRateBaseUnit;
  conversionFactor: number;
  sellingPricePaise: number;
  hsnCode?: string | null;
  gstRatePercent: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface InvoicePaymentInput {
  paymentMode: PaymentMode;
  amountPaise: number;
  referenceNo?: string | null;
  notes?: string | null;
}

export interface CreateInvoiceItemInput {
  productId: string;
  itemRateId?: string | null;
  qty: number;
  unitType?: ItemRateUnitType;
  isLoose?: boolean;
  conversionFactor?: number;
  unitPricePaise?: number;
  gstRatePercent?: number;
}

export interface CreateInvoicePayload {
  branchId: string;
  godownId: string;
  customerId: string;
  bookingId?: string | null;
  orderType: OrderType;
  deliveryFeePaise?: number;
  isTaxEnabled?: boolean;
  notes?: string | null;
  items: CreateInvoiceItemInput[];
  payments?: InvoicePaymentInput[];
}

export interface CollectDueInstallmentPayload {
  invoiceId: string;
  customerId: string;
  paymentMode: PaymentMode;
  amountPaise: number;
  referenceNo?: string | null;
  notes?: string | null;
}

export interface ProcessReturnPayload {
  invoiceId: string;
  invoiceItemId: string;
  returnQty: number;
  refundMode?: RefundMode;
  reason: string;
}
