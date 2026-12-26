/**
 * Giảm thuế GTGT 2% (10% → 8%) theo Nghị quyết 204/2025/QH15: áp dụng từ 01/07/2025 đến hết 31/12/2026.
 * Từ 01/01/2027 thuế suất mặc định của cơ sở đang để 8% tự về 10%, trừ khi Nhà nước gia hạn:
 * khi đó đặt biến môi trường VAT_REDUCTION_UNTIL (YYYY-MM-DD) của API sang ngày hết hạn mới.
 * Quy tắc thuế do kế toán đặt riêng (charge_tax_rules.vat_bp) và thuế suất riêng của bộ phận (rượu 10%) không bị đổi.
 */
export const VAT_REDUCTION = { reducedBp: 800, standardBp: 1000, until: '2026-12-31', basis: 'Nghị quyết 204/2025/QH15' } as const;

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Ngày hết hạn giảm thuế đang dùng: giá trị cấu hình hợp lệ, nếu không thì mặc định theo luật hiện hành. */
export function vatReductionUntil(configured?: string | null): string {
  return configured && ISO_DATE.test(configured.trim()) ? configured.trim() : VAT_REDUCTION.until;
}

/**
 * Thuế suất mặc định áp cho một ngày kinh doanh. Chỉ đổi khi cơ sở đang để đúng mức giảm 8%:
 * sau ngày hết hạn trả về 10%. Mức khác (0%, 5%, 10%) giữ nguyên.
 */
export function effectiveDefaultVatBp(defaultVatBp: number, businessDate: Date | string, until: string = VAT_REDUCTION.until): number {
  if (defaultVatBp !== VAT_REDUCTION.reducedBp) return defaultVatBp;
  const day = typeof businessDate === 'string' ? businessDate.slice(0, 10) : businessDate.toISOString().slice(0, 10);
  return day > until ? VAT_REDUCTION.standardBp : defaultVatBp;
}

/**
 * Thuế suất chọn sẵn trên các ô nhập hoá đơn cho một ngày: 8% khi còn giảm thuế, sau đó 10%. Người nhập vẫn đổi được
 * theo hoá đơn thật. Khi người dùng đổi ngày, `followVatDate` chỉ đổi thuế suất nếu ô đang để mức chọn sẵn của ngày cũ.
 */
export const suggestedVatBp = (day: string): number => effectiveDefaultVatBp(VAT_REDUCTION.reducedBp, day);
export const followVatDate = (current: string, oldDay: string, newDay: string): string =>
  newDay && current === String(suggestedVatBp(oldDay)) ? String(suggestedVatBp(newDay)) : current;
