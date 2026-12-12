/**
 * Phase 59: thuế nhà thầu nước ngoài (Thông tư 103/2014/TT-BTC) trên hoa hồng trả OTA nước ngoài.
 * Dịch vụ: GTGT 5% và TNDN 5% tính trên doanh thu (tỷ lệ chỉnh theo từng đối tác).
 * - Hợp đồng giá net (khách sạn chịu thuế thay, mặc định): doanh thu tính TNDN = hoa hồng / (1 − tỷ lệ TNDN);
 *   doanh thu tính GTGT = doanh thu tính TNDN / (1 − tỷ lệ GTGT).
 * - Không gross-up (khấu trừ từ số trả cho OTA): doanh thu tính thuế = số hoa hồng.
 * Làm tròn đến đồng.
 */
export interface FctResult { citBase: bigint; cit: bigint; vatBase: bigint; vat: bigint }

const div = (a: bigint, b: bigint) => (a + b / 2n) / b; // chia làm tròn

export function computeFct(commission: bigint, o: { vatBp: number; citBp: number; grossUp: boolean }): FctResult {
  if (commission <= 0n) throw new RangeError('Hoa hồng phải lớn hơn 0');
  const cb = BigInt(o.citBp);
  const vb = BigInt(o.vatBp);
  const citBase = o.grossUp ? div(commission * 10000n, 10000n - cb) : commission;
  const cit = div(citBase * cb, 10000n);
  const vatBase = o.grossUp ? div(citBase * 10000n, 10000n - vb) : commission;
  const vat = div(vatBase * vb, 10000n);
  return { citBase, cit, vatBase, vat };
}

/** Tài khoản: GTGT nộp thay được khấu trừ (Nợ 1331 / Có 33311), TNDN nộp thay vào chi phí (Nợ 6417 / Có 3338) */
export const fctAccounts = () => ({
  vatInput: process.env.FCT_VAT_INPUT_ACCOUNT || '1331',
  vatPayable: process.env.FCT_VAT_ACCOUNT || '33311',
  citExpense: process.env.FCT_CIT_EXPENSE_ACCOUNT || '6417',
  citPayable: process.env.FCT_CIT_ACCOUNT || '3338',
});
