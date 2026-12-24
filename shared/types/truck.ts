export type TruckLoadStatus =
  | 'DRAFT'
  | 'IN_TRANSIT'
  | 'PARTIALLY_RECEIVED'
  | 'DISCREPANCY'
  | 'REFUSED'
  | 'COMPLETED'
  | 'CANCELLED';

export type TruckAllocationStatus =
  | 'PLANNED'
  | 'IN_TRANSIT'
  | 'ARRIVED'
  | 'UNLOADING'
  | 'COUNTED_BY_STAFF'
  | 'RECOUNT_REQUESTED'
  | 'RECEIVED'
  | 'DISCREPANCY'
  | 'REFUSED'
  | 'CANCELLED';

export type StockResolutionStatus = 'NONE' | 'PENDING' | 'STOCK_CLOSED';
export type StockResolutionAction =
  | 'REALLOCATED_FROM_STOP'
  | 'REVISED_MANIFEST'
  | 'QUARANTINE_RETAINED'
  | 'WRITE_OFF'
  | 'RETURNED_TO_SUPPLIER';

export type FinancialClaimStatus =
  | 'NOT_APPLICABLE'
  | 'CLAIM_OPEN'
  | 'PARTIALLY_SETTLED'
  | 'SETTLED'
  | 'WRITTEN_OFF';

export type ClaimType =
  | 'SUPPLIER_CREDIT_NOTE'
  | 'TRANSPORTER_CLAIM'
  | 'WRITE_OFF'
  | 'REJECTED_RETURN'
  | 'NONE';

export interface TruckLoadItemDto {
  id: string;
  truckLoadId: string;
  sku: string;
  productName: string;
  hsnCode?: string | null;
  gstRate?: number | null;
  salesUnit: string;
  unitWeightKg: number;
  batchNo: string;
  expiryDate?: string | null;
  expectedTotalWeightKg?: number | null;
  totalLoadedQty: number;
  unitCost?: number | null; // Super Admin only
}

export interface AllocationAssigneeDto {
  id: string;
  allocationId: string;
  userId: string;
  userName: string;
  staffCode?: string | null;
  roleInTask: 'LEAD' | 'HELPER';
  assignedAt: string;
  unassignedAt?: string | null;
  reassignReason?: string | null;
}

export interface CountRevisionDto {
  id: string;
  allocationId: string;
  revisionNo: number;
  action: 'SUBMITTED' | 'RECOUNT_REQUESTED' | 'VOIDED_FOR_REALLOCATION' | 'ADMIN_EDITED';
  goodQty: number;
  damagedQty: number;
  weighbridgeWeightKg?: number | null;
  note?: string | null;
  reason?: string | null;
  performedBy: string;
  performedByName?: string;
  createdAt: string;
}

export interface MediaAttachmentDto {
  id: string;
  entityType: 'TRUCK_INVOICE' | 'COUNT_EVIDENCE' | 'GRN_EVIDENCE' | 'REFUSAL_DOC' | 'CLAIM_DOC' | 'QUARANTINE_OUT_DOC';
  entityId: string;
  godownId?: string | null;
  url: string;
  mimeType: string;
  sizeBytes: number;
  createdAt: string;
}

export interface TruckAllocationDto {
  id: string;
  truckLoadId: string;
  truckLoadCode?: string;
  truckLoadItemId: string;
  godownId: string;
  godownName?: string;
  godownCode?: string;
  sku: string;
  productName?: string;
  salesUnit?: string;
  unitWeightKg?: number;
  batchNo?: string;
  expiryDate?: string | null;
  stopOrder: number;
  plannedQty?: number | null; // Omitted for blind count staff before GRN
  leadStaffId?: string | null;
  leadStaffName?: string | null;
  staffGoodQty?: number | null;
  staffDamagedQty?: number | null;
  staffNote?: string | null;
  countedBy?: string | null;
  countedAt?: string | null;
  approvedGoodQty?: number | null;
  approvedDamagedQty?: number | null;
  adminOverrideReason?: string | null;
  adminNote?: string | null;
  approvedBy?: string | null;
  receivedAt?: string | null;
  creditedGoodQty: number;
  shortageQty?: number | null;
  excessQty?: number | null;
  arrivedAt?: string | null;
  unloadingStartedAt?: string | null;
  unloadingCompletedAt?: string | null;
  weighbridgeWeightKg?: number | null;
  weightVariancePct?: number | null;
  status: TruckAllocationStatus;
  refusalReason?: string | null;
  returnDocUrl?: string | null;
  stockResolutionStatus: StockResolutionStatus;
  stockResolutionAction?: StockResolutionAction | null;
  financialClaimStatus: FinancialClaimStatus;
  claimType?: ClaimType | null;
  creditNoteNo?: string | null;
  creditAmount?: number | null; // Super Admin only
  claimRefNo?: string | null;
  claimOutcome?: string | null;
  claimDocUrl?: string | null;
  resolutionNote?: string | null;
  isBlindCount?: boolean;
  grnRefId?: string | null;
  assignees?: AllocationAssigneeDto[];
  attachments?: MediaAttachmentDto[];
  revisions?: CountRevisionDto[];
}

export interface TruckLoadDto {
  id: string;
  truckLoadId: string;
  vehicleNo: string;
  driverName: string;
  driverPhone?: string | null;
  supplierName: string;
  supplierGstin?: string | null;
  supplierInvoiceNo?: string | null;
  ewayBillNo?: string | null;
  invoicePhotoUrl?: string | null;
  expectedArrivalDate: string;
  isBlindCount: boolean;
  status: TruckLoadStatus;
  notes?: string | null;
  dispatchedAt?: string | null;
  completedAt?: string | null;
  createdAt: string;
  items?: TruckLoadItemDto[];
  allocations?: TruckAllocationDto[];
}
