/**
 * Tiền tệ: mọi số tiền là VND nguyên kiểu bigint. Không dùng number/float cho tiền.
 * Thuế suất và phí phục vụ biểu diễn bằng basis point (1% = 100 bp) để tính hoàn toàn bằng số nguyên.
 */
export type Vnd = bigint;
export type BasisPoints = number;

export const BP = 10_000n;
/** Phí phục vụ mặc định 5%. */
export const DEFAULT_SERVICE_CHARGE_BP: BasisPoints = 500;
/** VAT thông dụng: 8% (mức giảm), 10% (mức chuẩn), 0% (không chịu thuế). */
export const VAT_BP = { REDUCED_8: 800, STANDARD_10: 1000, ZERO: 0 } as const;

/** Chia làm tròn nửa lên (half away from zero) cho bigint. */
export function divRound(n: bigint, d: bigint): bigint {
  if (d === 0n) throw new RangeError('Chia cho 0');
  const neg = n < 0n !== d < 0n;
  const an = n < 0n ? -n : n;
  const ad = d < 0n ? -d : d;
  const q = (an * 2n + ad) / (ad * 2n);
  return neg ? -q : q;
}

export interface ChargeSplit {
  /** Doanh thu thuần (chưa phí phục vụ, chưa VAT). */
  net: Vnd;
  /** Phí phục vụ (Service Charge). */
  serviceCharge: Vnd;
  /** Thuế GTGT tính trên (net + serviceCharge). */
  vat: Vnd;
  /** Tổng khách trả = net + serviceCharge + vat. */
  gross: Vnd;
}

export interface SplitRates {
  serviceChargeBp: BasisPoints;
  vatBp: BasisPoints;
}

function assertRates(r: SplitRates) {
  for (const v of [r.serviceChargeBp, r.vatBp]) {
    if (!Number.isInteger(v) || v < 0 || v > 10_000) throw new RangeError('Tỷ lệ phải là số nguyên basis point trong [0, 10000]');
  }
}

/**
 * Tách giá đã gồm phí phục vụ và VAT (giá niêm yết kiểu "net-net").
 * VAT tính trên (doanh thu + phí phục vụ). Phần lệch do làm tròn dồn vào doanh thu thuần
 * để net + SC + VAT luôn đúng bằng số khách trả.
 */
export function splitInclusive(gross: Vnd, rates: SplitRates): ChargeSplit {
  assertRates(rates);
  const sc = BigInt(rates.serviceChargeBp);
  const vat = BigInt(rates.vatBp);
  // gross = net * (1+sc) * (1+vat)
  const preVat = divRound(gross * BP, BP + vat); // net + SC
  const vatAmt = gross - preVat;
  const net0 = divRound(preVat * BP, BP + sc);
  const scAmt = preVat - net0;
  return { net: net0, serviceCharge: scAmt, vat: vatAmt, gross };
}

/** Tính từ giá thuần (chưa phí, chưa thuế) lên giá khách trả. */
export function splitExclusive(net: Vnd, rates: SplitRates): ChargeSplit {
  assertRates(rates);
  const scAmt = divRound(net * BigInt(rates.serviceChargeBp), BP);
  const vatAmt = divRound((net + scAmt) * BigInt(rates.vatBp), BP);
  return { net, serviceCharge: scAmt, vat: vatAmt, gross: net + scAmt + vatAmt };
}

/**
 * Chia một khoản tiền theo trọng số nguyên, tổng các phần luôn đúng bằng tổng ban đầu
 * (phương pháp số dư lớn nhất). Dùng cho chia quỹ phí phục vụ, phân bổ chi phí.
 */
export function allocate(total: Vnd, weights: bigint[]): Vnd[] {
  if (weights.some((w) => w < 0n)) throw new RangeError('Trọng số không được âm');
  const sum = weights.reduce((a, b) => a + b, 0n);
  if (sum === 0n) return weights.map(() => 0n);
  const base = weights.map((w) => (total * w) / sum);
  const rem = weights.map((w, i) => ({ i, r: (total * w) % sum }));
  let left = total - base.reduce((a, b) => a + b, 0n);
  rem.sort((a, b) => (b.r > a.r ? 1 : b.r < a.r ? -1 : a.i - b.i));
  for (const { i } of rem) {
    if (left <= 0n) break;
    base[i] += 1n;
    left -= 1n;
  }
  return base;
}

/** Định dạng VND để hiển thị: 1.250.000 ₫ */
export function formatVnd(v: Vnd): string {
  const neg = v < 0n;
  const s = (neg ? -v : v).toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return `${neg ? '-' : ''}${s} ₫`;
}
