/**
 * Bút toán tổng hợp cuối ngày cho MISA (sổ pháp lý). PMS ghi kép song song: tài khoản theo
 * Thông tư 99/2025/TT-BTC và mã bộ phận USALI 12 làm mã thống kê.
 *
 * Quy ước mặc định (kế toán có thể đổi trong LEDGER_ACCOUNTS):
 * - Doanh thu net:   Nợ 131 / Có 511x (hoặc 711) theo bộ phận
 * - Phí phục vụ 5%:  Nợ 131 / Có 3388 (quỹ phí phục vụ, chia cho nhân viên)
 * - VAT đầu ra:      Nợ 131 / Có 33311
 * - Phase 111: TTĐB  Nợ 131 / Có 3332; phí, lệ phí thu hộ Nợ 131 / Có 3339; chi hộ Nợ 131 / Có 1388 (theo quy tắc thuế của dòng)
 * - Thu tiền:        Nợ 1111 (tiền mặt) / 1121 (chuyển khoản, VietQR) / 13881 (thẻ) / 13882 (ví điện tử) / Có 131
 * Số âm (giảm trừ, hoàn tiền) được đảo chiều Nợ/Có để mọi dòng xuất ra đều dương.
 */
export const LEDGER_ACCOUNTS = {
  RECEIVABLE: '131',
  SERVICE_CHARGE: '3388',
  VAT_OUTPUT: '33311',
  PAYMENT: {
    CASH: '1111',
    BANK_TRANSFER: '1121',
    CARD: '13881', // tiền quẹt thẻ chờ ngân hàng thanh toán, về tài khoản thì đối soát sang 1121
    EWALLET: '13882', // tiền ví điện tử chờ đơn vị ví thanh toán
    VIETQR: '1121',
    GIFT_VOUCHER: '3387', // khách dùng phiếu quà tặng: giảm doanh thu chưa thực hiện
    LOYALTY: '3387', // Phase 131: khách dùng điểm thưởng: giảm doanh thu chưa thực hiện (nợ phải trả điểm)
  } as Record<string, string>,
};

/** Chuyển công nợ sang City Ledger chỉ đổi đối tượng công nợ trong cùng TK 131, không sinh bút toán. */
export const NON_POSTING_METHODS = new Set(['CITY_LEDGER']);

/** Phương thức có tiền về sau: treo ở 13881 / 13882 đến khi đối soát với ngân hàng, đơn vị ví */
export const CLEARING_ACCOUNTS: Record<string, string> = { CARD: LEDGER_ACCOUNTS.PAYMENT.CARD, EWALLET: LEDGER_ACCOUNTS.PAYMENT.EWALLET };

export interface JournalChargeInput {
  usaliDept: string;
  revenueAccount: string;
  net: bigint;
  serviceCharge: bigint;
  vat: bigint;
  /** Phase 111: thuế TTĐB, phí thu hộ và tài khoản riêng theo quy tắc thuế của dòng (trống = tài khoản mặc định) */
  excise?: bigint;
  levy?: bigint;
  accounts?: { serviceCharge?: string; vat?: string; excise?: string; levy?: string } | null;
}
export const EXCISE_ACCOUNT = '3332';
export const LEVY_ACCOUNT = '3339';
export interface JournalPaymentInput {
  method: string;
  amount: bigint;
}
export interface JournalPair {
  description: string;
  debitAccount: string;
  creditAccount: string;
  amount: bigint;
  usaliDept: string | null;
}

const USALI_VI: Record<string, string> = {
  ROOMS: 'Phòng', FB: 'Ẩm thực', SPA: 'Spa', MINIBAR: 'Minibar', OOD: 'Dịch vụ khác', MISC: 'Thu nhập khác',
};
const METHOD_VI: Record<string, string> = {
  CASH: 'tiền mặt', BANK_TRANSFER: 'chuyển khoản', CARD: 'thẻ', EWALLET: 'ví điện tử', VIETQR: 'VietQR', GIFT_VOUCHER: 'phiếu quà tặng', LOYALTY: 'điểm thưởng',
};

function pair(description: string, debit: string, credit: string, amount: bigint, usaliDept: string | null): JournalPair | null {
  if (amount === 0n) return null;
  return amount > 0n
    ? { description, debitAccount: debit, creditAccount: credit, amount, usaliDept }
    : { description: description + ' (giảm trừ)', debitAccount: credit, creditAccount: debit, amount: -amount, usaliDept };
}

export function buildJournal(charges: JournalChargeInput[], payments: JournalPaymentInput[], accounts = LEDGER_ACCOUNTS): JournalPair[] {
  const rev = new Map<string, { dept: string; acct: string; amt: bigint }>();
  type Acc = { dept: string; acct: string; amt: bigint };
  const sc = new Map<string, Acc>();
  const vat = new Map<string, Acc>();
  const excise = new Map<string, Acc>();
  const levy = new Map<string, Acc>();
  const add = (m: Map<string, Acc>, dept: string, acct: string, amt: bigint) => {
    if (!amt) return;
    const k = `${dept}|${acct}`;
    const a = m.get(k) ?? { dept, acct, amt: 0n };
    a.amt += amt;
    m.set(k, a);
  };
  for (const c of charges) {
    const k = `${c.usaliDept}|${c.revenueAccount}`;
    const r = rev.get(k) ?? { dept: c.usaliDept, acct: c.revenueAccount, amt: 0n };
    r.amt += c.net;
    rev.set(k, r);
    add(sc, c.usaliDept, c.accounts?.serviceCharge ?? accounts.SERVICE_CHARGE, c.serviceCharge);
    add(vat, c.usaliDept, c.accounts?.vat ?? accounts.VAT_OUTPUT, c.vat);
    add(excise, c.usaliDept, c.accounts?.excise ?? EXCISE_ACCOUNT, c.excise ?? 0n);
    add(levy, c.usaliDept, c.accounts?.levy ?? LEVY_ACCOUNT, c.levy ?? 0n);
  }
  const pay = new Map<string, bigint>();
  for (const p of payments) {
    if (NON_POSTING_METHODS.has(p.method)) continue;
    const acct = accounts.PAYMENT[p.method];
    if (!acct) throw new RangeError(`Chưa khai báo tài khoản cho phương thức ${p.method}`);
    pay.set(p.method, (pay.get(p.method) ?? 0n) + p.amount);
  }
  const byKey = <T>(m: Map<string, T>) => [...m.entries()].sort(([a], [b]) => a.localeCompare(b));
  const out: (JournalPair | null)[] = [];
  const revLabel = (r: { dept: string; acct: string }) =>
    r.acct === '3387' ? 'Bán phiếu quà tặng (doanh thu chưa thực hiện)' : /^(5|7)/.test(r.acct) ? `Doanh thu ${USALI_VI[r.dept] ?? r.dept}` : `Chi hộ, thu hộ ${USALI_VI[r.dept] ?? r.dept}`;
  for (const [, r] of byKey(rev)) out.push(pair(revLabel(r), accounts.RECEIVABLE, r.acct, r.amt, r.dept));
  for (const [, a] of byKey(sc)) out.push(pair(`Phí phục vụ ${USALI_VI[a.dept] ?? a.dept}`, accounts.RECEIVABLE, a.acct, a.amt, a.dept));
  for (const [, a] of byKey(excise)) out.push(pair(`Thuế TTĐB ${USALI_VI[a.dept] ?? a.dept}`, accounts.RECEIVABLE, a.acct, a.amt, a.dept));
  for (const [, a] of byKey(vat)) out.push(pair(`VAT đầu ra ${USALI_VI[a.dept] ?? a.dept}`, accounts.RECEIVABLE, a.acct, a.amt, a.dept));
  for (const [, a] of byKey(levy)) out.push(pair(`Phí, lệ phí thu hộ ${USALI_VI[a.dept] ?? a.dept}`, accounts.RECEIVABLE, a.acct, a.amt, a.dept));
  for (const [m, a] of byKey(pay)) out.push(pair(`Thu tiền khách bằng ${METHOD_VI[m] ?? m}`, accounts.PAYMENT[m], accounts.RECEIVABLE, a, null));
  return out.filter((x): x is JournalPair => x !== null);
}

/** Xuất CSV theo cột của mẫu nhập "Chứng từ nghiệp vụ khác" trên MISA. UTF-8 có BOM để Excel đọc đúng tiếng Việt. */
export function journalToMisaCsv(rows: { businessDate: string; voucherNo: string; description: string; debitAccount: string; creditAccount: string; amount: bigint; usaliDept: string | null; propertyId: string }[]): string {
  const vnDate = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
  const esc = (v: string) => (/[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const head = ['Ngày hạch toán', 'Ngày chứng từ', 'Số chứng từ', 'Diễn giải', 'TK Nợ', 'TK Có', 'Số tiền', 'Mã thống kê', 'Đơn vị'];
  const lines = rows.map((r) => [vnDate(r.businessDate), vnDate(r.businessDate), r.voucherNo, r.description, r.debitAccount, r.creditAccount, r.amount.toString(), r.usaliDept ?? '', r.propertyId].map(esc).join(','));
  return '﻿' + [head.join(','), ...lines].join('\r\n') + '\r\n';
}
