export interface Tier { minRoomNights: number; rebateBp: number }
export interface Production {
  contract: { id: string; code: string; propertyId: string; agent: { id: string; code: string; name: string }; focPerPaid: number | null; focMaxPerGroup: number | null; tiers: Tier[] };
  year: number;
  months: { month: string; roomNights: number; net: string }[];
  roomNights: number;
  base: string;
  tier: Tier | null;
  next: Tier | null;
  toNext: number | null;
  rebate: string;
  accrued: string;
  accruals: { period: string; roomNights: number; base: string; rebateBp: number; cumulative: string; delta: string; createdBy: string; createdAt: string }[];
}
