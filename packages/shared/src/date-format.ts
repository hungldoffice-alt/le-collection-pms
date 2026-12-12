/**
 * Định dạng ngày thống nhất toàn hệ thống: dd/mm/yyyy, có giờ thì dd/mm/yyyy HH:mm (24 giờ, giờ Việt Nam UTC+7), tháng mm/yyyy.
 * Dữ liệu lưu và API vẫn dùng ISO (yyyy-mm-dd); các hàm này chỉ để hiển thị, in, xuất tệp, tin nhắn.
 */
const VN_OFFSET_MS = 7 * 3600_000;
const pad = (n: number) => String(n).padStart(2, '0');
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

type DateLike = string | Date | null | undefined;

/** Ngày giờ Việt Nam của một thời điểm (Date hoặc chuỗi ISO có giờ) */
function vnParts(d: Date) {
  const x = new Date(d.getTime() + VN_OFFSET_MS);
  return { y: x.getUTCFullYear(), m: x.getUTCMonth() + 1, d: x.getUTCDate(), hh: x.getUTCHours(), mi: x.getUTCMinutes() };
}

/** dd/mm/yyyy. Chuỗi yyyy-mm-dd giữ nguyên ngày (không đổi múi giờ); thời điểm thì theo giờ Việt Nam. Rỗng → '' */
export function fmtDate(v: DateLike): string {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'string') {
    const m = DATE_ONLY.exec(v.slice(0, 10));
    if (m && (v.length === 10 || v.slice(10) === 'T00:00:00.000Z' || v.slice(10) === 'T00:00:00Z')) return `${m[3]}/${m[2]}/${m[1]}`;
  }
  const d = typeof v === 'string' ? new Date(v) : v;
  if (Number.isNaN(d.getTime())) return String(v);
  const p = vnParts(d);
  return `${pad(p.d)}/${pad(p.m)}/${p.y}`;
}

/** dd/mm/yyyy HH:mm theo giờ Việt Nam */
export function fmtDateTime(v: DateLike): string {
  if (v === null || v === undefined || v === '') return '';
  const d = typeof v === 'string' ? new Date(v) : v;
  if (Number.isNaN(d.getTime())) return String(v);
  const p = vnParts(d);
  return `${pad(p.d)}/${pad(p.m)}/${p.y} ${pad(p.hh)}:${pad(p.mi)}`;
}

/** HH:mm theo giờ Việt Nam */
export function fmtTime(v: DateLike): string {
  if (v === null || v === undefined || v === '') return '';
  const d = typeof v === 'string' ? new Date(v) : v;
  if (Number.isNaN(d.getTime())) return String(v);
  const p = vnParts(d);
  return `${pad(p.hh)}:${pad(p.mi)}`;
}

/** mm/yyyy từ 'yyyy-mm', 'yyyy-mm-dd' hoặc thời điểm */
export function fmtMonth(v: DateLike): string {
  if (v === null || v === undefined || v === '') return '';
  if (typeof v === 'string' && /^\d{4}-\d{2}(-\d{2})?$/.test(v)) return `${v.slice(5, 7)}/${v.slice(0, 4)}`;
  const s = fmtDate(v);
  return s.slice(3);
}

/** Đổi mọi ngày yyyy-mm-dd trong một câu (thông báo lỗi, mô tả) sang dd/mm/yyyy */
export function dmyText(text: string): string {
  return text.replace(/\b(\d{4})-(\d{2})-(\d{2})\b(?!T)/g, '$3/$2/$1');
}

/**
 * Đọc ngày người dùng gõ: d/m/yyyy, dd/mm/yyyy, dd-mm-yyyy, dd.mm.yyyy, ddmmyyyy, dd/mm/yy (20yy).
 * Trả yyyy-mm-dd, hoặc null nếu không phải ngày có thật (vd 31/02/2026).
 */
export function parseDmy(text: string): string | null {
  const t = text.trim();
  let m = /^(\d{1,2})[/.\-\s](\d{1,2})[/.\-\s](\d{2}|\d{4})$/.exec(t);
  if (!m) {
    const c = /^(\d{2})(\d{2})(\d{4})$/.exec(t);
    if (c) m = c;
  }
  if (!m) return null;
  const d = Number(m[1]);
  const mo = Number(m[2]);
  const y = m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || y < 1900 || y > 2200) return null;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) return null;
  return `${y}-${pad(mo)}-${pad(d)}`;
}
