/**
 * Phase 177: nhân bản thiết lập cơ sở mới từ cơ sở mẫu ("blueprint").
 * Chỉ chép danh mục, quy tắc, mẫu biểu chuẩn hoá; KHÔNG chép sổ sách vận hành (sổ cái, folio, đặt phòng, thanh toán, phiếu kho,
 * tồn kho, công nợ, lương, nhật ký kiểm tra / sự cố). Cơ sở nhận phải đang thiết lập và chưa có sổ sách.
 */
import type { IsoDate } from './business-date';
import { hasOutlets, hasRooms } from './property';

export const BLUEPRINT_GROUPS = ['SALES', 'FNB', 'SPA', 'HR', 'FINANCE', 'QA', 'OPS'] as const;
export type BlueprintGroup = (typeof BLUEPRINT_GROUPS)[number];

export const BLUEPRINT_GROUP_INFO: Record<BlueprintGroup, { label: string; hint: string }> = {
  SALES: { label: 'Kinh doanh', hint: 'nguồn khách, phân khúc, mã giá, dịch vụ đặc biệt' },
  FNB: { label: 'Nhà hàng', hint: 'điểm bán, sơ đồ bàn, thực đơn, định lượng món' },
  SPA: { label: 'Spa', hint: 'dịch vụ, phòng trị liệu' },
  HR: { label: 'Nhân sự', hint: 'ca làm việc' },
  FINANCE: { label: 'Thuế, phí, bút toán mẫu', hint: 'quy tắc thuế theo bộ phận, tỉ trọng phí phục vụ, tỉ lệ tích điểm, bút toán định kỳ mẫu' },
  QA: { label: 'Kiểm định, an toàn, khai trương', hint: 'hạng mục sẵn sàng khai trương, điểm tuần tra có mã QR mới, định mức trực an toàn' },
  OPS: { label: 'Vận hành', hint: 'kho phụ, điểm buồng phòng, mẫu tin nhắn, quy tắc tự động (chép ở trạng thái tắt), loa tự động, chấm công' },
};

/** Tên từng loại mục trong kết quả chép (khoá trả về từ API) */
export const BLUEPRINT_ITEM_LABEL: Record<string, string> = {
  segments: 'Phân khúc', sources: 'Nguồn khách', services: 'Dịch vụ đặc biệt', ratePlans: 'Mã giá',
  outlets: 'Điểm bán', menuItems: 'Món', recipeLines: 'Dòng định lượng món',
  spaServices: 'Dịch vụ spa', spaResources: 'Phòng trị liệu', shifts: 'Ca làm việc',
  taxRules: 'Quy tắc thuế theo bộ phận', scWeights: 'Tỉ trọng phí phục vụ', earnRates: 'Tỉ lệ tích điểm', templates: 'Bút toán định kỳ mẫu',
  readiness: 'Hạng mục sẵn sàng khai trương', checkpoints: 'Điểm tuần tra (mã QR mới)', coverage: 'Định mức trực an toàn',
  warehouses: 'Kho phụ', hkCredits: 'Điểm công buồng phòng', messageTemplates: 'Mẫu tin nhắn', automations: 'Quy tắc tự động (đang tắt)', voiceRules: 'Loa đọc tự động', clockPolicy: 'Chính sách chấm công (chưa có vị trí)',
};

/** Nhóm áp dụng được cho loại cơ sở */
export function blueprintApplies(g: BlueprintGroup, kind: string): boolean {
  if (g === 'SALES') return hasRooms(kind);
  // Spa mới không chép nhà hàng của cơ sở mẫu: quán trong spa (nếu có) thêm riêng
  if (g === 'FNB') return kind !== 'SPA' && hasOutlets(kind);
  return true;
}

export const blueprintGroupsFor = (kind: string, groups: readonly string[]): BlueprintGroup[] =>
  BLUEPRINT_GROUPS.filter((g) => groups.includes(g) && blueprintApplies(g, kind));

/** Sổ sách vận hành không bao giờ chép sang cơ sở mới (hiện cho người dùng và dùng để kiểm cơ sở nhận còn trống) */
export const BLUEPRINT_ISOLATED = [
  'Sổ cái, chứng từ kế toán',
  'Đặt phòng, folio, thanh toán, hoá đơn điện tử',
  'Phiếu nhập xuất, tồn kho, lô hàng',
  'Công nợ phải thu, phải trả, đơn mua',
  'Nhân viên, chấm công, bảng lương',
  'Nhật ký kiểm tra, sự cố, kết quả kiểm định',
  'Hợp đồng phí thương hiệu, hợp đồng chia lợi nhuận',
] as const;

/** Mã cơ sở bỏ tiền tố LE_ (LE_GARDEN -> GARDEN) */
export const propertyShort = (id: string) => id.replace(/^LE_/, '');

/**
 * Đổi mã danh mục duy nhất toàn chuỗi (kho, bút toán mẫu) sang cơ sở mới:
 * GARDEN-BAR -> SUNRISE-BAR; mã không mang tiền tố cơ sở mẫu thì thêm tiền tố cơ sở mới. Cắt theo độ dài tối đa.
 */
export function remapCode(code: string, from: string, to: string, maxLen = 30): string {
  const f = propertyShort(from), t = propertyShort(to);
  const upper = code.toUpperCase();
  const out = upper.startsWith(`${f}-`) || upper.startsWith(`${f}_`) || upper.startsWith(`${f}.`) ? t + upper.slice(f.length) : upper === f ? t : `${t}-${upper}`;
  return out.slice(0, maxLen);
}

/** Dòng bút toán mẫu: dòng gắn cơ sở mẫu chuyển sang cơ sở mới, dòng gắn cơ sở khác hoặc không gắn giữ nguyên */
export function remapTemplateLines<T extends { propertyId?: string | null }>(lines: readonly T[], from: string, to: string): T[] {
  return lines.map((l) => (l.propertyId === from ? { ...l, propertyId: to } : { ...l }));
}

export interface BlueprintTaxRule { department: string; effectiveFrom: IsoDate; retired: boolean }

/**
 * Quy tắc thuế theo bộ phận cần chép: với mỗi bộ phận, quy tắc của cơ sở mẫu sẽ hiệu lực vào ngày mốc (ngày muộn hơn giữa ngày
 * kinh doanh của cơ sở mẫu và ngày kinh doanh đầu tiên của cơ sở mới; gồm cả quy tắc đã hẹn trước mốc) đổi ngày hiệu lực sang ngày
 * đầu tiên của cơ sở mới; quy tắc hẹn sau mốc giữ nguyên ngày. Quy tắc đã ngừng, đã bị thay trước mốc không chép.
 */
export function taxRulesToClone<T extends BlueprintTaxRule>(rules: readonly T[], refDate: IsoDate, newDate: IsoDate): (T & { cloneFrom: IsoDate })[] {
  const out: (T & { cloneFrom: IsoDate })[] = [];
  const byDept = new Map<string, T[]>();
  for (const r of rules) if (!r.retired) byDept.set(r.department, [...(byDept.get(r.department) ?? []), r]);
  for (const list of byDept.values()) {
    const sorted = [...list].sort((a, b) => (a.effectiveFrom < b.effectiveFrom ? -1 : a.effectiveFrom > b.effectiveFrom ? 1 : 0));
    const anchor = refDate > newDate ? refDate : newDate;
    const current = sorted.filter((r) => r.effectiveFrom <= anchor).pop();
    if (current) out.push({ ...current, cloneFrom: newDate });
    for (const r of sorted) if (r.effectiveFrom > anchor) out.push({ ...r, cloneFrom: r.effectiveFrom });
  }
  return out;
}

/** Chính sách chấm công: bỏ mạng, toạ độ, wifi của cơ sở mẫu (nơi khác), tắt chặn cho tới khi khai báo vị trí mới */
export function cloneClockPolicy<T extends { enforce: boolean; allowedCidrs: string[]; allowedBssids: string[]; lat?: unknown; lng?: unknown; radiusM?: number | null }>(p: T): T {
  return { ...p, enforce: false, allowedCidrs: [], allowedBssids: [], lat: null, lng: null, radiusM: null };
}

/** Kết quả chép: số dòng đã chép và số dòng bỏ qua (cơ sở nhận đã có mã đó) theo loại mục (khoá của BLUEPRINT_ITEM_LABEL) */
export interface BlueprintResult { groups: BlueprintGroup[]; copied: Record<string, number>; skipped: Record<string, number> }
