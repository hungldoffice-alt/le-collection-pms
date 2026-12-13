/**
 * Phase 124: quy tắc tự động theo cơ sở "khi <sự kiện> nếu <điều kiện> thì <hành động duyệt sẵn>".
 * Điều kiện chỉ trên các trường liệt kê sẵn, phép so sánh cố định, không có biểu thức / mã chạy được. Hành động chỉ trong
 * danh sách an toàn: gắn nhãn khách, báo bộ phận, yêu cầu đồ chào mừng không tính tiền, dọn phòng trước. Không hành động nào
 * ghi folio, đổi giá, giảm giá, thu / hoàn tiền: quy tắc không thể vượt ngưỡng duyệt tài chính hay giá sàn.
 */
export const AUTOMATION_TRIGGERS = ['RESERVATION_CREATED', 'RESERVATION_CHECKED_IN', 'RESERVATION_CHECKED_OUT', 'ROOM_STATUS_CHANGED', 'PAYMENT_RECEIVED'] as const;
export type AutomationTriggerCode = (typeof AUTOMATION_TRIGGERS)[number];
export const AUTOMATION_TRIGGER_LABEL: Record<AutomationTriggerCode, string> = {
  RESERVATION_CREATED: 'Có đặt phòng mới',
  RESERVATION_CHECKED_IN: 'Khách nhận phòng',
  RESERVATION_CHECKED_OUT: 'Khách trả phòng',
  ROOM_STATUS_CHANGED: 'Buồng phòng đổi trạng thái phòng',
  PAYMENT_RECEIVED: 'Thu tiền vào folio',
};

export type FieldType = 'number' | 'string' | 'enum' | 'boolean' | 'time' | 'list';
export interface FieldDef { key: string; label: string; type: FieldType; values?: readonly string[] }
export const CONDITION_OPS: Record<FieldType, readonly string[]> = {
  number: ['eq', 'ne', 'gt', 'gte', 'lt', 'lte'],
  string: ['eq', 'ne', 'in', 'contains', 'empty', 'notEmpty'],
  enum: ['eq', 'ne', 'in'],
  boolean: ['eq'],
  time: ['lt', 'lte', 'gt', 'gte', 'empty', 'notEmpty'],
  list: ['contains', 'notContains', 'empty', 'notEmpty'],
};
export const OP_LABEL: Record<string, string> = {
  eq: 'bằng', ne: 'khác', gt: 'lớn hơn', gte: 'từ', lt: 'nhỏ hơn', lte: 'đến', in: 'là một trong', contains: 'có chứa', notContains: 'không chứa', empty: 'để trống', notEmpty: 'có giá trị',
};

const RES_FIELDS: FieldDef[] = [
  { key: 'guestVip', label: 'Hạng khách', type: 'enum', values: ['', 'VIP1', 'VIP2', 'VIP3'] },
  { key: 'guestTags', label: 'Nhãn khách', type: 'list' },
  { key: 'repeatGuest', label: 'Khách quay lại', type: 'boolean' },
  { key: 'nationality', label: 'Quốc tịch (mã 2 chữ)', type: 'string' },
  { key: 'nights', label: 'Số đêm', type: 'number' },
  { key: 'adults', label: 'Người lớn', type: 'number' },
  { key: 'children', label: 'Trẻ em', type: 'number' },
  { key: 'channelKind', label: 'Loại kênh', type: 'enum', values: ['WALK_IN', 'DIRECT', 'WEB', 'AGENT', 'OTA', 'OTHER'] },
  { key: 'channel', label: 'Tên kênh', type: 'string' },
  { key: 'roomTypeCode', label: 'Mã hạng phòng', type: 'string' },
  { key: 'mealPlan', label: 'Bữa ăn', type: 'enum', values: ['RO', 'BB', 'HB', 'FB'] },
  { key: 'roomRevenue', label: 'Tiền phòng cả kỳ (đồng)', type: 'number' },
  { key: 'leadDays', label: 'Đặt trước (ngày)', type: 'number' },
  { key: 'eta', label: 'Giờ đến dự kiến', type: 'time' },
  { key: 'earlyCheckIn', label: 'Xin nhận phòng sớm', type: 'boolean' },
  { key: 'specialRequest', label: 'Yêu cầu đặc biệt', type: 'string' },
];
export const TRIGGER_FIELDS: Record<AutomationTriggerCode, FieldDef[]> = {
  RESERVATION_CREATED: RES_FIELDS,
  RESERVATION_CHECKED_IN: RES_FIELDS,
  RESERVATION_CHECKED_OUT: RES_FIELDS,
  ROOM_STATUS_CHANGED: [
    { key: 'toStatus', label: 'Trạng thái mới', type: 'enum', values: ['DIRTY', 'CLEANING', 'CLEAN', 'INSPECTED', 'OUT_OF_SERVICE'] },
    { key: 'roomTypeCode', label: 'Mã hạng phòng', type: 'string' },
    { key: 'roomNumber', label: 'Số phòng', type: 'string' },
    { key: 'arrivalToday', label: 'Có khách đến hôm nay', type: 'boolean' },
    { key: 'arrivalVip', label: 'Khách đến hôm nay là VIP', type: 'boolean' },
  ],
  PAYMENT_RECEIVED: [
    { key: 'amount', label: 'Số tiền (đồng)', type: 'number' },
    { key: 'method', label: 'Hình thức', type: 'enum', values: ['CASH', 'BANK_TRANSFER', 'CARD', 'EWALLET', 'VIETQR', 'CITY_LEDGER', 'GIFT_VOUCHER', 'LOYALTY'] },
  ],
};

export const AUTOMATION_ACTIONS = ['ADD_GUEST_TAG', 'NOTIFY', 'AMENITY_REQUEST', 'HK_PRIORITY'] as const;
export type AutomationActionCode = (typeof AUTOMATION_ACTIONS)[number];
export const AUTOMATION_ACTION_LABEL: Record<AutomationActionCode, string> = {
  ADD_GUEST_TAG: 'Gắn nhãn hồ sơ khách',
  NOTIFY: 'Báo bộ phận (màn hình, chuông)',
  AMENITY_REQUEST: 'Yêu cầu đồ chào mừng (không tính tiền)',
  HK_PRIORITY: 'Dọn phòng trước (đánh dấu nhận phòng sớm)',
};
const RES_TRIGGERS: AutomationTriggerCode[] = ['RESERVATION_CREATED', 'RESERVATION_CHECKED_IN', 'RESERVATION_CHECKED_OUT'];
export const ACTION_TRIGGERS: Record<AutomationActionCode, AutomationTriggerCode[]> = {
  ADD_GUEST_TAG: RES_TRIGGERS,
  NOTIFY: [...AUTOMATION_TRIGGERS],
  AMENITY_REQUEST: ['RESERVATION_CREATED', 'RESERVATION_CHECKED_IN'],
  HK_PRIORITY: ['RESERVATION_CREATED'],
};
export const NOTIFY_DEPARTMENTS = ['FO', 'HK', 'FNB', 'SPA', 'ENG', 'MG'] as const;
export const NOTIFY_DEPARTMENT_LABEL: Record<(typeof NOTIFY_DEPARTMENTS)[number], string> = { FO: 'Lễ tân', HK: 'Buồng phòng', FNB: 'Nhà hàng, bếp', SPA: 'Spa', ENG: 'Kỹ thuật', MG: 'Quản lý' };

/** Gói đồ chào mừng duyệt sẵn: tạo yêu cầu cho bộ phận chuẩn bị, KHÔNG ghi phí vào folio (chi phí đi theo phiếu xuất kho thường) */
export const AMENITY_PACKAGES = [
  { code: 'WELCOME_FRUIT', kind: 'FNB', vi: 'Đĩa trái cây chào mừng' },
  { code: 'WELCOME_DRINK', kind: 'FNB', vi: 'Nước chào mừng' },
  { code: 'BIRTHDAY_CAKE', kind: 'FNB', vi: 'Bánh sinh nhật nhỏ' },
  { code: 'FLOWERS', kind: 'HOUSEKEEPING', vi: 'Hoa tươi trong phòng' },
  { code: 'HONEYMOON_SETUP', kind: 'HOUSEKEEPING', vi: 'Trang trí giường tuần trăng mật' },
  { code: 'KIDS_AMENITY', kind: 'HOUSEKEEPING', vi: 'Bộ đồ dùng trẻ em' },
  { code: 'TURNDOWN', kind: 'HOUSEKEEPING', vi: 'Chuẩn bị giường buổi tối' },
] as const;
export type AmenityCode = (typeof AMENITY_PACKAGES)[number]['code'];

/** Biến dùng được trong nội dung báo bộ phận */
export const MESSAGE_PLACEHOLDERS = ['code', 'guest', 'room', 'roomTypeCode', 'eta', 'nights', 'toStatus', 'amount'] as const;

export interface RuleCondition { field: string; op: string; value?: unknown }
export interface RuleAction { kind: string; params?: Record<string, unknown> }
export interface RuleDef { trigger: string; match?: string; conditions: RuleCondition[]; actions: RuleAction[] }
export type Facts = Record<string, string | number | boolean | string[] | null | undefined>;

const TAG_RE = /^[\p{L}\p{N}][\p{L}\p{N} _-]{1,29}$/u;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const PARAMS: Record<AutomationActionCode, string[]> = { ADD_GUEST_TAG: ['tag'], NOTIFY: ['department', 'message', 'urgent'], AMENITY_REQUEST: ['amenity', 'note'], HK_PRIORITY: [] };

/** Kiểm quy tắc trước khi lưu: sự kiện, trường, phép so sánh, kiểu giá trị, hành động và tham số đúng danh sách. Trả danh sách lỗi. */
export function validateRuleDef(def: RuleDef): string[] {
  const err: string[] = [];
  const trig = def.trigger as AutomationTriggerCode;
  if (!AUTOMATION_TRIGGERS.includes(trig)) return [`Sự kiện không hợp lệ: ${def.trigger}`];
  if (def.match !== undefined && def.match !== 'ALL' && def.match !== 'ANY') err.push('Chọn "mọi điều kiện" hoặc "một trong các điều kiện"');
  if (!Array.isArray(def.conditions) || def.conditions.length > 10) err.push('Tối đa 10 điều kiện');
  const fields = new Map(TRIGGER_FIELDS[trig].map((f) => [f.key, f]));
  (def.conditions ?? []).forEach((c, i) => {
    const n = `Điều kiện ${i + 1}`;
    const f = fields.get(c?.field);
    if (!f) return void err.push(`${n}: trường "${c?.field}" không dùng được với sự kiện này`);
    if (!CONDITION_OPS[f.type].includes(c.op)) return void err.push(`${n}: phép "${c.op}" không dùng cho ${f.label}`);
    if (c.op === 'empty' || c.op === 'notEmpty') return;
    const v = c.value;
    if (f.type === 'number' && !(typeof v === 'number' && Number.isFinite(v) && Math.abs(v) <= 1e12)) err.push(`${n}: ${f.label} cần một số`);
    if (f.type === 'boolean' && typeof v !== 'boolean') err.push(`${n}: ${f.label} cần đúng / sai`);
    if (f.type === 'time' && !(typeof v === 'string' && HHMM.test(v))) err.push(`${n}: ${f.label} dạng HH:MM`);
    if (f.type === 'list' && !(typeof v === 'string' && v.length >= 1 && v.length <= 30)) err.push(`${n}: ${f.label} cần một nhãn (tối đa 30 ký tự)`);
    if (f.type === 'string' || f.type === 'enum') {
      const arr = c.op === 'in' ? v : [v];
      if (!Array.isArray(arr) || !arr.length || arr.length > 20 || arr.some((x) => typeof x !== 'string' || x.length > 80)) err.push(`${n}: ${f.label} cần ${c.op === 'in' ? 'danh sách giá trị (tối đa 20)' : 'một giá trị'}`);
      else if (f.type === 'enum' && arr.some((x) => !f.values!.includes(x as string))) err.push(`${n}: giá trị của ${f.label} phải là một trong ${f.values!.filter(Boolean).join(', ')}`);
    }
  });
  if (!Array.isArray(def.actions) || def.actions.length < 1 || def.actions.length > 5) err.push('Cần 1 đến 5 hành động');
  (def.actions ?? []).forEach((a, i) => {
    const n = `Hành động ${i + 1}`;
    const k = a?.kind as AutomationActionCode;
    if (!AUTOMATION_ACTIONS.includes(k)) return void err.push(`${n}: "${a?.kind}" không nằm trong danh sách hành động duyệt sẵn (không có hành động về tiền, giá)`);
    if (!ACTION_TRIGGERS[k].includes(trig)) return void err.push(`${n}: ${AUTOMATION_ACTION_LABEL[k]} không dùng với sự kiện "${AUTOMATION_TRIGGER_LABEL[trig]}"`);
    const p = a.params ?? {};
    const extra = Object.keys(p).filter((x) => !PARAMS[k].includes(x));
    if (extra.length) err.push(`${n}: tham số không cho phép: ${extra.join(', ')}`);
    if (k === 'ADD_GUEST_TAG' && !(typeof p.tag === 'string' && TAG_RE.test(p.tag))) err.push(`${n}: nhãn 2–30 ký tự chữ / số`);
    if (k === 'NOTIFY') {
      if (!NOTIFY_DEPARTMENTS.includes(p.department as (typeof NOTIFY_DEPARTMENTS)[number])) err.push(`${n}: chọn bộ phận nhận`);
      if (!(typeof p.message === 'string' && p.message.trim().length >= 5 && p.message.length <= 200)) err.push(`${n}: nội dung 5–200 ký tự`);
      else {
        const bad = [...p.message.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).filter((x) => !(MESSAGE_PLACEHOLDERS as readonly string[]).includes(x));
        if (bad.length) err.push(`${n}: biến không có: ${bad.map((b) => `{${b}}`).join(', ')}`);
      }
      if (p.urgent !== undefined && typeof p.urgent !== 'boolean') err.push(`${n}: "khẩn" là đúng / sai`);
    }
    if (k === 'AMENITY_REQUEST') {
      if (!AMENITY_PACKAGES.some((x) => x.code === p.amenity)) err.push(`${n}: chọn đồ chào mừng trong danh sách duyệt sẵn`);
      if (p.note !== undefined && !(typeof p.note === 'string' && p.note.length <= 200)) err.push(`${n}: ghi chú tối đa 200 ký tự`);
    }
  });
  return err;
}

const norm = (x: unknown) => (typeof x === 'string' ? x.trim().toLowerCase() : x);
function test(c: RuleCondition, f: FieldDef | undefined, facts: Facts): boolean {
  if (!f) return false;
  const v = facts[c.field];
  const isEmpty = v === null || v === undefined || v === '' || (Array.isArray(v) && v.length === 0);
  if (c.op === 'empty') return isEmpty;
  if (c.op === 'notEmpty') return !isEmpty;
  if (f.type === 'list') {
    const list = (Array.isArray(v) ? v : []).map((x) => norm(x));
    const has = list.includes(norm(c.value));
    return c.op === 'contains' ? has : c.op === 'notContains' ? !has : false;
  }
  if (isEmpty && f.type !== 'enum') return false;
  if (f.type === 'number') {
    const a = Number(v);
    const b = Number(c.value);
    return c.op === 'eq' ? a === b : c.op === 'ne' ? a !== b : c.op === 'gt' ? a > b : c.op === 'gte' ? a >= b : c.op === 'lt' ? a < b : c.op === 'lte' ? a <= b : false;
  }
  if (f.type === 'time') {
    const a = String(v);
    const b = String(c.value);
    return c.op === 'lt' ? a < b : c.op === 'lte' ? a <= b : c.op === 'gt' ? a > b : c.op === 'gte' ? a >= b : false;
  }
  if (f.type === 'boolean') return c.op === 'eq' && !!v === c.value;
  const a = norm(v ?? '');
  if (c.op === 'eq') return a === norm(c.value);
  if (c.op === 'ne') return a !== norm(c.value);
  if (c.op === 'in') return Array.isArray(c.value) && c.value.map(norm).includes(a);
  if (c.op === 'contains') return typeof a === 'string' && a.includes(String(norm(c.value)));
  return false;
}

/** Quy tắc có khớp sự kiện không (không có điều kiện = luôn khớp). Hàm thuần: cùng dữ liệu luôn cùng kết quả. */
export function evaluateRule(def: Pick<RuleDef, 'trigger' | 'match' | 'conditions'>, facts: Facts): boolean {
  const fields = new Map((TRIGGER_FIELDS[def.trigger as AutomationTriggerCode] ?? []).map((f) => [f.key, f]));
  const conds = def.conditions ?? [];
  if (!conds.length) return true;
  const r = conds.map((c) => test(c, fields.get(c.field), facts));
  return def.match === 'ANY' ? r.some(Boolean) : r.every(Boolean);
}

/** Điền biến {code}, {room}… vào nội dung báo; biến không có giá trị để trống */
export function renderAutomationMessage(tpl: string, facts: Facts): string {
  return tpl.replace(/\{(\w+)\}/g, (_, k: string) => ((MESSAGE_PLACEHOLDERS as readonly string[]).includes(k) && facts[k] !== null && facts[k] !== undefined ? String(facts[k]) : '')).replace(/\s{2,}/g, ' ').trim();
}

/** Mô tả quy tắc bằng lời (cho danh sách, nhật ký) */
const lcFirst = (x: string) => x.charAt(0).toLocaleLowerCase('vi') + x.slice(1);
export function describeRule(def: RuleDef): string {
  const trig = def.trigger as AutomationTriggerCode;
  const fields = new Map((TRIGGER_FIELDS[trig] ?? []).map((f) => [f.key, f]));
  const conds = (def.conditions ?? []).map((c) => {
    const f = fields.get(c.field);
    const v = c.op === 'empty' || c.op === 'notEmpty' ? '' : ` ${Array.isArray(c.value) ? c.value.join(', ') : typeof c.value === 'boolean' ? (c.value ? 'có' : 'không') : String(c.value)}`;
    return `${lcFirst(f?.label ?? c.field)} ${OP_LABEL[c.op] ?? c.op}${v}`;
  });
  const acts = (def.actions ?? []).map((a) => AUTOMATION_ACTION_LABEL[a.kind as AutomationActionCode] ?? a.kind);
  return `Khi ${lcFirst(AUTOMATION_TRIGGER_LABEL[trig] ?? def.trigger)}${conds.length ? `, nếu ${conds.join(def.match === 'ANY' ? ' hoặc ' : ' và ')}` : ''}: ${acts.join('; ')}`;
}
