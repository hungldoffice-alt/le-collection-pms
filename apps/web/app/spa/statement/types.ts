import type { SpaTipMethod } from '@lc/shared';

export type StatementLine = { id: string; date: string; start: string; end: string; service: string; couple: boolean; requested: boolean; price: string; commissionBp: number | null; commission: string | null; status: 'ACCRUED' | 'WAITING_PAYMENT'; tip: string; tipMethod: SpaTipMethod | null };
export type StatementTherapist = { therapistId: string; therapist: string; lines: StatementLine[]; count: number; base: string; commission: string; tips: string; tipsByMethod: Partial<Record<SpaTipMethod, string>>; requested: number; waiting: number };
export type Statement = { propertyId: string; from: string; to: string; therapists: StatementTherapist[]; totals: { count: number; base: string; commission: string; tips: string; payable: string } };

export const ISO = /^\d{4}-\d{2}-\d{2}$/;
const vnNow = () => new Date(Date.now() + 7 * 3600_000);
/** Mặc định: từ đầu tháng tới hôm nay (giờ Việt Nam) */
export function defaultRange(): { from: string; to: string } {
  const d = vnNow().toISOString().slice(0, 10);
  return { from: `${d.slice(0, 8)}01`, to: d };
}
export const payable = (t: { commission: string; tips: string }) => String(BigInt(t.commission) + BigInt(t.tips));
