export type WarehouseEventType =
  | 'ASSIGN_IN'
  | 'QUICK_IN'
  | 'QUICK_OUT'
  | 'SPLIT_IN'
  | 'SPLIT_OUT'
  | 'MOVE_IN'
  | 'MOVE_OUT'
  | 'SALE_OUT'
  | 'RETURN_IN'
  | 'GRN_IN';

export type SkuPlacementStatus = 'UNASSIGNED' | 'IN_OTHER_WH' | 'IN_THIS_WH';

export type CanvasNoteTone = 'ochre' | 'sage' | 'steel' | 'sand';

export interface WarehouseNode {
  id: string;
  code: string;
  hubId: string;
  name: string;
  spaceTag: string | null;
  spaceNotes: string | null;
  isPrimary: boolean;
  isActive: boolean;
  skuCount: number;
  totalValuePaise: number;
  lastUpdatedAt: string | null;
  lastUpdatedBy: string | null;
}

export interface HubCanvasSummary {
  hubId: string;
  code: string;
  name: string;
  adminName: string | null;
  adminPhone: string | null;
  activeStaffCount: number;
  warehouseCount: number;
  totalSkus: number;
  hubInventoryValuePaise: number;
  allocatedStockValuePaise: number;
  unallocatedSkuCount: number;
}

export interface WarehouseStockItem {
  id: string;
  warehouseId: string;
  hubId: string;
  productId: string;
  sku: string;
  name: string;
  categoryId: string;
  categoryName: string;
  unit: string;
  isLoose: boolean;
  packLabel: string | null;
  packSizeMilli: number | null;
  qtyMilli: number;
  displayQty: string;
  ratePaise: number;
  valuePaise: number;
  hubAvailableMilli: number;
  updatedBy: string | null;
  updatedAt: string;
}

export interface WarehouseLedgerEntry {
  id: string;
  warehouseId: string;
  hubId: string;
  productId: string;
  sku: string;
  productName: string;
  unit: string;
  isLoose: boolean;
  eventType: WarehouseEventType;
  qtyDeltaMilli: number;
  balanceAfterMilli: number;
  refType: string | null;
  refId: string | null;
  note: string | null;
  actorId: string | null;
  actorName: string | null;
  actorCode: string | null;
  createdAt: string;
}

export interface CanvasNote {
  id: string;
  hubId: string | null;
  text: string;
  colorTone: CanvasNoteTone;
  createdBy: string | null;
  createdByName: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CanvasNodeLayout {
  nodeKey: string;
  x: number;
  y: number;
  updatedBy: string | null;
  updatedAt: string;
}

export interface WarehouseMapPayload {
  hubs: HubCanvasSummary[];
  warehouses: WarehouseNode[];
  notes: CanvasNote[];
  layouts: CanvasNodeLayout[];
  summary: {
    totalHubs: number;
    totalWarehouses: number;
    globalInventoryValuePaise: number;
    allocatedValuePaise: number;
  };
  recentFlows: WarehouseLedgerEntry[];
}

export interface WarehousePickerSku {
  productId: string;
  sku: string;
  name: string;
  categoryId: string;
  categoryName: string;
  unit: string;
  isLoose: boolean;
  packLabel: string | null;
  packSizeMilli: number | null;
  ratePaise: number;
  hubAvailableMilli: number;
  status: SkuPlacementStatus;
  currentQtyMilli: number;
  sources: Array<{
    warehouseId: string;
    code: string;
    name: string;
    qtyMilli: number;
  }>;
}
