export type ShipmentRow = {
  id: string; code: string; propertyId: string; status: string; originHub: string; mode: string; carrier: string | null; vesselRef: string | null;
  plannedDeparture: string | null; departedOn: string | null; eta: string | null; arrivedAt: string | null; etaRevisions: number;
  orders: number; lineCount: number; unloaded: number; properties: string[]; goodsValue: string; fees: string; delayed: boolean; delayHours: number;
};

export type ShipmentLine = {
  id: string; orderId: string; orderNo: string; supplierId: string; supplier: string; propertyId: string; poLineId: string;
  itemId: string; itemCode: string; itemName: string; unit: string; loadedQty: string; weightKg: string | null; packages: number | null;
  unitPrice: string; goodsValue: string; freightAlloc: string; remaining: string | null;
  unloadedAt: string | null; unloadedBy: string | null; goodQty: string | null; shortQty: string | null; damagedQty: string | null;
  receivedValue: string; claimedValue: string; stockDocId: string | null;
  claims: { kind: string; qty: string; value: string; claimNo: string }[];
};

export type ShipmentView = {
  id: string; code: string; propertyId: string; status: string; originHub: string; mode: string; carrierId: string | null; carrier: string | null; vesselRef: string | null;
  allocationMethod: string; freightFee: string; portFee: string; otherFee: string; feeVat: string;
  feeInvoiceSerial: string | null; feeInvoiceNo: string | null; feeInvoiceDate: string | null;
  plannedDeparture: string | null; etaAt: string | null; eta: string | null; etaRevisions: number; etaNote: string | null;
  departedOn: string | null; departedBy: string | null; arrivedAt: string | null; closedAt: string | null; cancelReason: string | null; note: string | null; createdBy: string;
  delayed: boolean; delayHours: number;
  lines: ShipmentLine[];
  claims: { id: string; claimNo: string; partyType: string; supplier: string; propertyId: string; amount: string; settled: string; status: string }[];
};

export type Candidate = {
  orderId: string; orderNo: string; propertyId: string; supplier: string; expectedDate: string | null;
  lines: { poLineId: string; item: string; unit: string; remaining: string; unitPrice: string }[];
};

export type TransitLedger = {
  asOf: string; graceHours: number; leadDays: number; total: string;
  properties: {
    propertyId: string; subledger: string; gl151: string; difference: string;
    shipments: {
      id: string; code: string; status: string; originHub: string; mode: string; carrier: string | null; departedOn: string | null; eta: string | null; arrivedAt: string | null;
      etaRevisions: number; ageDays: number; delayed: boolean; delayHours: number; goods: string; freight: string;
      lines: { id: string; orderNo: string; supplier: string; item: string; unit: string; qty: string; goods: string; freight: string }[];
    }[];
  }[];
};

export type ClaimRow = {
  id: string; claimNo: string; shipmentId: string; shipment: string; propertyId: string; partyType: string; supplierId: string; supplier: string;
  amount: string; settled: string; outstanding: string; status: string; createdAt: string; createdBy: string; closedAt: string | null;
  lines: { kind: string; qty: string; value: string; note: string; photoIds: string[]; item: string; unit: string; orderNo: string }[];
  settlements: { kind: string; amount: string; reason: string | null; createdBy: string; createdAt: string }[];
};

export type PackagingBoard = {
  returnDays: number;
  types: {
    typeId: string; code: string; name: string; kind: string; supplier: string; depositPerUnit: string; isActive: boolean;
    received: number; returned: number; credited: number; rejected: number; lost: number; onHand: number; inReturn: number; oldestHeld: string | null;
    overdue: boolean; carrying: string; deposit: string;
  }[];
  returns: {
    id: string; returnNo: string; type: string; supplier: string; qty: number; carrierName: string | null; waybill: string | null; dispatchedOn: string;
    status: string; creditedQty: number | null; rejectedQty: number | null; settleKind: string | null; settledAt: string | null; note: string | null; amount: string;
  }[];
  moves: { id: string; typeId: string; kind: string; qty: number; amount: string; moveDate: string; ref: string | null; note: string | null; createdBy: string }[];
};

export type SupplierLite = { id: string; code: string; name: string; isActive: boolean };
