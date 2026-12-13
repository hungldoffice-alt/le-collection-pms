export interface FocRoom { id: string; room: string; reservation: string; checkIn: string; checkOut: string; rate: string }
export interface FocGrant { id: string; night: string; room: string; reservation: string; status: string; originalRate: string; reason: string; grantedBy: string; grantedAt: string }
export interface FocStatus {
  event: { id: string; code: string; name: string; propertyId: string };
  businessDate: string;
  contract: { id: string; code: string; focPerPaid: number | null; focMaxPerGroup: number | null } | null;
  total: number;
  granted: number;
  paid: number;
  eligible: number;
  available: number;
  over: boolean;
  grants: FocGrant[];
  rooms: FocRoom[];
}
