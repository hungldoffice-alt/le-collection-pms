import { fmtDate, fmtDateTime, fmtMonth } from './date-format';

/**
 * Ghép câu báo thao tác ("Đã duyệt đề nghị mua hàng PR-0012 · Khăn tắm") từ dữ liệu máy chủ trả về.
 * Mọi hàm nhận kiểu bất kỳ và trả chuỗi rỗng khi không có dữ liệu, để thiếu một trường không làm hỏng câu báo.
 */
type Rec = Record<string, unknown>;
const rec = (v: unknown): Rec => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Rec) : {});
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-/i;
const txt = (v: unknown): string => {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : '';
  return UUID.test(s) ? '' : s;
};

const CODE_KEYS = ['code', 'number', 'docNo', 'orderNo', 'requestNo', 'proposalNo', 'voucherNo', 'invoiceNo', 'contractNo', 'shipmentNo', 'incidentNo', 'batchNo', 'plate', 'username'];
const NAME_KEYS = ['name', 'fullName', 'title', 'label', 'guestName', 'description'];
const pick = (sources: Rec[], keys: string[]) => {
  for (const s of sources) for (const k of keys) { const t = txt(s[k]); if (t) return t; }
  return '';
};

/** " NCC-012 · Công ty ABC" (có dấu cách đầu) lấy từ nguồn đầu tiên có mã / tên; không có thì chuỗi rỗng */
export function noticeTag(...sources: unknown[]): string {
  const rs = sources.map(rec);
  const code = pick(rs, CODE_KEYS);
  const name = pick(rs, NAME_KEYS);
  const s = [code, name === code ? '' : name].filter(Boolean).join(' · ');
  return s ? ` ${s.length > 80 ? `${s.slice(0, 79).trimEnd()}…` : s}` : '';
}

/** " của Nguyễn Văn A" */
export function noticeFor(v: unknown): string {
  const n = pick([rec(v)], ['fullName', 'name', 'username']);
  return n ? ` của ${n}` : '';
}

const SPANS = [['from', 'to'], ['fromDate', 'toDate'], ['startDate', 'endDate'], ['dateFrom', 'dateTo'], ['validFrom', 'validTo'], ['checkIn', 'checkOut'], ['startsAt', 'endsAt'], ['startsOn', 'endsOn']];
/** ", 01/12/2026 đến 05/12/2026" từ các cặp trường ngày thường gặp */
export function noticeSpan(v: unknown): string {
  const r = rec(v);
  for (const [a, b] of SPANS) {
    const from = noticeDay(r[a!]), to = noticeDay(r[b!]);
    if (from) return to && to !== from ? `, ${from} đến ${to}` : `, ${from}`;
  }
  return '';
}

const ISO = /^\d{4}-\d{2}/;
const iso = (v: unknown) => (typeof v === 'string' && ISO.test(v) ? v : '');
export const noticeDay = (v: unknown) => (iso(v) ? fmtDate(iso(v)) : txt(v));
export const noticeTime = (v: unknown) => (iso(v) ? fmtDateTime(iso(v)) : txt(v));
export const noticeMonth = (v: unknown) => (iso(v) ? fmtMonth(iso(v).slice(0, 7)) : txt(v));

const METHOD: Record<string, string> = { CASH: 'tiền mặt', BANK_TRANSFER: 'chuyển khoản', BANK: 'chuyển khoản', CARD: 'thẻ', VIETQR: 'VietQR', EWALLET: 'ví điện tử', CITY_LEDGER: 'công nợ đối tác', GIFT_VOUCHER: 'phiếu quà tặng', LOYALTY: 'điểm thưởng' };
/** Phương thức thanh toán, viết thường để đặt giữa câu */
export const noticeMethod = (m: unknown) => METHOD[txt(m)] ?? txt(m);

const DEPT: Record<string, string> = {
  ROOMS: 'Buồng phòng', FB: 'Nhà hàng, bếp', FNB: 'Nhà hàng, bếp', SPA: 'Spa', MINIBAR: 'Minibar', POM: 'Kỹ thuật, bảo trì', EWW: 'Điện nước', AG: 'Hành chính', SM: 'Kinh doanh', LAUNDRY: 'Giặt là', WATER: 'Xưởng nước',
  FO: 'Lễ tân', HK: 'Buồng phòng', KITCHEN: 'Bếp', ENG: 'Kỹ thuật', SEC: 'Bảo vệ', ADMIN: 'Văn phòng', HR: 'Nhân sự', AC: 'Kế toán', SALES: 'Kinh doanh',
};
export const noticeDept = (d: unknown) => DEPT[txt(d)] ?? txt(d);

/** Bỏ câu phụ trống kiểu "Lý do: " hoặc "Ghi chú: undefined" */
export function noticeDetail(s: string | null | undefined): string | undefined {
  const t = s?.replace(/\s+/g, ' ').trim();
  if (!t || /^[^:]{0,30}: ?(undefined|null)?$/.test(t)) return undefined;
  return t;
}
