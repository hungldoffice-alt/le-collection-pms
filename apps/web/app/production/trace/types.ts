export type TreatmentLog = { id: string; logDate: string; shift: string; shiftLabel: string; operator: string; roFeedTds: number; roPermeateTds: number; roPressureBar: number | null; uvOk: boolean; uvLampHours: number | null; ozonePpm: number; issues: string[]; ok: boolean; note: string | null; createdBy: string; createdAt: string };
export type TreatmentLimits = { roPermeateTdsMax: number; roRejectionMinPct: number; ozoneMin: number; ozoneMax: number; uvLampHoursMax: number };
export type Recipient = { accountId: string; label: string; counterpartyPropertyId: string | null; customerName: string | null; deliveredQty: number; firstDeliveredOn: string; lastDeliveredOn: string };
export type RecallLine = { id: string; label: string; counterpartyPropertyId: string | null; customerName: string | null; deliveredQty: number; retrievedQty: number; status: string; statusLabel: string; firstDeliveredOn: string; lastDeliveredOn: string; note: string | null; updatedBy: string | null; updatedAt: string | null };
export type Recall = { id: string; recallNo: string; batchId: string; propertyId: string; recallClass: string; classLabel: string; reason: string; quarantinedQty: number; dispatchedQty: number; manifestSha256: string; status: 'OPEN' | 'CLOSED'; initiatedBy: string; initiatedAt: string; closedBy: string | null; closedAt: string | null; closeNote: string | null; lines: RecallLine[]; open: number; batch?: { batchNo: string; product: string; runDate: string }; isPlant?: boolean };
export type Trace = {
  batch: { id: string; batchNo: string; product: string; runDate: string; unit: string; outputQty: number; dispatchedQty: number; remainingQty: number; recalledAt: string | null };
  upstream: {
    treatment: TreatmentLog[];
    materialLots: { lotId: string; lotNo: string | null; expiryDate: string | null; itemCode: string; itemName: string; qty: string }[];
    inputs: { itemId?: string | null; name: string; qty: string; unit: string; lotNo?: string | null }[];
    qc: { status: string | null; ph: number | null; tdsPpm: number | null; sterilization: string | null; sterilizationOk: boolean | null; issues: string[]; by: string | null; at: string | null; note: string | null };
  };
  downstream: { deliveries: { id: string; label: string; moveDate: string; qty: number; ref: string | null }[]; recipients: Recipient[] };
  recall: Recall | null;
};
export type LotHit = { lotNo: string; batches: { id: string; batchNo: string; runDate: string; product: string; recalledAt: string | null; qcStatus: string | null; lotNo: string | null; itemName: string; recipients: Recipient[] }[] };
