import { addDays, type IsoDate } from '@lc/shared';

/**
 * Phase 63: dự báo dòng tiền 13 tuần. Mỗi khoản dự kiến có ngày và cơ sở; khoản quá hạn dồn vào tuần đầu.
 * Tiền đầu kỳ = số dư 111x + 112x trên sổ cái. Tuần nào số cuối tuần dưới mức tối thiểu thì cảnh báo.
 */
export type FlowKind = 'AR' | 'CLEARING' | 'STAY' | 'EVENT_DEPOSIT' | 'AP' | 'LEASE' | 'PAYROLL' | 'TAX';
export interface FlowItem { propertyId: string; date: IsoDate; amount: bigint; kind: FlowKind; label: string; overdue?: boolean }
export interface WeekRow { week: number; from: IsoDate; to: IsoDate; opening: bigint; inflow: bigint; outflow: bigint; closing: bigint; byKind: Partial<Record<FlowKind, bigint>> }

export const WEEKS = 13;

/** Thứ Hai của tuần chứa ngày */
export function weekStart(d: IsoDate): IsoDate {
  const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
  return addDays(d, -((dow + 6) % 7));
}

export function project(start: IsoDate, opening: bigint, items: FlowItem[], weeks = WEEKS): WeekRow[] {
  const rows: WeekRow[] = [];
  let bal = opening;
  for (let w = 0; w < weeks; w++) {
    const from = addDays(start, w * 7);
    const to = addDays(from, 6);
    const inWeek = items.filter((i) => (w === 0 ? i.date <= to : i.date >= from && i.date <= to));
    const byKind: Partial<Record<FlowKind, bigint>> = {};
    let inflow = 0n;
    let outflow = 0n;
    for (const i of inWeek) {
      byKind[i.kind] = (byKind[i.kind] ?? 0n) + i.amount;
      if (i.amount >= 0n) inflow += i.amount;
      else outflow -= i.amount;
    }
    const row = { week: w + 1, from, to, opening: bal, inflow, outflow, closing: bal + inflow - outflow, byKind };
    bal = row.closing;
    rows.push(row);
  }
  return rows;
}

/** Tuần đầu tiên số cuối tuần dưới mức tối thiểu (null = không có) */
export function firstBreach(rows: WeekRow[], reserve: bigint | null) {
  if (reserve === null) return null;
  const r = rows.find((x) => x.closing < reserve);
  return r ? { week: r.week, from: r.from, closing: r.closing, reserve, shortfall: reserve - r.closing } : null;
}

/** Tiền thuê tháng có tính tăng giá theo kỳ (bậc thang, từ ngày bắt đầu) */
export function rentAt(monthlyRent: bigint, escalationBp: number, everyMonths: number, start: IsoDate, on: IsoDate): bigint {
  const months = (+on.slice(0, 4) - +start.slice(0, 4)) * 12 + (+on.slice(5, 7) - +start.slice(5, 7)) - (on.slice(8) < start.slice(8) ? 1 : 0);
  const steps = escalationBp > 0 && everyMonths > 0 ? Math.max(0, Math.floor(months / everyMonths)) : 0;
  let r = monthlyRent;
  for (let i = 0; i < steps; i++) r = (r * BigInt(10000 + escalationBp)) / 10000n;
  return r;
}

/** Các ngày trong [from, to] có ngày-trong-tháng = day (tháng ngắn thì lấy ngày cuối tháng) */
export function monthlyDates(day: number, from: IsoDate, to: IsoDate): IsoDate[] {
  const out: IsoDate[] = [];
  let y = +from.slice(0, 4);
  let m = +from.slice(5, 7);
  for (;;) {
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const d = `${y}-${String(m).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}` as IsoDate;
    if (d > to) break;
    if (d >= from) out.push(d);
    m++;
    if (m > 12) { m = 1; y++; }
  }
  return out;
}
