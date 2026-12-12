/**
 * Phase 71: nguồn tiếp thị của đặt phòng (UTM, mã giới thiệu) và lợi nhuận ròng theo kênh / chiến dịch.
 * Mọi số tiền là VND, kiểu bigint.
 */

/** UTM / mã giới thiệu: viết thường, chỉ chữ số và - _ . (2–60 ký tự); giá trị khác bị bỏ (không lưu rác từ URL) */
export function normUtm(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  const s = v.trim().toLowerCase().replace(/\s+/g, '-');
  return /^[a-z0-9_.-]{2,60}$/.test(s) ? s : null;
}

export type Attribution = { utmSource: string | null; utmMedium: string | null; utmCampaign: string | null; referralCode: string | null };

export function pickAttribution(o: { utmSource?: unknown; utmMedium?: unknown; utmCampaign?: unknown; referralCode?: unknown } | null | undefined): Attribution {
  return { utmSource: normUtm(o?.utmSource), utmMedium: normUtm(o?.utmMedium), utmCampaign: normUtm(o?.utmCampaign), referralCode: normUtm(o?.referralCode) };
}

export type RoiInput = { gross: bigint; commission: bigint; promoDiscount: bigint; adSpend: bigint };
export type RoiRow = RoiInput & { net: bigint; acquisitionCost: bigint; roiBp: number | null };

/**
 * Doanh thu ròng = doanh thu phòng (trước giảm giá khuyến mãi đã tính vào giá) − hoa hồng OTA − chi phí quảng cáo.
 * Chi phí có được khách = hoa hồng + giảm giá khuyến mãi + quảng cáo. ROI (phần vạn) = ròng / chi phí có được khách; không có chi phí thì null.
 */
export function roi(r: RoiInput): RoiRow {
  const net = r.gross - r.commission - r.adSpend;
  const acquisitionCost = r.commission + r.promoDiscount + r.adSpend;
  const roiBp = acquisitionCost > 0n ? Number((net * 10000n) / acquisitionCost) : null;
  return { ...r, net, acquisitionCost, roiBp };
}
