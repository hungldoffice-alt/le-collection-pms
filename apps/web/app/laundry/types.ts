export interface LaundryItem {
  id: string;
  seq: number;
  tag: string;
  description: string;
  service: string | null;
  quantity: number;
  unitPrice: string;
  conditionCode: string | null;
  conditionNote: string | null;
  photoMediaId: string | null;
  deliveredQty: number | null;
  damagedQty: number | null;
  folioLineId: string | null;
}
export interface LaundryClaim {
  id: string;
  claimNo: string;
  orderId: string;
  itemId: string | null;
  kind: string;
  quantity: number;
  description: string;
  amountClaimed: string;
  status: string;
  source: string;
  openedBy: string;
  openedAt: string;
  decidedBy: string | null;
  decidedAt: string | null;
  decisionNote: string | null;
  amountAccepted: string | null;
  settledBy: string | null;
  settledAt: string | null;
  settlementRef: string | null;
  order?: { orderNo: string; stream: string; client: { name: string } | null; roomNumber: string | null };
}
export interface LaundryOrder {
  id: string;
  orderNo: string;
  plantPropertyId: string;
  stream: 'CHAIN_INTERNAL_LINEN' | 'GUEST_VALET_ITEMIZED' | 'EXTERNAL_B2B_CLIENT';
  streamLabel: string;
  status: 'RECEIVED' | 'PROCESSING' | 'READY' | 'DELIVERED' | 'CANCELLED';
  receivedAt: string;
  receivedBy: string;
  express: boolean;
  dueAt: string | null;
  slaBreachedAt: string | null;
  readyAt: string | null;
  deliveredAt: string | null;
  deliveredBy: string | null;
  cancelReason: string | null;
  note: string | null;
  sourcePropertyId: string | null;
  roomNumber: string | null;
  guestName: string | null;
  signoffName: string | null;
  signoffAt: string | null;
  signoffMediaId: string | null;
  manifestSha256: string | null;
  minutesLeft: number | null;
  total: string;
  items: LaundryItem[];
  claims: LaundryClaim[];
  client: { id: string; code: string; name: string } | null;
  batch: { id: string; batchNo: string } | null;
}
export interface LaundryList {
  orders: LaundryOrder[];
  summary: { open: number; valetOpen: number; valetLate: number; valetDueSoon: number; openClaims: number };
  sla: { cutoff: string; dueTime: string; expressHours: number };
}
export interface LaundryClient {
  id: string;
  code: string;
  name: string;
  taxCode: string | null;
  contactName: string | null;
  phone: string | null;
  claimDays: number;
  isActive: boolean;
}
export interface InHouse { id: string; code: string; guestName: string; rooms: string[] }
export interface Batch { id: string; batchNo: string; runDate: string; plant: string; laundryStream: string | null }
