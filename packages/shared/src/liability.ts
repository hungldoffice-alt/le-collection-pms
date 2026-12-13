import { addDays, type IsoDate } from './business-date';

/**
 * Phase 133: hồ sơ sự cố khách có thể dẫn tới trách nhiệm pháp lý (tai nạn, y tế, mất mát, hư hỏng).
 * Nhân viên lập nháp, nộp thì hồ sơ bị niêm phong: không sửa, không xoá; chỉ bổ sung bằng phụ lục (cũng không sửa được).
 * Toàn văn (y tế, nhân chứng, camera, tệp) chỉ người có quyền SEC.LIABILITY.READ xem, mỗi lần xem ghi nhật ký.
 */
export const LIABILITY_ZONES = ['ROOM', 'BATHROOM', 'POOL', 'SPA', 'RESTAURANT', 'BAR', 'LOBBY', 'STAIRS', 'CORRIDOR', 'GARDEN', 'GYM', 'PARKING', 'BEACH', 'OFFSITE', 'OTHER'] as const;
export type LiabilityZone = (typeof LIABILITY_ZONES)[number];
export const LIABILITY_ZONE_LABEL: Record<LiabilityZone, string> = {
  ROOM: 'Trong phòng', BATHROOM: 'Phòng tắm', POOL: 'Hồ bơi', SPA: 'Spa', RESTAURANT: 'Nhà hàng', BAR: 'Quầy bar', LOBBY: 'Sảnh',
  STAIRS: 'Cầu thang', CORRIDOR: 'Hành lang', GARDEN: 'Sân vườn', GYM: 'Phòng tập', PARKING: 'Bãi xe', BEACH: 'Bãi biển', OFFSITE: 'Ngoài cơ sở (tour, xe đưa đón)', OTHER: 'Khác',
};

export const LIABILITY_CATEGORIES = ['SLIP_FALL', 'INJURY', 'ILLNESS', 'FOOD_ILLNESS', 'ALLERGY', 'NEAR_DROWNING', 'THEFT_LOSS', 'PROPERTY_DAMAGE', 'ASSAULT', 'FIRE_SMOKE', 'OTHER'] as const;
export type LiabilityCategory = (typeof LIABILITY_CATEGORIES)[number];
export const LIABILITY_CATEGORY_LABEL: Record<LiabilityCategory, string> = {
  SLIP_FALL: 'Trượt ngã', INJURY: 'Chấn thương khác', ILLNESS: 'Ốm, cấp cứu', FOOD_ILLNESS: 'Nghi ngộ độc thực phẩm', ALLERGY: 'Dị ứng',
  NEAR_DROWNING: 'Đuối nước', THEFT_LOSS: 'Mất cắp, thất lạc', PROPERTY_DAMAGE: 'Hư hỏng tài sản của khách', ASSAULT: 'Xô xát, hành hung', FIRE_SMOKE: 'Cháy, khói', OTHER: 'Khác',
};

export const LIABILITY_SEVERITIES = ['MINOR', 'MODERATE', 'SERIOUS', 'CRITICAL'] as const;
export type LiabilitySeverity = (typeof LIABILITY_SEVERITIES)[number];
export const LIABILITY_SEVERITY_LABEL: Record<LiabilitySeverity, string> = { MINOR: 'Nhẹ', MODERATE: 'Vừa', SERIOUS: 'Nghiêm trọng', CRITICAL: 'Nguy hiểm tính mạng' };

export const LIABILITY_ADDENDUM_KINDS = ['NOTE', 'MEDICAL_UPDATE', 'CCTV_EXPORT', 'CLAIM', 'INSURER', 'LEGAL', 'ATTACHMENT'] as const;
export type LiabilityAddendumKind = (typeof LIABILITY_ADDENDUM_KINDS)[number];
export const LIABILITY_ADDENDUM_LABEL: Record<LiabilityAddendumKind, string> = {
  NOTE: 'Ghi chú thêm', MEDICAL_UPDATE: 'Cập nhật y tế', CCTV_EXPORT: 'Đã trích xuất camera', CLAIM: 'Khách khiếu nại / đòi bồi thường', INSURER: 'Làm việc với bảo hiểm', LEGAL: 'Ý kiến pháp lý', ATTACHMENT: 'Tệp bổ sung',
};

export const WITNESS_ROLES = ['GUEST', 'STAFF', 'OTHER'] as const;
export type WitnessRole = (typeof WITNESS_ROLES)[number];
export const WITNESS_ROLE_LABEL: Record<WitnessRole, string> = { GUEST: 'Khách', STAFF: 'Nhân viên', OTHER: 'Người khác' };

export interface LiabilityWitness {
  name: string;
  role: WitnessRole;
  contact?: string | null;
  statement: string;
}
export interface LiabilityCctv {
  camera: string;
  /** ISO thời điểm bắt đầu / kết thúc đoạn cần giữ */
  from: string;
  to: string;
  note?: string | null;
}
export interface LiabilityAttachmentRef {
  mediaId: string;
  sha256: string;
  label?: string | null;
}

export interface LiabilityDraft {
  occurredAt: string;
  zone: string;
  zoneDetail?: string | null;
  category: string;
  severity: string;
  personName: string;
  description: string;
  firstAidGiven: boolean | null;
  firstAidDetail?: string | null;
  medicalReferral: boolean | null;
  hospitalName?: string | null;
  ambulanceCalled?: boolean | null;
  policeNotified?: boolean | null;
  policeRef?: string | null;
  witnesses: LiabilityWitness[];
  cctv: LiabilityCctv[];
  noCctvReason?: string | null;
  attachments: LiabilityAttachmentRef[];
}

/** Camera ghi đè sau bao nhiêu ngày (mặc định 15): phải trích xuất đoạn cần giữ trước hạn này */
export function cctvOverwriteDays(env: Record<string, string | undefined> = {}): number {
  const n = Number(env.LIABILITY_CCTV_OVERWRITE_DAYS ?? 15);
  return Number.isInteger(n) && n >= 1 && n <= 365 ? n : 15;
}

/** Hạn trích xuất camera: ngày của đoạn sớm nhất + số ngày camera còn giữ, trừ một ngày cho an toàn */
export function cctvPreserveBy(fromIso: string, overwriteDays: number): IsoDate {
  return addDays(fromIso.slice(0, 10), Math.max(0, overwriteDays - 1));
}

const filled = (s: string | null | undefined, n: number) => (s ?? '').trim().length >= n;

/** Kiểm trước khi nộp (niêm phong). Trả danh sách lỗi; rỗng = nộp được. */
export function liabilitySubmitErrors(d: LiabilityDraft, now: Date = new Date()): string[] {
  const out: string[] = [];
  const at = new Date(d.occurredAt);
  if (Number.isNaN(at.getTime())) out.push('Chưa ghi thời điểm xảy ra');
  else if (at.getTime() > now.getTime() + 5 * 60_000) out.push('Thời điểm xảy ra ở tương lai');
  if (!(LIABILITY_ZONES as readonly string[]).includes(d.zone)) out.push('Chọn khu vực xảy ra');
  if (!(LIABILITY_CATEGORIES as readonly string[]).includes(d.category)) out.push('Chọn loại sự cố');
  if (!(LIABILITY_SEVERITIES as readonly string[]).includes(d.severity)) out.push('Chọn mức độ');
  if (!filled(d.personName, 2)) out.push('Ghi tên người bị ảnh hưởng');
  if (!filled(d.description, 30)) out.push('Mô tả diễn biến ít nhất 30 ký tự (ai, ở đâu, làm gì, ra sao)');
  if (d.firstAidGiven === null || d.firstAidGiven === undefined) out.push('Ghi rõ có sơ cứu hay không');
  if (d.firstAidGiven && !filled(d.firstAidDetail, 5)) out.push('Ghi đã sơ cứu thế nào, ai làm');
  if (d.medicalReferral === null || d.medicalReferral === undefined) out.push('Ghi rõ có chuyển cơ sở y tế hay không');
  if (d.medicalReferral && !filled(d.hospitalName, 2)) out.push('Ghi tên cơ sở y tế');
  if (d.policeNotified && !filled(d.policeRef, 2)) out.push('Ghi đơn vị công an đã báo (hoặc số biên bản)');
  if ((d.severity === 'SERIOUS' || d.severity === 'CRITICAL') && d.firstAidGiven === false && d.medicalReferral === false) out.push('Sự cố nghiêm trọng mà không sơ cứu, không chuyển y tế: ghi lý do trong mô tả rồi chọn lại cho đúng');
  d.witnesses.forEach((w, i) => {
    if (!filled(w.name, 2)) out.push(`Nhân chứng ${i + 1}: thiếu tên`);
    if (!filled(w.statement, 10)) out.push(`Nhân chứng ${i + 1}: lời khai ít nhất 10 ký tự`);
  });
  if (!d.cctv.length && !filled(d.noCctvReason, 5)) out.push('Ghi camera nào quay được (giờ bắt đầu, kết thúc) hoặc lý do không có camera');
  d.cctv.forEach((c, i) => {
    const f = new Date(c.from).getTime();
    const t = new Date(c.to).getTime();
    if (!filled(c.camera, 1)) out.push(`Camera ${i + 1}: thiếu tên / vị trí camera`);
    if (Number.isNaN(f) || Number.isNaN(t) || f > t) out.push(`Camera ${i + 1}: giờ bắt đầu phải trước giờ kết thúc`);
    else if (t - f > 24 * 3600_000) out.push(`Camera ${i + 1}: mỗi đoạn tối đa 24 giờ`);
  });
  return out;
}

/** Chuỗi JSON ổn định (khoá xếp theo thứ tự) để tính dấu niêm phong; bigint ghi dạng chuỗi */
export function canonicalJson(v: unknown): string {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'bigint') return JSON.stringify(v.toString());
  if (v instanceof Date) return JSON.stringify(v.toISOString());
  if (Array.isArray(v)) return `[${v.map(canonicalJson).join(',')}]`;
  if (typeof v === 'object') {
    const o = v as Record<string, unknown>;
    return `{${Object.keys(o).filter((k) => o[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${canonicalJson(o[k])}`).join(',')}}`;
  }
  return JSON.stringify(v);
}

/** Phần nội dung được niêm phong (không gồm trạng thái, thời điểm sửa) */
export function liabilitySealPayload(r: LiabilityDraft & { code: string; propertyId: string; reservationId?: string | null; reportedBy: string; submittedBy: string; submittedAt: string }) {
  return {
    code: r.code, propertyId: r.propertyId, reservationId: r.reservationId ?? null, occurredAt: new Date(r.occurredAt).toISOString(), zone: r.zone, zoneDetail: r.zoneDetail ?? null,
    category: r.category, severity: r.severity, personName: r.personName.trim(), description: r.description.trim(), firstAidGiven: r.firstAidGiven, firstAidDetail: r.firstAidDetail ?? null,
    medicalReferral: r.medicalReferral, hospitalName: r.hospitalName ?? null, ambulanceCalled: r.ambulanceCalled ?? false, policeNotified: r.policeNotified ?? false, policeRef: r.policeRef ?? null,
    witnesses: r.witnesses.map((w) => ({ name: w.name.trim(), role: w.role, contact: w.contact ?? null, statement: w.statement.trim() })),
    cctv: r.cctv.map((c) => ({ camera: c.camera.trim(), from: new Date(c.from).toISOString(), to: new Date(c.to).toISOString(), note: c.note ?? null })),
    noCctvReason: r.noCctvReason ?? null,
    attachments: r.attachments.map((a) => ({ mediaId: a.mediaId, sha256: a.sha256, label: a.label ?? null })),
    reportedBy: r.reportedBy, submittedBy: r.submittedBy, submittedAt: new Date(r.submittedAt).toISOString(),
  };
}
