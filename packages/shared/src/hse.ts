import { addDays, type IsoDate } from './business-date';
import { addMonthsIso } from './preopening';

/**
 * Phase 169–172: an toàn, vệ sinh lao động (HSE).
 * - 169: khám sức khoẻ định kỳ và chứng nhận tập huấn an toàn thực phẩm của nhân viên nhà hàng, bếp, spa, xưởng nước; báo trước 30 ngày.
 * - 170: chứng chỉ trực PCCC, cứu hộ hồ bơi / bãi biển, sơ cứu; mỗi ca đã xếp phải có đủ người có chứng chỉ; diễn tập định kỳ.
 * - 171: phiếu an toàn hoá chất (SDS) cho hoá chất giặt là, buồng phòng, hồ bơi, xưởng nước; cấp phát đồ bảo hộ (PPE) theo người.
 * - 172: sổ tai nạn lao động và sự cố suýt xảy ra: nguyên nhân gốc, hành động khắc phục / phòng ngừa, danh mục việc theo quy định.
 */

const addMonths = (d: IsoDate, n: number): IsoDate => addMonthsIso(d, n);
const daysBetween = (a: IsoDate, b: IsoDate) => Math.round((Date.parse(b) - Date.parse(a)) / 86_400_000);

// ---------------------------------------------------------------- 169 + 170: giấy tờ sức khoẻ, chứng chỉ an toàn

export const HSE_CERT_KINDS = ['HEALTH_CHECK', 'FOOD_SAFETY', 'FIRE_WARDEN', 'LIFEGUARD', 'FIRST_AID'] as const;
export type HseCertKind = (typeof HSE_CERT_KINDS)[number];
export const HSE_CERT_LABEL: Record<HseCertKind, string> = {
  HEALTH_CHECK: 'Khám sức khoẻ định kỳ',
  FOOD_SAFETY: 'Tập huấn an toàn thực phẩm (thẻ xanh)',
  FIRE_WARDEN: 'Chứng nhận huấn luyện PCCC',
  LIFEGUARD: 'Chứng chỉ cứu hộ hồ bơi / bãi biển',
  FIRST_AID: 'Chứng nhận sơ cứu',
};
/** Thời hạn mặc định (tháng) khi giấy không ghi hạn: khám sức khoẻ ít nhất mỗi năm một lần; chứng chỉ khác phải ghi hạn trên giấy */
export const HSE_CERT_DEFAULT_MONTHS: Partial<Record<HseCertKind, number>> = { HEALTH_CHECK: 12, FOOD_SAFETY: 36 };
export const HEALTH_RESULTS = ['FIT', 'RESTRICTED', 'UNFIT'] as const;
export type HealthResult = (typeof HEALTH_RESULTS)[number];
export const HEALTH_RESULT_LABEL: Record<HealthResult, string> = { FIT: 'Đủ sức khoẻ', RESTRICTED: 'Đủ sức khoẻ, có hạn chế', UNFIT: 'Chưa đủ sức khoẻ' };

/** Bộ phận (mã trong hồ sơ nhân viên) */
export const HSE_DEPARTMENT_LABEL: Record<string, string> = { FO: 'Lễ tân', HK: 'Buồng phòng', FB: 'Nhà hàng, bar', KITCHEN: 'Bếp', SPA: 'Spa', ENG: 'Kỹ thuật', SEC: 'Bảo vệ', ADMIN: 'Văn phòng', PLANT: 'Xưởng nước', LAUNDRY: 'Xưởng giặt' };
/** Giấy tờ bắt buộc theo bộ phận: nhân viên tiếp xúc thực phẩm, nước uống và spa cần khám sức khoẻ; người chế biến cần tập huấn ATTP */
export const HSE_REQUIRED_BY_DEPT: Record<string, HseCertKind[]> = {
  FB: ['HEALTH_CHECK', 'FOOD_SAFETY'],
  KITCHEN: ['HEALTH_CHECK', 'FOOD_SAFETY'],
  PLANT: ['HEALTH_CHECK', 'FOOD_SAFETY'],
  SPA: ['HEALTH_CHECK'],
};
export const requiredCertKinds = (department: string): HseCertKind[] => HSE_REQUIRED_BY_DEPT[department.trim().toUpperCase()] ?? [];

export type CertStatus = 'VALID' | 'EXPIRING' | 'EXPIRED' | 'MISSING' | 'UNFIT';
export const CERT_STATUS_LABEL: Record<CertStatus, string> = { VALID: 'Còn hạn', EXPIRING: 'Sắp hết hạn', EXPIRED: 'Hết hạn', MISSING: 'Chưa có', UNFIT: 'Chưa đủ sức khoẻ' };
export interface CertLike { kind: string; expiresOn: IsoDate | null; result?: string | null; revokedAt?: Date | string | null; issuedOn: IsoDate }

/** Giấy mới nhất còn hiệu lực của một loại (bỏ giấy đã thu hồi); giấy không có hạn coi như còn hạn */
export function latestCert<T extends CertLike>(certs: readonly T[], kind: HseCertKind): T | null {
  return certs.filter((c) => c.kind === kind && !c.revokedAt).sort((a, b) => (b.issuedOn > a.issuedOn ? 1 : b.issuedOn < a.issuedOn ? -1 : 0))[0] ?? null;
}
export function certStatus(c: CertLike | null, today: IsoDate, alertDays = 30): CertStatus {
  if (!c) return 'MISSING';
  if (c.kind === 'HEALTH_CHECK' && c.result === 'UNFIT') return 'UNFIT';
  if (c.expiresOn === null) return 'VALID';
  if (c.expiresOn < today) return 'EXPIRED';
  return c.expiresOn <= addDays(today, alertDays) ? 'EXPIRING' : 'VALID';
}
/** Giấy có hiệu lực vào ngày d (dùng khi tính người trực có chứng chỉ cho một ca) */
export const certValidOn = (c: CertLike, d: IsoDate) => !c.revokedAt && c.issuedOn <= d && (c.expiresOn === null || c.expiresOn >= d) && !(c.kind === 'HEALTH_CHECK' && c.result === 'UNFIT');

/** Hạn mặc định khi không nhập: ngày cấp + số tháng mặc định của loại (null với chứng chỉ phải ghi hạn) */
export function defaultExpiry(kind: HseCertKind, issuedOn: IsoDate): IsoDate | null {
  const m = HSE_CERT_DEFAULT_MONTHS[kind];
  return m ? addDays(addMonths(issuedOn, m), -1) : null;
}

// ---------------------------------------------------------------- 170: người trực an toàn theo ca

export const SAFETY_ROLES = ['FIRE_WARDEN', 'LIFEGUARD', 'FIRST_AID'] as const;
export type SafetyRole = (typeof SAFETY_ROLES)[number];
export const SAFETY_ROLE_LABEL: Record<SafetyRole, string> = { FIRE_WARDEN: 'Trực PCCC', LIFEGUARD: 'Cứu hộ hồ bơi / bãi biển', FIRST_AID: 'Sơ cứu' };

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
export const isHhmm = (s: string) => HHMM.test(s);
const mins = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
/** Khoảng phút trong ngày của một ca hoặc khung giờ; qua nửa đêm thì tách hai khoảng */
function spans(start: string, end: string): [number, number][] {
  const a = mins(start), b = mins(end);
  if (a === b) return [[0, 1440]];
  return a < b ? [[a, b]] : [[a, 1440], [0, b]];
}
/** Ca có giao với khung giờ yêu cầu không (khung null = cả ngày) */
export function shiftOverlapsWindow(shift: { startTime: string; endTime: string }, win: { start: string | null; end: string | null }): boolean {
  if (!win.start || !win.end) return true;
  const s = spans(shift.startTime, shift.endTime), w = spans(win.start, win.end);
  return s.some(([a, b]) => w.some(([c, d]) => a < d && c < b));
}

export interface CoverageCell { date: IsoDate; shiftId: string; shiftName: string; role: SafetyRole; required: number; covered: number; rostered: number; names: string[] }
export const coverageGap = (c: CoverageCell) => Math.max(0, c.required - c.covered);

export const DRILL_KINDS = ['FIRE_EVACUATION', 'WATER_RESCUE', 'FIRST_AID'] as const;
export type DrillKind = (typeof DRILL_KINDS)[number];
export const DRILL_LABEL: Record<DrillKind, string> = { FIRE_EVACUATION: 'Thực tập phương án chữa cháy, thoát nạn', WATER_RESCUE: 'Diễn tập cứu đuối', FIRST_AID: 'Diễn tập sơ cứu, cấp cứu' };
/** Diễn tập cần cho vai trò nào: PCCC mọi cơ sở; cứu đuối khi có quy định trực cứu hộ */
export const DRILL_FOR_ROLE: Record<SafetyRole, DrillKind> = { FIRE_WARDEN: 'FIRE_EVACUATION', LIFEGUARD: 'WATER_RESCUE', FIRST_AID: 'FIRST_AID' };
export type DrillState = 'OK' | 'DUE_SOON' | 'OVERDUE' | 'NEVER';
export const DRILL_STATE_LABEL: Record<DrillState, string> = { OK: 'Đúng hạn', DUE_SOON: 'Sắp đến hạn', OVERDUE: 'Quá hạn', NEVER: 'Chưa diễn tập' };
/** Lần diễn tập gần nhất + chu kỳ (tháng): sắp đến hạn khi còn ≤ 30 ngày */
export function drillState(last: IsoDate | null, today: IsoDate, months: number): { state: DrillState; dueOn: IsoDate | null } {
  if (!last) return { state: 'NEVER', dueOn: null };
  const dueOn = addMonths(last, months);
  if (dueOn < today) return { state: 'OVERDUE', dueOn };
  return { state: dueOn <= addDays(today, 30) ? 'DUE_SOON' : 'OK', dueOn };
}

// ---------------------------------------------------------------- 171: hoá chất, phiếu SDS, đồ bảo hộ

export const GHS_HAZARDS = ['EXPLOSIVE', 'FLAMMABLE', 'OXIDIZER', 'GAS', 'CORROSIVE', 'TOXIC', 'IRRITANT', 'HEALTH_HAZARD', 'ENVIRONMENT'] as const;
export type GhsHazard = (typeof GHS_HAZARDS)[number];
export const GHS_LABEL: Record<GhsHazard, string> = {
  EXPLOSIVE: 'Nổ', FLAMMABLE: 'Dễ cháy', OXIDIZER: 'Oxy hoá', GAS: 'Khí nén', CORROSIVE: 'Ăn mòn', TOXIC: 'Độc cấp tính', IRRITANT: 'Kích ứng', HEALTH_HAZARD: 'Nguy hại sức khoẻ', ENVIRONMENT: 'Nguy hại môi trường',
};
export const CHEM_AREAS = ['LAUNDRY', 'HOUSEKEEPING', 'POOL', 'WATER_PLANT', 'KITCHEN', 'ENGINEERING', 'SPA'] as const;
export type ChemArea = (typeof CHEM_AREAS)[number];
export const CHEM_AREA_LABEL: Record<ChemArea, string> = { LAUNDRY: 'Giặt là', HOUSEKEEPING: 'Buồng phòng', POOL: 'Hồ bơi', WATER_PLANT: 'Xưởng nước', KITCHEN: 'Bếp', ENGINEERING: 'Kỹ thuật', SPA: 'Spa' };
/** Bộ phận làm việc ở khu nào (để biết ai cần đồ bảo hộ của hoá chất nào) */
export const DEPT_CHEM_AREAS: Record<string, ChemArea[]> = { HK: ['HOUSEKEEPING'], LAUNDRY: ['LAUNDRY'], ENG: ['ENGINEERING', 'POOL'], PLANT: ['WATER_PLANT'], KITCHEN: ['KITCHEN'], FB: ['KITCHEN'], SPA: ['SPA'] };
export const deptAreas = (department: string): ChemArea[] => DEPT_CHEM_AREAS[department.trim().toUpperCase()] ?? [];

export const PPE_TYPES = ['CHEMICAL_GLOVES', 'GOGGLES', 'FACE_SHIELD', 'RESPIRATOR', 'APRON', 'RUBBER_BOOTS', 'SAFETY_SHOES', 'EAR_PROTECTION', 'HELMET'] as const;
export type PpeType = (typeof PPE_TYPES)[number];
export const PPE_LABEL: Record<PpeType, string> = {
  CHEMICAL_GLOVES: 'Găng tay chống hoá chất', GOGGLES: 'Kính bảo hộ', FACE_SHIELD: 'Tấm che mặt', RESPIRATOR: 'Mặt nạ phòng độc', APRON: 'Tạp dề chống hoá chất', RUBBER_BOOTS: 'Ủng cao su', SAFETY_SHOES: 'Giày bảo hộ', EAR_PROTECTION: 'Nút / chụp tai chống ồn', HELMET: 'Mũ bảo hộ',
};
/** Chu kỳ thay mặc định (tháng) */
export const PPE_REPLACE_MONTHS: Record<PpeType, number> = { CHEMICAL_GLOVES: 1, GOGGLES: 12, FACE_SHIELD: 12, RESPIRATOR: 6, APRON: 6, RUBBER_BOOTS: 12, SAFETY_SHOES: 12, EAR_PROTECTION: 6, HELMET: 24 };
export type PpeState = 'OK' | 'DUE_SOON' | 'OVERDUE' | 'NEVER';
export const PPE_STATE_LABEL: Record<PpeState, string> = { OK: 'Đã cấp', DUE_SOON: 'Sắp đến hạn thay', OVERDUE: 'Quá hạn thay', NEVER: 'Chưa cấp' };
export function ppeState(lastIssued: IsoDate | null, type: PpeType, today: IsoDate): { state: PpeState; dueOn: IsoDate | null } {
  if (!lastIssued) return { state: 'NEVER', dueOn: null };
  const dueOn = addMonths(lastIssued, PPE_REPLACE_MONTHS[type]);
  if (dueOn < today) return { state: 'OVERDUE', dueOn };
  return { state: dueOn <= addDays(today, 7) ? 'DUE_SOON' : 'OK', dueOn };
}
/** Đồ bảo hộ một nhân viên cần: hợp các loại mà phiếu SDS của hoá chất dùng ở khu của bộ phận yêu cầu */
export function requiredPpeFor(department: string, sds: readonly { areas: readonly string[]; ppe: readonly string[] }[]): PpeType[] {
  const areas = new Set<string>(deptAreas(department));
  if (!areas.size) return [];
  const need = new Set<string>();
  for (const s of sds) if (s.areas.some((a) => areas.has(a))) s.ppe.forEach((p) => need.add(p));
  return PPE_TYPES.filter((p) => need.has(p));
}
/** Phiếu SDS cần xem lại sau số tháng (chính sách nội bộ, mặc định 36) tính từ ngày ban hành bản đang dùng */
export function sdsReviewDue(revisionDate: IsoDate, today: IsoDate, months = 36): { due: boolean; dueOn: IsoDate } {
  const dueOn = addMonths(revisionDate, months);
  return { due: dueOn <= today, dueOn };
}

// ---------------------------------------------------------------- 172: tai nạn lao động, sự cố suýt xảy ra

export const INCIDENT_KINDS = ['INJURY', 'OCCUPATIONAL_DISEASE', 'NEAR_MISS', 'UNSAFE_CONDITION'] as const;
export type IncidentKind = (typeof INCIDENT_KINDS)[number];
export const INCIDENT_KIND_LABEL: Record<IncidentKind, string> = { INJURY: 'Tai nạn lao động', OCCUPATIONAL_DISEASE: 'Bệnh nghề nghiệp', NEAR_MISS: 'Suýt xảy ra tai nạn', UNSAFE_CONDITION: 'Điều kiện không an toàn' };
export const isHarm = (k: string) => k === 'INJURY' || k === 'OCCUPATIONAL_DISEASE';

/** Mức độ tai nạn theo Luật An toàn, vệ sinh lao động: nhẹ, nặng, chết người */
export const INJURY_SEVERITIES = ['MINOR', 'SERIOUS', 'FATAL'] as const;
export type InjurySeverity = (typeof INJURY_SEVERITIES)[number];
export const INJURY_SEVERITY_LABEL: Record<InjurySeverity, string> = { MINOR: 'Nhẹ', SERIOUS: 'Nặng', FATAL: 'Chết người' };

export const ROOT_CAUSE_CATEGORIES = ['PEOPLE', 'PROCESS', 'EQUIPMENT', 'ENVIRONMENT', 'MATERIAL'] as const;
export type RootCauseCategory = (typeof ROOT_CAUSE_CATEGORIES)[number];
export const ROOT_CAUSE_LABEL: Record<RootCauseCategory, string> = { PEOPLE: 'Con người (thao tác, huấn luyện)', PROCESS: 'Quy trình', EQUIPMENT: 'Thiết bị, dụng cụ', ENVIRONMENT: 'Môi trường làm việc', MATERIAL: 'Vật liệu, hoá chất' };

export const INCIDENT_STATUSES = ['OPEN', 'INVESTIGATING', 'ACTIONS', 'CLOSED'] as const;
export type IncidentStatus = (typeof INCIDENT_STATUSES)[number];
export const INCIDENT_STATUS_LABEL: Record<IncidentStatus, string> = { OPEN: 'Mới báo', INVESTIGATING: 'Đang điều tra', ACTIONS: 'Đang khắc phục', CLOSED: 'Đã đóng' };

export const INCIDENT_DUTIES = ['FIRST_AID', 'MEDICAL_COSTS', 'SALARY_DURING_TREATMENT', 'INVESTIGATION_MINUTES', 'AUTHORITY_NOTIFIED', 'SI_CLAIM', 'COMPENSATION'] as const;
export type IncidentDuty = (typeof INCIDENT_DUTIES)[number];
export const INCIDENT_DUTY_LABEL: Record<IncidentDuty, string> = {
  FIRST_AID: 'Sơ cứu, cấp cứu kịp thời',
  MEDICAL_COSTS: 'Thanh toán chi phí y tế (phần bảo hiểm y tế không trả)',
  SALARY_DURING_TREATMENT: 'Trả đủ lương những ngày nghỉ điều trị',
  INVESTIGATION_MINUTES: 'Biên bản điều tra của đoàn điều tra cơ sở',
  AUTHORITY_NOTIFIED: 'Khai báo ngay với thanh tra lao động cấp tỉnh và công an',
  SI_CLAIM: 'Hồ sơ hưởng chế độ tai nạn lao động với BHXH',
  COMPENSATION: 'Bồi thường / trợ cấp cho người bị nạn',
};
/**
 * Việc bắt buộc theo mức độ (nhắc việc theo Luật ATVSLĐ 2015 và Nghị định 39/2016, đối chiếu quy định hiện hành):
 * mọi tai nạn: sơ cứu, chi phí y tế; nghỉ điều trị: trả lương; nhẹ / nặng: biên bản điều tra cơ sở;
 * chết người hoặc nặng từ 2 người: khai báo ngay; nặng / chết người: hồ sơ BHXH và bồi thường / trợ cấp.
 */
export function requiredDuties(i: { kind: string; severity: string | null; injuredCount: number; daysLost: number }): IncidentDuty[] {
  if (!isHarm(i.kind)) return [];
  const out: IncidentDuty[] = ['FIRST_AID', 'MEDICAL_COSTS'];
  if (i.daysLost > 0) out.push('SALARY_DURING_TREATMENT');
  if (i.severity !== 'FATAL') out.push('INVESTIGATION_MINUTES');
  if (i.severity === 'FATAL' || (i.severity === 'SERIOUS' && i.injuredCount >= 2)) out.push('AUTHORITY_NOTIFIED');
  if (i.severity === 'SERIOUS' || i.severity === 'FATAL') out.push('SI_CLAIM', 'COMPENSATION');
  return out;
}

export interface IncidentForClose {
  kind: string; severity: string | null; injuredCount: number; daysLost: number;
  rootCause: string | null; rootCauseCategory: string | null; noActionReason: string | null;
  checklist: Record<string, { doneAt?: string | null } | undefined>;
  actions: readonly { status: string }[];
}
/** Lý do chưa đóng được sổ sự cố (rỗng = đóng được) */
export function closeBlockers(i: IncidentForClose): string[] {
  const out: string[] = [];
  if (!i.rootCause || i.rootCause.trim().length < 20 || !i.rootCauseCategory) out.push('Chưa ghi nguyên nhân gốc (tối thiểu 20 ký tự) và nhóm nguyên nhân');
  if (isHarm(i.kind) && !i.actions.length) out.push('Tai nạn lao động cần ít nhất một hành động khắc phục / phòng ngừa');
  if (!isHarm(i.kind) && !i.actions.length && (!i.noActionReason || i.noActionReason.trim().length < 20)) out.push('Thêm hành động khắc phục hoặc ghi lý do không cần hành động (tối thiểu 20 ký tự)');
  const open = i.actions.filter((a) => a.status !== 'VERIFIED').length;
  if (open) out.push(`${open} hành động chưa được người khác xác nhận hoàn thành`);
  const missing = requiredDuties(i).filter((k) => !i.checklist[k]?.doneAt);
  if (missing.length) out.push(`Chưa xong: ${missing.map((k) => INCIDENT_DUTY_LABEL[k]).join('; ')}`);
  return out;
}

/** Tần suất tai nạn mất ngày công trên 1.000.000 giờ làm (LTIFR); null khi chưa có giờ công */
export const ltifr = (lostTimeInjuries: number, hoursWorked: number) => (hoursWorked > 0 ? Math.round((lostTimeInjuries * 1_000_000 * 100) / hoursWorked) / 100 : null);
/** Kỳ báo cáo thống kê tai nạn lao động: 6 tháng đầu năm và cả năm */
export function statutoryPeriod(year: number, half: 'H1' | 'FY'): { from: IsoDate; to: IsoDate; dueOn: IsoDate } {
  return half === 'H1' ? { from: `${year}-01-01`, to: `${year}-06-30`, dueOn: `${year}-07-05` } : { from: `${year}-01-01`, to: `${year}-12-31`, dueOn: `${year + 1}-01-10` };
}
export const daysUntil = (from: IsoDate, to: IsoDate) => daysBetween(from, to);
