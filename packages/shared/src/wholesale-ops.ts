/**
 * Phase 105-108: phép tính thuần cho khai báo lưu trú, phòng miễn phí của đoàn (FOC), thưởng sản lượng đại lý,
 * phụ tùng thiết yếu và bảo hành thiết bị, mục tiêu dự phòng khác vùng (RTO / RPO).
 */

// ---------------------------------------------------------------- Phase 105: khai báo lưu trú

export type ResidenceDeclarationStatus = 'PENDING' | 'EXPORTED' | 'SUBMITTED_ASM';
export const RESIDENCE_STATUS_LABEL: Record<ResidenceDeclarationStatus, string> = {
  PENDING: 'Chưa khai báo',
  EXPORTED: 'Đã xuất file, chưa khai trên cổng',
  SUBMITTED_ASM: 'Đã khai báo trên cổng',
};
/** Giờ nhắc lễ tân các khách đang ở chưa khai báo (giờ Việt Nam) */
export const RESIDENCE_ALERT_DEFAULT_AT = '21:30';

export function residenceStatus(o: { declaredAt?: Date | string | null; exportedAt?: Date | string | null }): ResidenceDeclarationStatus {
  if (o.declaredAt) return 'SUBMITTED_ASM';
  if (o.exportedAt) return 'EXPORTED';
  return 'PENDING';
}

// ---------------------------------------------------------------- Phase 106: FOC cho đoàn

/**
 * Số phòng-đêm miễn phí đoàn được hưởng: 1 cho mỗi `per` phòng-đêm trả tiền, không quá `max`.
 * `paid` là phòng-đêm còn tính tiền (đã trừ phòng-đêm đã cho miễn phí).
 */
export function focEligible(paid: number, per: number | null | undefined, max?: number | null): number {
  if (!per || per < 2 || paid <= 0) return 0;
  const n = Math.floor(paid / per);
  return max === null || max === undefined ? n : Math.min(n, Math.max(0, max));
}

/** Cho thêm `extra` phòng-đêm miễn phí có còn trong hạn mức? total = phòng-đêm có giá gốc > 0 (kể cả đã cho miễn phí). */
export function focWithinLimit(total: number, granted: number, extra: number, per: number | null | undefined, max?: number | null): boolean {
  const g = granted + extra;
  if (g <= 0) return true;
  return g <= focEligible(total - g, per, max);
}

export type RebateTier = { minRoomNights: number; rebateBp: number };

/** Bậc thưởng đã đạt và khoảng cách tới bậc kế tiếp */
export function rebateTier(tiers: RebateTier[], roomNights: number) {
  const sorted = [...tiers].sort((a, b) => a.minRoomNights - b.minRoomNights);
  let current: RebateTier | null = null;
  for (const t of sorted) if (roomNights >= t.minRoomNights) current = t;
  const next = sorted.find((t) => t.minRoomNights > roomNights) ?? null;
  return { current, bp: current?.rebateBp ?? 0, next, toNext: next ? next.minRoomNights - roomNights : null };
}

/** Thưởng luỹ kế = doanh thu thuần × tỷ lệ của bậc đã đạt (áp cho toàn bộ sản lượng năm, làm tròn xuống đồng) */
export const rebateAmount = (base: bigint, bp: number): bigint => (base > 0n && bp > 0 ? (base * BigInt(bp)) / 10_000n : 0n);

// ---------------------------------------------------------------- Phase 107: phụ tùng, bảo hành

/** Thiếu bao nhiêu so với mức tối thiểu (0 = đủ) */
export const spareShortfall = (onHand: number, min: number) => Math.max(0, Math.ceil(min - onHand));

/** Còn bảo hành tại thời điểm `at` (ngày hết hạn tính trọn ngày, giờ Việt Nam) */
export function warrantyActive(expiresAt: Date | string | null | undefined, at = new Date()): boolean {
  if (!expiresAt) return false;
  const iso = (typeof expiresAt === 'string' ? expiresAt : expiresAt.toISOString()).slice(0, 10);
  const today = new Date(at.getTime() + 7 * 3_600_000).toISOString().slice(0, 10);
  return iso >= today;
}

/** Hạn nhà cung cấp phải phản hồi = lúc mở phiếu + số giờ cam kết */
export const warrantyRespondBy = (openedAt: Date, slaHours: number | null | undefined) => (slaHours && slaHours > 0 ? new Date(openedAt.getTime() + slaHours * 3_600_000) : null);

// ---------------------------------------------------------------- Phase 108: dự phòng khác vùng

export const DR_TARGET = { rtoMinutes: 15, rpoMinutes: 5 } as const;

/** Đánh giá độ trễ bản sao so với RPO: OK dưới một nửa, WARN tới RPO, BREACH vượt RPO */
export function replicaLagStatus(lagSeconds: number | null, rpoMinutes: number = DR_TARGET.rpoMinutes): 'OK' | 'WARN' | 'BREACH' | 'UNKNOWN' {
  if (lagSeconds === null || !Number.isFinite(lagSeconds)) return 'UNKNOWN';
  const rpo = rpoMinutes * 60;
  if (lagSeconds > rpo) return 'BREACH';
  if (lagSeconds > rpo / 2) return 'WARN';
  return 'OK';
}
