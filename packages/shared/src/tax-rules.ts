import { allocate, BP, divRound, splitInclusive, type BasisPoints, type Vnd } from './money';

/**
 * Phase 111: quy tắc thuế nhiều tầng theo bộ phận (mã phát sinh), tính hoàn toàn bằng số nguyên VND.
 *
 * Giá folio là giá khách trả (đã gồm mọi khoản). Tách ngược ra:
 *   phí phục vụ  SC  = giá × sc
 *   TTĐB         TTĐB = (giá [+ SC]) × ttđb          (Luật 66/2025/QH15: giá tính thuế chưa VAT, chưa TTĐB, gồm khoản thu thêm DN được hưởng)
 *   VAT          VAT = (giá [+ SC] + TTĐB) × vat     (giá tính VAT gồm TTĐB)
 *   phí thu hộ   L   = giá × lv + số cố định × số lượng (phí, lệ phí nộp nhà nước: không chịu VAT)
 *   khách trả    = giá + SC + TTĐB + VAT + L
 * "[+ SC]" theo cơ sở tính: TAX_ON_SERVICE_CHARGE (có SC, mặc định Việt Nam) hoặc BASE_AMOUNT (chỉ giá).
 * Phần lệch do làm tròn dồn vào doanh thu thuần (giống splitInclusive) để các phần cộng lại đúng bằng số khách trả.
 * Chi hộ / thu hộ (EXEMPT_PASS_THROUGH): toàn bộ là khoản chi hộ, không SC, không thuế, không doanh thu, ghi Có tài khoản chi hộ.
 */
export type TaxBase = 'TAX_ON_SERVICE_CHARGE' | 'BASE_AMOUNT';
export const TAX_BASES: readonly TaxBase[] = ['TAX_ON_SERVICE_CHARGE', 'BASE_AMOUNT'];
export const TAX_BASE_LABEL: Record<TaxBase, string> = {
  TAX_ON_SERVICE_CHARGE: 'Tính trên giá và phí phục vụ',
  BASE_AMOUNT: 'Chỉ tính trên giá',
};
export type ScMode = 'PROPERTY' | 'NONE' | 'CUSTOM';
export const SC_MODE_LABEL: Record<ScMode, string> = { PROPERTY: 'Theo cơ sở', NONE: 'Không thu', CUSTOM: 'Tỷ lệ riêng' };

export interface TaxRuleLike {
  scMode: ScMode | string;
  scBp: number | null;
  vatBp: number | null;
  vatBase: TaxBase | string;
  exciseBp: number;
  exciseBase: TaxBase | string;
  levyBp: number;
  levyPerUnit: bigint;
  passThrough: boolean;
  revenueAccount: string | null;
  passThroughAccount: string;
}

/** Bộ phận + cơ sở: cách tính mặc định khi không có quy tắc */
export interface TaxContext {
  propertyScBp: BasisPoints;
  defaultVatBp: BasisPoints;
  department: { vatBp?: number; serviceCharge?: boolean; revenueAccount: string };
}

export interface TaxSplit {
  net: Vnd;
  serviceCharge: Vnd;
  excise: Vnd;
  levy: Vnd;
  vat: Vnd;
  gross: Vnd;
  serviceChargeBp: number;
  vatBp: number;
  exciseBp: number;
  vatOnServiceCharge: boolean;
  revenueAccount: string;
  passThrough: boolean;
}

/** Quy tắc chỉ đổi tỷ lệ phí phục vụ / VAT, không có TTĐB, phí thu hộ, chi hộ: tính đúng như cách cũ (splitInclusive) */
export const isPlainRule = (r: TaxRuleLike) => !r.passThrough && r.exciseBp === 0 && r.levyBp === 0 && r.levyPerUnit === 0n && r.vatBase === 'TAX_ON_SERVICE_CHARGE';

export function ruleScBp(r: TaxRuleLike | null, ctx: TaxContext): number {
  if (r?.passThrough) return 0;
  if (!r || r.scMode === 'PROPERTY') return ctx.department.serviceCharge === false ? 0 : ctx.propertyScBp;
  if (r.scMode === 'NONE') return 0;
  return r.scBp ?? 0;
}
export const ruleVatBp = (r: TaxRuleLike | null, ctx: TaxContext) => (r?.passThrough ? 0 : r?.vatBp ?? ctx.department.vatBp ?? ctx.defaultVatBp);

/**
 * Tách số khách trả của một dòng phát sinh theo quy tắc (null = cách tính mặc định).
 * quantity dùng cho phí thu hộ cố định theo đơn vị (vd 20.000 đ mỗi khách mỗi đêm).
 */
export function splitByRule(gross: Vnd, quantity: number, rule: TaxRuleLike | null, ctx: TaxContext): TaxSplit {
  const sc = ruleScBp(rule, ctx);
  const vat = ruleVatBp(rule, ctx);
  const revenueAccount = rule?.passThrough ? rule.passThroughAccount : rule?.revenueAccount ?? ctx.department.revenueAccount;
  const base = { serviceChargeBp: sc, vatBp: vat, revenueAccount, passThrough: !!rule?.passThrough };
  if (rule?.passThrough) return { ...base, net: gross, serviceCharge: 0n, excise: 0n, levy: 0n, vat: 0n, gross, exciseBp: 0, vatOnServiceCharge: true };
  if (!rule || isPlainRule(rule)) {
    const s = splitInclusive(gross, { serviceChargeBp: sc, vatBp: vat });
    return { ...base, ...s, excise: 0n, levy: 0n, exciseBp: 0, vatOnServiceCharge: true };
  }
  for (const v of [rule.exciseBp, rule.levyBp]) if (!Number.isInteger(v) || v < 0 || v > 10_000) throw new RangeError('Tỷ lệ phải là số nguyên basis point trong [0, 10000]');
  const neg = gross < 0n;
  const g = neg ? -gross : gross;
  const fixed = rule.levyPerUnit * BigInt(Math.max(1, Math.abs(quantity)));
  if (fixed > g) throw new RangeError('Phí thu hộ cố định lớn hơn số tiền của dòng');
  const S = BP;
  const s = BigInt(sc), e = BigInt(rule.exciseBp), v = BigInt(vat), l = BigInt(rule.levyBp);
  const exOnSc = rule.exciseBase === 'TAX_ON_SERVICE_CHARGE';
  const vatOnSc = rule.vatBase === 'TAX_ON_SERVICE_CHARGE';
  // Hệ số nhân của giá (thang S³ để không mất phần lẻ)
  const e2 = e * (exOnSc ? S + s : S); // S²
  const bv2 = (vatOnSc ? (S + s) * S : S * S) + e2; // S²
  const k3 = S * S * S + s * S * S + e2 * S + v * bv2 + l * S * S;
  const n0 = divRound((g - fixed) * S * S * S, k3);
  const scAmt = divRound(n0 * s, S);
  const exAmt = divRound((exOnSc ? n0 + scAmt : n0) * e, S);
  const vatAmt = divRound((vatOnSc ? n0 + scAmt + exAmt : n0 + exAmt) * v, S);
  const levy = divRound(n0 * l, S) + fixed;
  const net = g - scAmt - exAmt - vatAmt - levy;
  const sign = (x: bigint) => (neg ? -x : x);
  return { ...base, net: sign(net), serviceCharge: sign(scAmt), excise: sign(exAmt), levy: sign(levy), vat: sign(vatAmt), gross, exciseBp: rule.exciseBp, vatOnServiceCharge: vatOnSc };
}

export interface Components {
  net: Vnd;
  serviceCharge: Vnd;
  excise: Vnd;
  levy: Vnd;
  vat: Vnd;
}

/**
 * Giảm trừ / chuyển một phần của dòng có quy tắc thuế: chia số tiền theo đúng tỷ lệ các phần còn lại của dòng gốc
 * (phương pháp số dư lớn nhất), nên giảm hết phần còn lại thì ra đúng số âm của phần còn lại, không lệch đồng nào.
 */
export function splitLike(amount: Vnd, remaining: Components): Components & { gross: Vnd } {
  const parts = [remaining.net, remaining.serviceCharge, remaining.excise, remaining.levy, remaining.vat];
  if (parts.some((p) => p < 0n)) throw new RangeError('Phần còn lại của dòng gốc không hợp lệ');
  const total = parts.reduce((a, b) => a + b, 0n);
  const abs = amount < 0n ? -amount : amount;
  if (abs > total) throw new RangeError('Số tiền vượt phần còn lại của dòng');
  const [net, serviceCharge, excise, levy, vat] = allocate(abs, parts).map((x) => (amount < 0n ? -x : x));
  return { net, serviceCharge, excise, levy, vat, gross: amount };
}

/**
 * Mẫu điền nhanh (chỉ điền ô, người dùng vẫn chọn bộ phận và bấm lưu; kế toán xác nhận trước khi bật).
 * Rà UX 21/12: chỉ giữ mẫu sát mô hình Le Collection (spa có mát-xa, chi hộ vé/dịch vụ cho khách); bỏ vũ trường, golf.
 */
export const TAX_RULE_PRESETS = [
  { key: 'MASSAGE_KARAOKE', label: 'Ví dụ: mát-xa thuộc diện TTĐB 30%', exciseBp: 3000 },
  { key: 'PASS_THROUGH', label: 'Ví dụ: chi hộ, thu hộ (vé, dịch vụ mua hộ khách)', passThrough: true },
] as const;

/** Mô tả ngắn một quy tắc để hiện trên màn hình và nhật ký */
export function describeTaxRule(r: TaxRuleLike & { department?: string }): string {
  if (r.passThrough) return `Chi hộ / thu hộ: không phí phục vụ, không thuế, ghi Có TK ${r.passThroughAccount}`;
  const parts: string[] = [];
  parts.push(r.scMode === 'NONE' ? 'không phí phục vụ' : r.scMode === 'CUSTOM' ? `phí phục vụ ${(r.scBp ?? 0) / 100}%` : 'phí phục vụ theo cơ sở');
  if (r.exciseBp) parts.push(`TTĐB ${r.exciseBp / 100}% ${r.exciseBase === 'BASE_AMOUNT' ? 'trên giá' : 'trên giá + phí phục vụ'}`);
  parts.push(`VAT ${r.vatBp === null ? 'theo bộ phận' : `${r.vatBp / 100}%`} ${r.vatBase === 'BASE_AMOUNT' ? 'không tính trên phí phục vụ' : 'trên giá + phí phục vụ'}`);
  if (r.levyBp || r.levyPerUnit) parts.push(`phí thu hộ ${[r.levyBp ? `${r.levyBp / 100}%` : '', r.levyPerUnit ? `${r.levyPerUnit.toString()} đ/đơn vị` : ''].filter(Boolean).join(' + ')}`);
  return parts.join(', ');
}
