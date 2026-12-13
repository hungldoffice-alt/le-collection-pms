export interface Partner { id: string; name: string; role: string; organizationId: string | null; shareBp: number }
export interface Contract {
  id: string; code: string; propertyId: string; propertyName: string; kind: string; name: string; startDate: string; endDate: string | null;
  baseFeeBp: number; baseFeeOn: string; incentiveFeeBp: number; incentiveHurdleBp: number; ffeReserveBp: number; includeCorporateAlloc: boolean; lossCarryForward: boolean;
  isActive: boolean; note: string | null; partners: Partner[]; lastIssued: { period: string; distributable: string; lossOut: string } | null; canEdit: boolean;
}
export interface Step { key: string; label: string; amount: string }
export interface Preview {
  period: string; prevPeriod: string | null; blockers: string[];
  pnl: { revenue: string; directCost: string; fixedCost: string; corporateAlloc: string; interCompany: string };
  waterfall: { revenue: string; operatingCost: string; gop: string; gopMarginBp: number | null; baseFee: string; incentiveFee: string; incentiveEligible: boolean; ffeReserve: string; ndp: string; lossIn: string; lossUsed: string; lossOut: string; shortfall: string; distributable: string; steps: Step[] };
  allocations: { partnerId: string; partnerName: string; role: string; shareBp: number; amount: string }[];
}
export interface Statement {
  id: string; statementNo: string; contractId: string; propertyId: string; period: string; revenue: string; gop: string; baseFee: string; incentiveFee: string; ffeReserve: string;
  ndp: string; lossIn: string; lossUsed: string; lossOut: string; distributable: string; status: 'ISSUED' | 'VOID'; issuedBy: string; issuedAt: string; voidedBy: string | null; voidReason: string | null;
  allocations: { id: string; partnerName: string; role: string; shareBp: number; amount: string }[]; contract: { code: string; name: string };
}
export interface Org { id: string; code: string; name: string }
