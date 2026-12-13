import { addDays, type IsoDate } from './business-date';

/**
 * Phase 136: khoá sổ cuối năm tài chính và chuyển số dư đầu năm.
 * Năm tài chính đặt tên theo năm của tháng cuối (tháng kết thúc lấy từ hồ sơ nghĩa vụ của công ty, mặc định 12):
 * kết thúc tháng 12 → năm 2026 = 01/2026–12/2026; kết thúc tháng 3 → năm 2027 = 04/2026–03/2027.
 */
const pad = (n: number) => String(n).padStart(2, '0');

export interface FiscalYearRange {
  year: number;
  endMonth: number;
  from: IsoDate;
  to: IsoDate;
  months: string[];
  /** ngày đầu năm sau: ngày của số dư đầu năm */
  openingDate: IsoDate;
}

export function fiscalYearRange(year: number, endMonth = 12): FiscalYearRange {
  const em = Number.isInteger(endMonth) && endMonth >= 1 && endMonth <= 12 ? endMonth : 12;
  const months: string[] = [];
  for (let i = 11; i >= 0; i--) {
    let m = em - i;
    let y = year;
    while (m < 1) {
      m += 12;
      y -= 1;
    }
    months.push(`${y}-${pad(m)}`);
  }
  const from = `${months[0]}-01`;
  const [ly, lm] = months[11].split('-').map(Number);
  const nextFirst = lm === 12 ? `${ly + 1}-01-01` : `${ly}-${pad(lm + 1)}-01`;
  return { year, endMonth: em, from, to: addDays(nextFirst, -1), months, openingDate: nextFirst };
}

/** Năm tài chính chứa một ngày */
export function fiscalYearOf(date: IsoDate, endMonth = 12): number {
  const y = Number(date.slice(0, 4));
  const m = Number(date.slice(5, 7));
  return m > endMonth ? y + 1 : y;
}

export const CARRY_FORWARD_CATEGORIES = ['AR', 'AP', 'DEPOSIT', 'LOYALTY', 'INVENTORY'] as const;
export type CarryForwardCategory = (typeof CARRY_FORWARD_CATEGORIES)[number];
export const CARRY_FORWARD_LABEL: Record<CarryForwardCategory, string> = {
  AR: 'Phải thu khách hàng (131, dư Nợ)', AP: 'Phải trả người bán (331)', DEPOSIT: 'Tiền cọc khách cho kỳ ở năm sau', LOYALTY: 'Nợ phải trả điểm thưởng', INVENTORY: 'Giá trị tồn kho (15x)',
};

/** Nhóm của một tài khoản trên bảng số dư đầu năm */
export function openingCategory(account: string): 'AR' | 'AP' | 'UNEARNED' | 'INVENTORY' | 'OTHER' {
  if (account.startsWith('131')) return 'AR';
  if (account.startsWith('331')) return 'AP';
  if (account.startsWith('3387')) return 'UNEARNED';
  if (/^15[1-8]/.test(account)) return 'INVENTORY';
  return 'OTHER';
}

export type YearCloseBlocker = { code: 'MONTH_OPEN' | 'TB_UNBALANCED' | 'RESULT_NOT_ZERO' | 'ALREADY_CLOSED' | 'PREVIOUS_YEAR_OPEN'; message: string };

/** Điều kiện bắt buộc trước khi khoá năm */
export function yearCloseBlockers(p: { months: { month: string; status: string }[]; debit: bigint; credit: bigint; resultBalance: bigint; alreadyClosed?: boolean; previousYearOpen?: number | null }): YearCloseBlocker[] {
  const out: YearCloseBlocker[] = [];
  if (p.alreadyClosed) out.push({ code: 'ALREADY_CLOSED', message: 'Năm này đã khoá sổ' });
  const open = p.months.filter((m) => m.status !== 'CLOSED').map((m) => m.month);
  if (open.length) out.push({ code: 'MONTH_OPEN', message: `Còn ${open.length} tháng chưa khoá sổ: ${open.map((m) => `${m.slice(5)}/${m.slice(0, 4)}`).join(', ')}` });
  if (p.debit !== p.credit) out.push({ code: 'TB_UNBALANCED', message: `Bảng cân đối số phát sinh lệch: Nợ ${p.debit} ≠ Có ${p.credit}` });
  if (p.resultBalance !== 0n) out.push({ code: 'RESULT_NOT_ZERO', message: `TK 911 còn số dư ${p.resultBalance} (chưa kết chuyển hết)` });
  if (p.previousYearOpen) out.push({ code: 'PREVIOUS_YEAR_OPEN', message: `Năm ${p.previousYearOpen} có số liệu nhưng chưa khoá sổ năm` });
  return out;
}

/** Số dư ròng (Nợ − Có) → hai cột */
export function splitBalance(net: bigint): { debit: bigint; credit: bigint } {
  return net >= 0n ? { debit: net, credit: 0n } : { debit: 0n, credit: -net };
}
