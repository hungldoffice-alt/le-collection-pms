import type { AllotmentKindCode } from '@lc/shared';

export interface Settlement { id: string; period: string; contractedNights: number; guaranteedNights: number; pickedNights: number; shortfallNights: number; amount: string; folioId: string | null; arInvoiceNo: string | null; note: string | null; createdBy: string; createdAt: string; voidedAt: string | null; voidedBy: string | null; voidReason: string | null }
export interface PeriodRow {
  period: string; from: string; to: string; contracted: number; picked: number; guaranteed: number; shortfall: number; avgRate: string; amount: string; usedBp: number;
  state: 'SETTLED' | 'DUE' | 'RUNNING' | 'FUTURE';
  settled: Settlement | null;
  einvoice: { status: 'PENDING' | 'ISSUED' | 'FAILED'; symbol: string; number: number | null } | null;
  lines: { night: string; roomType: string; rooms: number; picked: number; unused: number; rate: string; amount: string }[];
}
export interface SettlementView {
  contract: { id: string; code: string; propertyId: string; agent: { id: string; code: string; name: string; taxCode: string | null; address: string | null; isForeign: boolean }; isActive: boolean; allotmentKind: AllotmentKindCode; cutoffDays: number; commitBp: number | null; commitBasis: 'MONTH' | 'CONTRACT'; penaltyBp: number; validFrom: string; validTo: string; endedOn: string | null; awaitingEcontract?: boolean; rates: { roomTypeId: string; rate: string; roomType: { code: string; name: string } }[] };
  businessDate: string;
  periods: PeriodRow[];
  voided: Settlement[];
}
export interface Cell { roomTypeId: string; night: string; rooms: number; picked: number; released: boolean; past: boolean; outstanding: number }
