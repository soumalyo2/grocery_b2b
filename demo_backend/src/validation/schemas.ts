import { z } from 'zod';

export const sendOtpSchema = z.object({
  phone: z.string().trim().min(10, 'Valid 10-digit phone number required').max(16),
});

export const verifyOtpSchema = z.object({
  phone: z.string().trim().min(10).max(16),
  otp: z.string().trim().length(6, '6-digit OTP required'),
  name: z.string().trim().min(2).max(100).optional(),
  shopName: z.string().trim().min(2).max(120).optional(),
  ownerName: z.string().trim().min(2).max(100).optional(),
  gstin: z.string().trim().max(20).optional().nullable(),
});

export const updateProfileSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  shopName: z.string().trim().min(2).max(120).optional(),
  ownerName: z.string().trim().min(2).max(100).optional(),
  gstin: z.string().trim().max(20).optional().nullable(),
});

export const addAddressSchema = z.object({
  label: z.string().trim().min(2).max(40),
  addressLine: z.string().trim().min(4).max(240),
  area: z.string().trim().max(100).default(''),
  pincode: z.string().trim().regex(/^\d{6}$/, 'Enter a valid 6-digit pincode'),
  isDefault: z.boolean().default(true),
  locationId: z.string().trim().min(1).optional(),
});

export const loginSchema = z.object({
  phone: z.string().trim().min(10).max(16),
  password: z.string().min(1),
});

export const quoteSchema = z.object({
  locationId: z.string().min(1),
  pincode: z.string().trim().optional().nullable(),
  items: z
    .array(
      z.object({
        godownProductId: z.string().min(1),
        qty: z.number().int().positive(),
      })
    )
    .min(1),
});

export const createBookingSchema = z.object({
  locationId: z.string().min(1),
  addressId: z.string().optional().nullable(),
  deliveryAddressSnapshot: z.string().optional().nullable(),
  deliveryPincode: z.string().optional().nullable(),
  customerNotes: z.string().max(400).optional().nullable(),
  idempotencyKey: z.string().min(4).max(120).optional(),
  items: z
    .array(
      z.object({
        godownProductId: z.string().min(1),
        qty: z.number().positive(),
        qtyMilli: z.number().int().positive().optional(),
        displayUnit: z.string().max(12).optional().nullable(),
        expectedRatePaise: z.number().int().nonnegative().optional(),
        expectedConversionMillis: z.number().int().positive().optional(),
      })
    )
    .min(1),
});

export const rejectBookingSchema = z.object({
  reason: z.string().trim().min(3, 'Rejection reason is required').max(500),
});

export const cancelRequestSchema = z.object({
  reason: z.string().trim().min(3, 'Cancellation reason is required').max(500),
});

export const cancelDecisionSchema = z.object({
  approve: z.boolean(),
  note: z.string().trim().max(400).optional(),
});

export const deliveryUpdateSchema = z.object({
  status: z.enum(['PREPARING', 'PACKED', 'VEHICLE_ASSIGNED', 'OUT_FOR_DELIVERY', 'DELIVERED']),
  vehicleId: z.string().optional().nullable(),
  driverId: z.string().optional().nullable(),
  deliverySlotId: z.string().optional().nullable(),
  note: z.string().max(300).optional(),
});

export const overrideBookingSchema = z.object({
  newStatus: z.enum(['ACCEPTED', 'REJECTED', 'CANCELLED']),
  reason: z.string().trim().min(3).max(500),
});

export const adjustStockSchema = z.object({
  locationId: z.string().min(1).optional(),
  godownProductId: z.string().min(1),
  deltaQty: z.number().int().refine((v) => v !== 0, 'Adjustment cannot be zero'),
  reason: z.string().trim().min(3).max(300),
});

export const transferStockSchema = z.object({
  fromLocationId: z.string().min(1),
  toLocationId: z.string().min(1),
  productId: z.string().min(1),
  qty: z.number().int().positive(),
  reason: z.string().trim().min(3).max(300),
});

export const updateGodownProductSchema = z.object({
  salesUnit: z.string().trim().min(1).max(30).optional(),
  conversionFactorMillis: z.number().int().positive().optional(),
  minOrderQty: z.number().int().positive().optional(),
  maxOrderQty: z.number().int().positive().optional(),
  shippingWeightGrams: z.number().int().nonnegative().optional(),
  ratePaise: z.number().int().nonnegative().optional(),
  isEnabled: z.boolean().optional(),
  applyToAllHubs: z.boolean().optional(),
  reason: z.string().max(300).optional(),
});

export const updateDeliveryRuleSchema = z.object({
  baseWeightGrams: z.number().int().positive(),
  baseChargePaise: z.number().int().nonnegative(),
  additionalSlabGrams: z.number().int().positive(),
  additionalSlabChargePaise: z.number().int().nonnegative(),
  minChargePaise: z.number().int().nonnegative(),
  freeDeliveryThresholdPaise: z.number().int().nonnegative().nullable(),
  isActive: z.boolean(),
});

export const createComplaintSchema = z.object({
  bookingId: z.string().min(1),
  category: z.enum(['SHORTAGE', 'DAMAGED_GOODS', 'INCORRECT_ITEMS', 'OTHER']),
  description: z.string().trim().min(5).max(800),
  affectedQuantity: z.string().max(120).optional().nullable(),
  attachmentNote: z.string().max(300).optional().nullable(),
});

export const updateComplaintSchema = z.object({
  status: z.enum(['OPEN', 'IN_REVIEW', 'RESOLVED', 'ESCALATED']),
  resolutionNotes: z.string().trim().min(2).max(800),
});

export const addComplaintMessageSchema = z.object({
  message: z.string().trim().min(1, 'Message cannot be empty').max(2000),
});

export const createAdminSchema = z.object({
  name: z.string().trim().min(2).max(100),
  phone: z.string().trim().min(10).max(16),
  password: z.string().min(6).max(100),
  locationId: z.string().min(1),
});

export const updateAdminSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  locationId: z.string().min(1).optional(),
  isActive: z.boolean().optional(),
});

export const resetAdminPasswordSchema = z.object({
  newPassword: z.string().min(6).max(100),
});

export const resetCustomerPasswordSchema = z.object({
  newPassword: z.string().min(6).max(100),
  reason: z.string().trim().min(3, 'Audit reason required').max(300),
});

export const deleteCustomerSchema = z.object({
  reason: z.string().trim().min(3, 'Audit reason required').max(300),
});

export const addPincodeSchema = z.object({
  pincode: z.string().trim().regex(/^\d{6}$/),
  areaName: z.string().trim().min(2).max(120),
  locationId: z.string().min(1),
  extraChargePaise: z.number().int().nonnegative().default(0),
});

export const createGodownScopedProductSchema = z.object({
  sku: z.string().trim().min(2, 'SKU is required').max(40).transform((s) => s.toUpperCase()),
  name: z.string().trim().min(2, 'Product name is required').max(150),
  variety: z.string().trim().max(100).optional().nullable(),
  categoryId: z.string().trim().optional(),
  newCategoryName: z.string().trim().min(2).max(80).optional(),
  salesUnit: z.string().trim().min(1).max(30).default('Bag'),
  baseUnit: z.enum(['kg', 'L']).default('kg'),
  conversionFactorMillis: z.number().int().positive('Conversion factor must be > 0').default(1000),
  ratePaise: z.number().int().positive('Rate must be > 0'),
  minOrderQty: z.number().int().positive().default(1),
  maxOrderQty: z.number().int().positive().default(500),
  shippingWeightGrams: z.number().int().nonnegative().optional(),
  description: z.string().max(500).default(''),
  imageKey: z.string().max(60).default('staples'),
  isLoose: z.boolean().optional(),
  packLabel: z.string().trim().max(30).optional().nullable(),
  packSizeMilli: z.number().int().positive().optional().nullable(),
  minQtyMilli: z.number().int().positive().optional().nullable(),
  qtyStepMilli: z.number().int().positive().optional().nullable(),
  allowCustomQty: z.boolean().optional(),
  sourceProductId: z.string().trim().optional().nullable(),
  idempotencyKey: z.string().min(4).max(120).optional(),
  allocations: z
    .array(
      z.object({
        locationId: z.string().min(1),
        initialStockQty: z.number().int().nonnegative().default(0),
        initialBaseQtyMilli: z.number().int().nonnegative().optional(),
        initialPackCount: z.number().int().nonnegative().optional(),
        lowStockThreshold: z.number().int().nonnegative().default(15),
      })
    )
    .min(1, 'Select at least one target godown'),
});

export const assignProductToHubSchema = z.object({
  locationId: z.string().min(1),
  initialStockQty: z.number().int().nonnegative().default(0),
  lowStockThreshold: z.number().int().nonnegative().default(15),
  ratePaise: z.number().int().positive().optional(),
});
