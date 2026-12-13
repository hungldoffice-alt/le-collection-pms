/**
 * Phase 141: công nợ đối tác bằng ngoại tệ (đại lý, doanh nghiệp nước ngoài) và chênh lệch tỷ giá đã thực hiện.
 *
 * Theo Thông tư 99/2025/TT-BTC (thay Thông tư 200 từ 01/01/2026): khoản phải thu ngoại tệ ghi sổ theo tỷ giá giao dịch
 * thực tế lúc lập hoá đơn; khi thu tiền, bên Có 131 ghi theo tỷ giá ghi sổ thực tế đích danh của khoản phải thu, bên Nợ
 * tiền ghi theo tỷ giá lúc thu; phần chênh lệch là lãi (Có 515) hoặc lỗ (Nợ 635) tỷ giá đã thực hiện.
 * Cuối năm đánh giá lại số dư ngoại tệ theo tỷ giá cuối kỳ (chênh lệch chưa thực hiện, TK 413 rồi kết chuyển 515 / 635):
 * ở đây chỉ tính để kế toán xem (`unrealizedFx`), không tự ghi sổ.
 *
 * Mọi phép tính dùng số nguyên: số ngoại tệ lưu tối đa 2 chữ số thập phân (KRW, JPY: 0), tỷ giá tối đa 4 chữ số,
 * VND làm tròn nửa lên. Lần thu cuối khép hoá đơn lấy đúng số VND còn lại nên hoá đơn về 0 cả ngoại tệ lẫn VND.
 */
export const AR_FX_CURRENCIES = ['USD', 'EUR', 'KRW', 'CNY', 'JPY', 'AUD'] as const;
export type ArFxCurrency = (typeof AR_FX_CURRENCIES)[number];
export const isArFxCurrency = (c: string | null | undefined): c is ArFxCurrency => !!c && (AR_FX_CURRENCIES as readonly string[]).includes(c);

/** Số chữ số thập phân của số tiền ngoại tệ */
export const currencyDp = (c: string) => (c === 'KRW' || c === 'JPY' ? 0 : 2);

const DEC = /^\d{1,13}(\.\d{1,4})?$/;

/** "1234.5" với dp = 2 → 123450n. Sai định dạng hoặc thừa chữ số thập phân → null. */
export function toScaled(s: string, dp: number): bigint | null {
  const t = String(s).trim();
  if (!DEC.test(t)) return null;
  const [i, f = ''] = t.split('.');
  if (f.length > dp) return null;
  return BigInt(i) * 10n ** BigInt(dp) + BigInt((f + '0'.repeat(dp)).slice(0, dp) || '0');
}

export function fromScaled(v: bigint, dp: number): string {
  const neg = v < 0n;
  const a = neg ? -v : v;
  const p = 10n ** BigInt(dp);
  const i = a / p;
  const f = a % p;
  return `${neg ? '-' : ''}${i}${dp ? `.${f.toString().padStart(dp, '0')}` : ''}`;
}

/** chia làm tròn nửa lên (số dương) */
const divRound = (n: bigint, d: bigint) => (n >= 0n ? (2n * n + d) / (2n * d) : -((2n * -n + d) / (2n * d)));

/** Số VND của một số ngoại tệ theo tỷ giá (VND / 1 đơn vị ngoại tệ, tối đa 4 số lẻ) */
export function vndAt(foreign: string, rate: string, currency: string): bigint {
  const dp = currencyDp(currency);
  const f = toScaled(foreign, dp);
  const r = toScaled(rate, 4);
  if (f === null || r === null) throw new Error('FX_BAD_NUMBER');
  return divRound(f * r, 10n ** BigInt(dp + 4));
}

/** Số ngoại tệ tương ứng một số VND (làm tròn theo số lẻ của đồng tiền) */
export function foreignOf(vnd: bigint, rate: string, currency: string): string {
  const dp = currencyDp(currency);
  const r = toScaled(rate, 4);
  if (r === null || r === 0n) throw new Error('FX_BAD_NUMBER');
  return fromScaled(divRound(vnd * 10n ** BigInt(dp + 4), r), dp);
}

export interface FxApplyInput {
  currency: string;
  /** số ngoại tệ cấn trừ lần này */
  foreign: string;
  /** hoá đơn: số ngoại tệ còn phải thu, số VND còn lại theo sổ, tỷ giá ghi sổ (tỷ giá lập hoá đơn) */
  invoiceOpenForeign: string;
  invoiceOpenVnd: bigint;
  invoiceRate: string;
  /** phiếu thu: số ngoại tệ chưa cấn, số VND chưa cấn, tỷ giá lúc thu */
  receiptFreeForeign: string;
  receiptFreeVnd: bigint;
  settleRate: string;
}

export type FxApplyResult =
  | { error: 'BAD_AMOUNT' | 'OVER_INVOICE' | 'OVER_RECEIPT' }
  | { carryingVnd: bigint; settledVnd: bigint; diff: bigint; closesInvoice: boolean; closesReceipt: boolean };

/**
 * Một lần cấn trừ ngoại tệ: giảm hoá đơn theo tỷ giá ghi sổ (carryingVnd), dùng phiếu thu theo tỷ giá lúc thu (settledVnd).
 * diff = settledVnd − carryingVnd: dương là lãi tỷ giá (Nợ 131 / Có 515), âm là lỗ (Nợ 635 / Có 131).
 * Khép hoá đơn (hết ngoại tệ) thì lấy đúng số VND còn lại; dùng hết phiếu thu thì lấy đúng số VND còn lại của phiếu.
 */
export function applyFx(i: FxApplyInput): FxApplyResult {
  const dp = currencyDp(i.currency);
  const f = toScaled(i.foreign, dp);
  const inv = toScaled(i.invoiceOpenForeign, dp);
  const rec = toScaled(i.receiptFreeForeign, dp);
  if (f === null || inv === null || rec === null || f <= 0n) return { error: 'BAD_AMOUNT' };
  if (f > inv) return { error: 'OVER_INVOICE' };
  if (f > rec) return { error: 'OVER_RECEIPT' };
  const closesInvoice = f === inv;
  const closesReceipt = f === rec;
  const carryingVnd = closesInvoice ? i.invoiceOpenVnd : vndAt(i.foreign, i.invoiceRate, i.currency);
  const settledVnd = closesReceipt ? i.receiptFreeVnd : vndAt(i.foreign, i.settleRate, i.currency);
  return { carryingVnd, settledVnd, diff: settledVnd - carryingVnd, closesInvoice, closesReceipt };
}

/** Chênh lệch chưa thực hiện của số dư ngoại tệ khi đánh giá lại theo tỷ giá cuối kỳ (dương = lãi) */
export function unrealizedFx(openForeign: string, openVnd: bigint, closingRate: string, currency: string): bigint {
  return vndAt(openForeign, closingRate, currency) - openVnd;
}
