/**
 * Phase 158: truy xuất hai chiều lô nước đóng chai và thu hồi.
 * Ngược dòng: nhật ký xử lý nước theo ca (RO, UV, ozone), lô bao bì / vật tư đã xuất cho mẻ, kết luận kiểm nghiệm.
 * Xuôi dòng: từng lần giao cho cơ sở trong chuỗi hoặc khách sỉ.
 */
export const TREATMENT_SHIFTS = ['MORNING', 'AFTERNOON', 'NIGHT'] as const;
export type TreatmentShift = (typeof TREATMENT_SHIFTS)[number];
export const TREATMENT_SHIFT_LABEL: Record<TreatmentShift, string> = { MORNING: 'Ca sáng', AFTERNOON: 'Ca chiều', NIGHT: 'Ca đêm' };

export interface TreatmentLimits {
  /** TDS nước sau RO tối đa (ppm) */
  roPermeateTdsMax: number;
  /** tỷ lệ loại muối tối thiểu (phần trăm) */
  roRejectionMinPct: number;
  /** ozone dư (mg/L) */
  ozoneMin: number;
  ozoneMax: number;
  /** giờ đèn UV tối đa trước khi thay */
  uvLampHoursMax: number;
}
export const TREATMENT_LIMITS_DEFAULT: TreatmentLimits = { roPermeateTdsMax: 50, roRejectionMinPct: 90, ozoneMin: 0.1, ozoneMax: 0.4, uvLampHoursMax: 9000 };

export interface TreatmentReading {
  roFeedTds: number;
  roPermeateTds: number;
  uvOk: boolean;
  uvLampHours: number | null;
  ozonePpm: number;
}
export function treatmentIssues(r: TreatmentReading, l: TreatmentLimits = TREATMENT_LIMITS_DEFAULT): string[] {
  const out: string[] = [];
  if (r.roPermeateTds > l.roPermeateTdsMax) out.push(`TDS sau RO ${r.roPermeateTds} ppm vượt ${l.roPermeateTdsMax} ppm`);
  if (r.roFeedTds > 0) {
    const rej = Math.round(((r.roFeedTds - r.roPermeateTds) * 1000) / r.roFeedTds) / 10;
    if (rej < l.roRejectionMinPct) out.push(`Màng RO loại ${rej}% muối, dưới ${l.roRejectionMinPct}%`);
  }
  if (!r.uvOk) out.push('Đèn UV không đạt (báo lỗi / cường độ thấp)');
  if (r.uvLampHours !== null && r.uvLampHours > l.uvLampHoursMax) out.push(`Đèn UV đã chạy ${r.uvLampHours} giờ, quá ${l.uvLampHoursMax} giờ phải thay`);
  if (r.ozonePpm < l.ozoneMin || r.ozonePpm > l.ozoneMax) out.push(`Ozone dư ${r.ozonePpm} mg/L ngoài khoảng ${l.ozoneMin}–${l.ozoneMax}`);
  return out;
}

export const RECALL_CLASSES = ['CLASS_I', 'CLASS_II', 'CLASS_III'] as const;
export type RecallClass = (typeof RECALL_CLASSES)[number];
export const RECALL_CLASS_LABEL: Record<RecallClass, string> = {
  CLASS_I: 'Loại I: có thể gây hại sức khoẻ nghiêm trọng',
  CLASS_II: 'Loại II: có thể gây hại tạm thời',
  CLASS_III: 'Loại III: không gây hại, sai quy cách / nhãn',
};
export const RECALL_LINE_STATUSES = ['PENDING', 'NOTIFIED', 'RETRIEVED', 'CONSUMED', 'DESTROYED'] as const;
export type RecallLineStatus = (typeof RECALL_LINE_STATUSES)[number];
export const RECALL_LINE_STATUS_LABEL: Record<RecallLineStatus, string> = {
  PENDING: 'Chưa báo',
  NOTIFIED: 'Đã báo nơi nhận',
  RETRIEVED: 'Đã thu về',
  CONSUMED: 'Đã dùng hết (không thu được)',
  DESTROYED: 'Nơi nhận đã huỷ tại chỗ',
};
export const recallLineClosed = (s: string) => s === 'RETRIEVED' || s === 'CONSUMED' || s === 'DESTROYED';

export interface DeliveryMove {
  accountId: string;
  label: string;
  counterpartyPropertyId: string | null;
  customerName: string | null;
  moveDate: string;
  qty: number;
}
export interface RecallRecipient {
  accountId: string;
  label: string;
  counterpartyPropertyId: string | null;
  customerName: string | null;
  deliveredQty: number;
  firstDeliveredOn: string;
  lastDeliveredOn: string;
  deliveries: number;
}
/** Gom các lần giao của lô theo nơi nhận (số lượng, lần đầu / lần cuối), sắp theo số lượng giảm dần */
export function recallRecipients(moves: readonly DeliveryMove[]): RecallRecipient[] {
  const m = new Map<string, RecallRecipient>();
  for (const x of moves) {
    const r = m.get(x.accountId);
    if (!r) m.set(x.accountId, { accountId: x.accountId, label: x.label, counterpartyPropertyId: x.counterpartyPropertyId, customerName: x.customerName, deliveredQty: x.qty, firstDeliveredOn: x.moveDate, lastDeliveredOn: x.moveDate, deliveries: 1 });
    else {
      r.deliveredQty += x.qty;
      r.deliveries++;
      if (x.moveDate < r.firstDeliveredOn) r.firstDeliveredOn = x.moveDate;
      if (x.moveDate > r.lastDeliveredOn) r.lastDeliveredOn = x.moveDate;
    }
  }
  return [...m.values()].sort((a, b) => b.deliveredQty - a.deliveredQty || a.label.localeCompare(b.label));
}
