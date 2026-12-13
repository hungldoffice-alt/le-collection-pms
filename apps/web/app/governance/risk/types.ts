export type Indicator = { code: string; domain: string; label: string; count: number; detail: string; likelihood: number; impact: number; score: number; level: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL'; source: 'LIVE' | 'MANUAL'; link?: string };
export type Summary = { indicators: Indicator[]; grid: number[][]; byDomain: { domain: string; label: string; count: number; maxScore: number; level: Indicator['level'] | null }[]; maxScore: number; level: Indicator['level'] | null };
export type RiskEntry = { id: string; code: string; title: string; domain: string; propertyId: string | null; likelihood: number; impact: number; owner: string; mitigation: string; reviewDue: string; status: string; statusLabel: string; score: number; level: Indicator['level']; overdue: boolean; createdBy: string };
export type RiskView = {
  today: string;
  domains: { code: string; label: string }[];
  properties: ({ propertyId: string; name: string } & Summary)[];
  entities: ({ entityKey: string; name: string; taxCode: string | null; propertyIds: string[] } & Summary)[];
  chain: Summary | null;
  chainEditable: boolean;
  entries: RiskEntry[];
};
