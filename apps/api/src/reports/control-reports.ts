import type { PrismaClient } from '@lc/db';
import { addDays, type IsoDate } from '@lc/shared';
import type { ReportColumn, TableData } from '../common/xlsx';

/**
 * Báo cáo kiểm soát dựng từ nhật ký thao tác (audit_logs), học theo ASTA:
 * - Lịch sử đổi giá: giá theo ngày, giới hạn bán, bảng giá, giá cơ bản hạng phòng.
 * - Sửa / huỷ / hoàn: huỷ đặt phòng, mở lại trả phòng, giảm trừ folio, huỷ thu, hoàn tiền, chuyển folio, huỷ món, huỷ / mở lại bill.
 * - Ghi đè giá và giảm giá: đổi giá phòng của đặt phòng (kèm lý do), giảm giá bill F&B.
 * Chỉ đọc: không ghi gì vào CSDL.
 */
type Db = Pick<PrismaClient, 'auditLog' | 'reservation' | 'folio' | 'folioLine' | 'payment' | 'fnbCheck' | 'fnbCheckItem' | 'ratePlan' | 'roomType'>;
type Row = { id: bigint; at: Date; actor: string | null; action: string; entity: string; entityId: string | null; before: unknown; after: unknown };
type J = Record<string, unknown>;
type Out = Omit<TableData, 'title'>;

export const RATE_ACTIONS = ['revenue.daily_price', 'revenue.restrictions_set', 'revenue.restrictions_clear', 'rate_plan.create', 'rate_plan.update', 'rate_plan.price_add', 'rate_plan.price_delete', 'config.room_type.create', 'config.room_type.update'];
export const VOID_ACTIONS = ['reservation.cancel', 'reservation.reinstate', 'reservation.undo_check_out', 'folio.rebate', 'folio.adjustment', 'folio.payment_reversal', 'folio.refund', 'folio.transfer', 'fnb.item.void', 'fnb.check.void', 'fnb.check.reopen'];
export const OVERRIDE_ACTIONS = ['reservation.set_rate', 'fnb.check.discount'];

export const ACTION_VI: Record<string, string> = {
  'revenue.daily_price': 'Đổi giá theo ngày',
  'revenue.restrictions_set': 'Đặt giới hạn bán',
  'revenue.restrictions_clear': 'Bỏ giới hạn bán',
  'rate_plan.create': 'Tạo bảng giá',
  'rate_plan.update': 'Sửa bảng giá',
  'rate_plan.price_add': 'Thêm giá theo kỳ',
  'rate_plan.price_delete': 'Xoá giá theo kỳ',
  'config.room_type.create': 'Tạo hạng phòng',
  'config.room_type.update': 'Đổi giá cơ bản hạng phòng',
  'reservation.cancel': 'Huỷ đặt phòng',
  'reservation.reinstate': 'Khôi phục đặt phòng',
  'reservation.undo_check_out': 'Mở lại trả phòng',
  'folio.rebate': 'Giảm trừ folio',
  'folio.adjustment': 'Điều chỉnh folio',
  'folio.payment_reversal': 'Huỷ phiếu thu',
  'folio.refund': 'Hoàn tiền',
  'folio.transfer': 'Chuyển folio',
  'fnb.item.void': 'Huỷ món',
  'fnb.check.void': 'Huỷ bill',
  'fnb.check.reopen': 'Mở lại bill đã chốt',
  'reservation.set_rate': 'Ghi đè giá phòng',
  'fnb.check.discount': 'Giảm giá bill',
};

const VN = 7 * 3600_000;
const vnd = (v: unknown) => {
  if (v === null || v === undefined || v === '') return '';
  const n = Number(String(v));
  return Number.isFinite(n) ? n.toLocaleString('vi-VN') : String(v);
};
const big = (v: unknown): bigint | '' => {
  if (v === null || v === undefined || v === '') return '';
  try { return BigInt(String(v)); } catch { return ''; }
};
const dmy = (s: unknown) => (typeof s === 'string' && /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10).split('-').reverse().join('/') : String(s ?? ''));
const span = (a: unknown, b: unknown) => (a === b || !b ? dmy(a) : `${dmy(a)}–${dmy(b)}`);
const obj = (v: unknown): J => (v && typeof v === 'object' && !Array.isArray(v) ? (v as J) : {});
/** Giờ Việt Nam dạng dd/mm/yyyy hh:mm */
export const vnTime = (d: Date) => {
  const s = new Date(d.getTime() + VN).toISOString();
  return `${dmy(s)} ${s.slice(11, 16)}`;
};
const PLAN_FIELD: Record<string, string> = { name: 'Tên', mealPlan: 'Bữa ăn', refundable: 'Hoàn huỷ', isActive: 'Đang bán', cancelFreeDays: 'Huỷ miễn phí trước (ngày)', cancelFeeNights: 'Phí huỷ (đêm)', noShowFeeNights: 'Phí không đến (đêm)' };
const show = (v: unknown) => (v === true ? 'có' : v === false ? 'không' : v === null || v === undefined ? '–' : String(v));
const WEEKDAY = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

async function logs(db: Db, pid: string, from: IsoDate, to: IsoDate, actions: string[]): Promise<Row[]> {
  const gte = new Date(Date.parse(from + 'T00:00:00Z') - VN);
  const lt = new Date(Date.parse(addDays(to, 1) + 'T00:00:00Z') - VN);
  return db.auditLog.findMany({
    where: { propertyId: pid, action: { in: actions }, at: { gte, lt } },
    orderBy: { at: 'asc' },
    take: 5000,
    select: { id: true, at: true, actor: true, action: true, entity: true, entityId: true, before: true, after: true },
  });
}

const uuid = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f-]{36}$/i.test(s);

/** Đổi entityId thành mã dễ đọc: mã đặt phòng, số bill, mã bảng giá… */
async function refs(db: Db, rows: Row[]) {
  const ids = (entity: string) => [...new Set(rows.filter((r) => r.entity === entity && uuid(r.entityId)).map((r) => r.entityId!))];
  const [res, folios, lines, pays, checks, items, plans, types] = await Promise.all([
    db.reservation.findMany({ where: { id: { in: ids('reservation') } }, select: { id: true, code: true, guest: { select: { fullName: true } } } }),
    db.folio.findMany({ where: { id: { in: ids('folio') } }, select: { id: true, label: true, reservation: { select: { code: true, guest: { select: { fullName: true } } } } } }),
    db.folioLine.findMany({ where: { id: { in: ids('folio_line') } }, select: { id: true, description: true, folio: { select: { label: true, reservation: { select: { code: true, guest: { select: { fullName: true } } } } } } } }),
    db.payment.findMany({ where: { id: { in: ids('payment') } }, select: { id: true, method: true, folio: { select: { label: true, reservation: { select: { code: true, guest: { select: { fullName: true } } } } } } } }),
    db.fnbCheck.findMany({ where: { id: { in: ids('fnb_check') } }, select: { id: true, number: true } }),
    db.fnbCheckItem.findMany({ where: { id: { in: ids('fnb_check_item') } }, select: { id: true, check: { select: { number: true } } } }),
    db.ratePlan.findMany({ where: { id: { in: ids('rate_plan') } }, select: { id: true, code: true, name: true } }),
    db.roomType.findMany({ where: { id: { in: ids('room_type') } }, select: { id: true, code: true } }),
  ]);
  const m = new Map<string, { ref: string; who: string }>();
  for (const r of res) m.set(r.id, { ref: r.code, who: r.guest.fullName });
  type F = { label: string; reservation: { code: string; guest: { fullName: string } } | null };
  const fol = (f: F) => ({ ref: f.reservation ? f.reservation.code : `Folio ${f.label}`, who: f.reservation?.guest.fullName ?? f.label });
  for (const f of folios) m.set(f.id, fol(f));
  for (const l of lines) m.set(l.id, { ...fol(l.folio), who: `${fol(l.folio).who} · ${l.description}` });
  for (const p of pays) m.set(p.id, fol(p.folio));
  for (const c of checks) m.set(c.id, { ref: c.number, who: '' });
  for (const i of items) m.set(i.id, { ref: i.check.number, who: '' });
  for (const p of plans) m.set(p.id, { ref: p.code, who: p.name });
  for (const t of types) m.set(t.id, { ref: t.code, who: '' });
  return (r: Row) => (r.entityId && m.get(r.entityId)) || { ref: r.entityId && !uuid(r.entityId) ? r.entityId : '', who: '' };
}

const BASE: ReportColumn[] = [
  { key: 'at', label: 'Thời điểm' },
  { key: 'user', label: 'Người làm' },
  { key: 'action', label: 'Thao tác' },
];

function bySummary(rows: { action: string; user: string }[]) {
  if (!rows.length) return 'Không có thao tác nào trong kỳ';
  const users = new Set(rows.map((r) => r.user)).size;
  return `${rows.length} thao tác, ${users} người`;
}

// ---------------------------------------------------------------- lịch sử đổi giá

function rateDetail(r: Row): { target: string; detail: string } {
  const a = obj(r.after);
  const b = r.before;
  switch (r.action) {
    case 'revenue.daily_price': {
      const old = Array.isArray(b) ? b.map((x) => obj(x)).map((x) => `${vnd(x.price)} (${span(x.from, x.to)})`).join('; ') : '';
      return { target: String(a.roomType ?? ''), detail: `${span(a.from, a.to)}: ${old ? `${old} → ` : ''}${vnd(a.price)}` };
    }
    case 'revenue.restrictions_set':
    case 'revenue.restrictions_clear': {
      const parts: string[] = [];
      if (a.minStay != null) parts.push(`ở tối thiểu ${a.minStay} đêm`);
      if (a.maxStay != null) parts.push(`tối đa ${a.maxStay} đêm`);
      if (a.cta) parts.push('không nhận khách đến (CTA)');
      if (a.ctd) parts.push('không cho khách đi (CTD)');
      if (a.closed) parts.push('đóng bán');
      const wd = Array.isArray(a.weekdays) && a.weekdays.length ? ` · ${a.weekdays.map((d) => WEEKDAY[Number(d)] ?? d).join(', ')}` : '';
      return { target: Array.isArray(a.roomTypes) ? a.roomTypes.join(', ') : '', detail: `${span(a.from, a.to)}${wd}${parts.length ? `: ${parts.join(', ')}` : r.action.endsWith('clear') ? ': bỏ hết giới hạn' : ''}` };
    }
    case 'rate_plan.price_add':
      return { target: String(a.roomType ?? ''), detail: `${span(a.from ?? a.fromDate, a.to ?? a.toDate)}: ${vnd(a.price)}` };
    case 'rate_plan.price_delete': {
      const x = obj(b);
      return { target: '', detail: `Xoá ${span(x.fromDate, x.toDate)}: ${vnd(x.price)}` };
    }
    case 'rate_plan.create':
    case 'rate_plan.update': {
      const x = obj(b);
      const changed = Object.entries(PLAN_FIELD)
        .filter(([k]) => k in a && JSON.stringify(a[k]) !== JSON.stringify(x[k]))
        .map(([k, l]) => (r.action === 'rate_plan.create' ? `${l}: ${show(a[k])}` : `${l}: ${show(x[k])} → ${show(a[k])}`));
      return { target: '', detail: changed.join('; ') };
    }
    case 'config.room_type.create':
      return { target: String(a.code ?? ''), detail: `Giá cơ bản ${vnd(a.baseRate)}` };
    case 'config.room_type.update': {
      const x = obj(b);
      const parts: string[] = [];
      if (String(x.baseRate) !== String(a.baseRate)) parts.push(`Giá cơ bản ${vnd(x.baseRate)} → ${vnd(a.baseRate)}`);
      if (String(x.extraBedRate) !== String(a.extraBedRate)) parts.push(`Giường phụ ${vnd(x.extraBedRate)} → ${vnd(a.extraBedRate)}`);
      return { target: '', detail: parts.join('; ') };
    }
    default:
      return { target: '', detail: '' };
  }
}

export async function rateHistory(db: Db, pid: string, from: IsoDate, to: IsoDate): Promise<Out> {
  const rs = await logs(db, pid, from, to, RATE_ACTIONS);
  const ref = await refs(db, rs);
  const rows = rs
    .map((r) => {
      const d = rateDetail(r);
      const x = ref(r);
      return { at: vnTime(r.at), user: r.actor ?? '', action: ACTION_VI[r.action] ?? r.action, plan: r.entity === 'rate_plan' ? x.ref : '', target: d.target || (r.entity === 'room_type' ? x.ref : ''), detail: d.detail };
    })
    // sửa hạng phòng mà không đổi giá thì không phải lịch sử giá
    .filter((r, i) => !(rs[i].action === 'config.room_type.update' && !r.detail));
  return {
    subtitle: bySummary(rows),
    columns: [...BASE, { key: 'plan', label: 'Bảng giá' }, { key: 'target', label: 'Hạng phòng' }, { key: 'detail', label: 'Thay đổi' }],
    rows: rows.reverse(),
    totals: null,
  };
}

// ---------------------------------------------------------------- sửa / huỷ / hoàn

function voidDetail(r: Row): { amount: bigint | ''; detail: string; reason: string } {
  const a = obj(r.after);
  const b = obj(r.before);
  const reason = String(a.reason ?? b.reason ?? '');
  switch (r.action) {
    case 'reservation.cancel':
      return { amount: big(a.fee), detail: [a.cancelNo ? `Số huỷ ${a.cancelNo}` : '', a.freedNights ? `trả ${a.freedNights} đêm phòng` : '', a.fee ? `thu phí huỷ ${vnd(a.fee)}` : ''].filter(Boolean).join(', '), reason };
    case 'reservation.reinstate':
      return { amount: '', detail: `Từ "${b.status ?? ''}" về "${a.status ?? ''}"`, reason: '' };
    case 'reservation.undo_check_out':
      return { amount: '', detail: a.reheldNights ? `giữ lại ${a.reheldNights} đêm phòng` : '', reason };
    case 'folio.rebate':
    case 'folio.adjustment':
      return { amount: big(a.gross), detail: `Dòng gốc ${vnd(b.gross)}`, reason };
    case 'folio.payment_reversal':
    case 'folio.refund':
      return { amount: big(a.amount), detail: [a.method, a.reference].filter(Boolean).join(' · '), reason: '' };
    case 'folio.transfer':
      return { amount: '', detail: `${Array.isArray(a.lineIds) ? a.lineIds.length : 0} dòng, ${Array.isArray(a.paymentIds) ? a.paymentIds.length : 0} phiếu thu`, reason };
    case 'fnb.item.void':
      return { amount: '', detail: `${b.quantity ?? ''} × ${b.name ?? ''}${b.sent ? ' (đã gửi bếp)' : ''}`, reason };
    case 'fnb.check.void':
      return { amount: '', detail: '', reason };
    case 'fnb.check.reopen':
      return { amount: '', detail: [b.settlement ? `đã chốt ${b.settlement}` : '', a.reversed ? 'đảo bút toán folio' : '', a.refunded ? 'hoàn tiền' : ''].filter(Boolean).join(', '), reason };
    default:
      return { amount: '', detail: '', reason };
  }
}

export async function controlVoids(db: Db, pid: string, from: IsoDate, to: IsoDate): Promise<Out> {
  const rs = await logs(db, pid, from, to, VOID_ACTIONS);
  const ref = await refs(db, rs);
  const rows = rs.map((r) => {
    const d = voidDetail(r);
    const x = ref(r);
    return { at: vnTime(r.at), user: r.actor ?? '', action: ACTION_VI[r.action] ?? r.action, ref: x.ref, who: x.who, amount: d.amount, detail: d.detail, reason: d.reason };
  });
  return {
    subtitle: bySummary(rows),
    columns: [...BASE, { key: 'ref', label: 'Đặt phòng / bill' }, { key: 'who', label: 'Khách / nội dung' }, { key: 'amount', label: 'Số tiền', type: 'money' }, { key: 'detail', label: 'Chi tiết' }, { key: 'reason', label: 'Lý do' }],
    rows: rows.reverse(),
    totals: rows.length ? { at: 'Tổng', amount: rows.reduce((s, r) => s + (r.amount === '' ? 0n : r.amount), 0n) } : null,
  };
}

// ---------------------------------------------------------------- ghi đè giá, giảm giá

export async function controlOverrides(db: Db, pid: string, from: IsoDate, to: IsoDate): Promise<Out> {
  const rs = await logs(db, pid, from, to, OVERRIDE_ACTIONS);
  const ref = await refs(db, rs);
  const rows = rs.map((r) => {
    const a = obj(r.after);
    const b = obj(r.before);
    const x = ref(r);
    const base = { at: vnTime(r.at), user: r.actor ?? '', action: ACTION_VI[r.action] ?? r.action, ref: x.ref, who: x.who };
    if (r.action === 'reservation.set_rate') {
      const o = Number(String(b.ratePerNight ?? 0));
      const n = Number(String(a.ratePerNight ?? 0));
      return { ...base, before: vnd(b.ratePerNight), after: vnd(a.ratePerNight), change: o > 0 ? Math.round(((n - o) / o) * 1000) / 10 : null, reason: String(a.reason ?? '') };
    }
    const o = Number(b.discountBp ?? 0) / 100;
    const n = Number(a.discountBp ?? 0) / 100;
    return { ...base, before: `${o}%`, after: `${n}%`, change: -(n - o), reason: String(a.note ?? '') };
  });
  return {
    subtitle: bySummary(rows),
    columns: [...BASE, { key: 'ref', label: 'Đặt phòng / bill' }, { key: 'who', label: 'Khách' }, { key: 'before', label: 'Trước' }, { key: 'after', label: 'Sau' }, { key: 'change', label: 'Thay đổi %', type: 'percent' }, { key: 'reason', label: 'Lý do / ghi chú' }],
    rows: rows.reverse(),
    totals: null,
  };
}
