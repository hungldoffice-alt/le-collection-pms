import { addDays, type IsoDate } from './business-date';

/**
 * Phase 129: lịch nghĩa vụ định kỳ của pháp nhân (thuế, bảo hiểm, báo cáo tài chính) và giấy phép theo cơ sở.
 *
 * Hạn nộp mặc định (kế toán sửa được từng kỳ, có lý do, khi luật đổi):
 * - Thuế GTGT, TNCN khấu trừ, nhà thầu nước ngoài theo tháng: ngày 20 tháng sau.
 * - Thuế GTGT, TNCN theo quý: ngày cuối của tháng đầu quý sau.
 * - Tạm nộp thuế TNDN quý: ngày 30 tháng đầu quý sau.
 * - Quyết toán TNDN, quyết toán TNCN của tổ chức trả thu nhập: ngày cuối tháng thứ 3 sau khi kết thúc năm.
 * - Báo cáo tài chính năm: 90 ngày sau ngày kết thúc năm tài chính.
 * - BHXH, BHYT, BHTN: ngày cuối tháng sau (Luật BHXH 2024, điều 34).
 * Hạn rơi vào thứ Bảy, Chủ nhật hoặc ngày nghỉ lễ thì lùi sang ngày làm việc kế tiếp.
 * Lệ phí môn bài đã bỏ từ năm 2026 nên không có trong lịch.
 */
export const STATUTORY_KINDS = ['VAT', 'PIT', 'CIT_PROVISIONAL', 'CIT_ANNUAL', 'PIT_ANNUAL', 'FCT', 'SOCIAL_INSURANCE', 'FINANCIAL_STATEMENTS'] as const;
export type StatutoryKindCode = (typeof STATUTORY_KINDS)[number];

export const STATUTORY_LABEL: Record<StatutoryKindCode, string> = {
  VAT: 'Tờ khai thuế GTGT',
  PIT: 'Tờ khai thuế TNCN khấu trừ',
  CIT_PROVISIONAL: 'Tạm nộp thuế TNDN quý',
  CIT_ANNUAL: 'Quyết toán thuế TNDN năm',
  PIT_ANNUAL: 'Quyết toán thuế TNCN của tổ chức trả thu nhập',
  FCT: 'Tờ khai thuế nhà thầu nước ngoài',
  SOCIAL_INSURANCE: 'Đóng BHXH, BHYT, BHTN',
  FINANCIAL_STATEMENTS: 'Nộp báo cáo tài chính năm',
};

/** Giấy phép hoạt động bắt buộc theo cơ sở, theo dõi chung trên lịch: gia hạn phải ghi số giấy phép mới */
export const STATUTORY_PERMIT_KINDS = ['SECURITY_ORDER', 'FIRE_SAFETY', 'FOOD_HYGIENE', 'BOTTLED_WATER_CONFORMITY'] as const;
export const isStatutoryPermit = (kind: string) => (STATUTORY_PERMIT_KINDS as readonly string[]).includes(kind);
/** Giấy phép bắt buộc: thêm mốc 15 và 3 ngày vào các mốc sẵn có 60 / 30 / 7 / hết hạn */
export const STATUTORY_PERMIT_STAGES = [60, 30, 15, 7, 3, 0];
/** Nghĩa vụ định kỳ: nhắc trước 30, 15, 3 ngày và khi đến hạn */
export const STATUTORY_STAGES = [30, 15, 3, 0];

export type FilingPeriod = 'MONTHLY' | 'QUARTERLY';
export interface StatutoryProfileLike {
  vatPeriod: FilingPeriod;
  pitPeriod: FilingPeriod;
  /** có hợp đồng với nhà thầu nước ngoài (OTA nước ngoài): khai thuế nhà thầu hằng tháng */
  fctEnabled: boolean;
  /** có lao động tham gia BHXH */
  siEnabled: boolean;
  /** tháng kết thúc năm tài chính: 3, 6, 9 hoặc 12 */
  fiscalYearEndMonth: number;
}

const pad = (n: number) => String(n).padStart(2, '0');
const iso = (y: number, m: number, d: number) => `${y}-${pad(m)}-${pad(d)}` as IsoDate;
/** Ngày cuối tháng m (1..12) của năm y */
export const lastDayOfMonth = (y: number, m: number) => iso(y, m, new Date(Date.UTC(y, m, 0)).getUTCDate());
const nextMonth = (y: number, m: number) => (m === 12 ? [y + 1, 1] : [y, m + 1]);

/** Ngày nghỉ lễ dương lịch cố định; Tết âm lịch, Giỗ Tổ, ngày nghỉ bù khai ở STATUTORY_HOLIDAYS (yyyy-mm-dd, cách nhau dấu phẩy) */
export const FIXED_HOLIDAYS_MD = ['01-01', '04-30', '05-01', '09-02'];

export function parseHolidays(raw: string | undefined): Set<string> {
  return new Set((raw ?? '').split(/[,\s]+/).map((s) => s.trim()).filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s)));
}

/** Lùi sang ngày làm việc kế tiếp nếu là thứ Bảy, Chủ nhật hoặc ngày nghỉ lễ */
export function nextWorkday(d: IsoDate, holidays: ReadonlySet<string> = new Set()): IsoDate {
  let x = d;
  for (let i = 0; i < 15; i++) {
    const dow = new Date(x + 'T00:00:00Z').getUTCDay();
    if (dow !== 0 && dow !== 6 && !holidays.has(x) && !FIXED_HOLIDAYS_MD.includes(x.slice(5))) return x;
    x = addDays(x, 1);
  }
  return x;
}

/** Kỳ: tháng "2026-11", quý "2026-Q4", năm "2026" (năm tài chính kết thúc trong năm đó) */
export function parsePeriod(period: string): { y: number; m?: number; q?: number } {
  let r = /^(\d{4})-(\d{2})$/.exec(period);
  if (r) return { y: +r[1], m: +r[2] };
  r = /^(\d{4})-Q([1-4])$/.exec(period);
  if (r) return { y: +r[1], q: +r[2] };
  r = /^(\d{4})$/.exec(period);
  if (r) return { y: +r[1] };
  throw new RangeError(`Kỳ không hợp lệ: ${period}`);
}

/** Hạn theo luật trước khi lùi ngày nghỉ */
export function statutoryRawDue(kind: StatutoryKindCode, period: string, fiscalYearEndMonth = 12): IsoDate {
  const p = parsePeriod(period);
  if (p.m) {
    const [y, m] = nextMonth(p.y, p.m);
    if (kind === 'SOCIAL_INSURANCE') return lastDayOfMonth(y, m);
    return iso(y, m, 20); // GTGT, TNCN, nhà thầu theo tháng
  }
  if (p.q) {
    const firstOfNext = p.q === 4 ? [p.y + 1, 1] : [p.y, p.q * 3 + 1];
    if (kind === 'CIT_PROVISIONAL') return iso(firstOfNext[0], firstOfNext[1], 30);
    return lastDayOfMonth(firstOfNext[0], firstOfNext[1]); // GTGT, TNCN theo quý
  }
  // năm: TNCN luôn theo năm dương lịch; TNDN, báo cáo tài chính theo năm tài chính
  const endMonth = kind === 'PIT_ANNUAL' ? 12 : fiscalYearEndMonth;
  const fyEnd = lastDayOfMonth(p.y, endMonth);
  if (kind === 'FINANCIAL_STATEMENTS') return addDays(fyEnd, 90);
  const m3 = endMonth + 3;
  return m3 > 12 ? lastDayOfMonth(p.y + 1, m3 - 12) : lastDayOfMonth(p.y, m3);
}

export const statutoryDue = (kind: StatutoryKindCode, period: string, fiscalYearEndMonth = 12, holidays?: ReadonlySet<string>) => nextWorkday(statutoryRawDue(kind, period, fiscalYearEndMonth), holidays);

/** Nhãn kỳ dễ đọc: 11/2026, Quý 4/2026, Năm 2026 */
export function periodLabel(period: string): string {
  const p = parsePeriod(period);
  if (p.m) return `${pad(p.m)}/${p.y}`;
  if (p.q) return `Quý ${p.q}/${p.y}`;
  return `Năm ${p.y}`;
}

export interface DueObligation {
  kind: StatutoryKindCode;
  period: string;
  dueDate: IsoDate;
}

/**
 * Các nghĩa vụ có hạn trong khoảng [from, from + horizonDays] theo hồ sơ thuế của pháp nhân.
 * Chỉ sinh kỳ có hạn từ "from" trở đi: không tự tạo các kỳ đã qua trước khi bật lịch.
 */
export function obligationsDue(p: StatutoryProfileLike, from: IsoDate, horizonDays = 100, holidays?: ReadonlySet<string>): DueObligation[] {
  const to = addDays(from, horizonDays);
  const out: DueObligation[] = [];
  const add = (kind: StatutoryKindCode, period: string) => {
    const dueDate = statutoryDue(kind, period, p.fiscalYearEndMonth, holidays);
    if (dueDate >= from && dueDate <= to) out.push({ kind, period, dueDate });
  };
  const y0 = +from.slice(0, 4);
  const m0 = +from.slice(5, 7);
  // tháng: từ 2 tháng trước tới các tháng có hạn trong khoảng
  for (let i = -2; i <= Math.ceil(horizonDays / 28) + 1; i++) {
    const t = y0 * 12 + (m0 - 1) + i;
    const period = `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`;
    if (p.vatPeriod === 'MONTHLY') add('VAT', period);
    if (p.pitPeriod === 'MONTHLY') add('PIT', period);
    if (p.fctEnabled) add('FCT', period);
    if (p.siEnabled) add('SOCIAL_INSURANCE', period);
  }
  const q0 = Math.floor((m0 - 1) / 3);
  for (let i = -2; i <= Math.ceil(horizonDays / 90) + 1; i++) {
    const t = y0 * 4 + q0 + i;
    const period = `${Math.floor(t / 4)}-Q${(t % 4) + 1}`;
    if (p.vatPeriod === 'QUARTERLY') add('VAT', period);
    if (p.pitPeriod === 'QUARTERLY') add('PIT', period);
    add('CIT_PROVISIONAL', period);
  }
  for (const y of [y0 - 2, y0 - 1, y0, y0 + 1]) {
    add('CIT_ANNUAL', String(y));
    add('PIT_ANNUAL', String(y));
    add('FINANCIAL_STATEMENTS', String(y));
  }
  return out.sort((a, b) => a.dueDate.localeCompare(b.dueDate) || a.kind.localeCompare(b.kind));
}

/** Mốc nhắc: ≤ 0 ngày = đến hạn hoặc quá hạn; ngoài 30 ngày = chưa nhắc */
export function statutoryStage(daysLeft: number, stages: readonly number[] = STATUTORY_STAGES): number | null {
  if (daysLeft <= 0) return 0;
  return [...stages].filter((s) => s > 0).sort((a, b) => a - b).find((s) => daysLeft <= s) ?? null;
}

/** Số biên nhận / mã giao dịch nộp hồ sơ: bắt buộc để hoàn tất, tối thiểu 4 ký tự có chữ hoặc số */
export function receiptRefError(ref: string | null | undefined): string | null {
  const r = (ref ?? '').trim();
  if (r.length < 4 || !/[0-9A-Za-z]/.test(r)) return 'Ghi số biên nhận hoặc mã giao dịch nộp hồ sơ (mã thông báo tiếp nhận của cơ quan thuế, BHXH) để hoàn tất';
  return null;
}
