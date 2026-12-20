import type { Vnd } from './money';

/**
 * Mã VietQR (chuẩn EMVCo / NAPAS 247) cho chuyển khoản tới số tài khoản. Không gọi dịch vụ ngoài:
 * chuỗi trả về được mọi app ngân hàng Việt Nam quét được.
 */
export const BANK_BINS = { MB: '970422', VCB: '970436', TCB: '970407', BIDV: '970418', ACB: '970416', VPB: '970432' } as const;

const tlv = (id: string, value: string) => {
  if (value.length > 99) throw new RangeError(`Trường ${id} quá dài`);
  return id + value.length.toString().padStart(2, '0') + value;
};

/** CRC-16/CCITT-FALSE: đa thức 0x1021, khởi tạo 0xFFFF. */
export function crc16(s: string): string {
  let crc = 0xffff;
  for (let i0 = 0; i0 < s.length; i0++) {
    const b = s.charCodeAt(i0);
    if (b > 0x7f) throw new RangeError('Chuỗi VietQR chỉ được chứa ký tự ASCII');
    crc ^= b << 8;
    for (let i = 0; i < 8; i++) crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

/** Bỏ dấu và ký tự đặc biệt: nhiều ngân hàng cắt nội dung có dấu. */
export function sanitizeMemo(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .replace(/[^A-Za-z0-9 ]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 50);
}

export function buildVietQr(a: { bankBin: string; accountNo: string; amount?: bigint; memo?: string }): string {
  if (!/^\d{6}$/.test(a.bankBin)) throw new RangeError('BIN ngân hàng phải 6 chữ số');
  if (!/^[0-9A-Za-z]{4,19}$/.test(a.accountNo)) throw new RangeError('Số tài khoản không hợp lệ');
  if (a.amount !== undefined && (a.amount <= 0n || a.amount > 9_999_999_999_999n)) throw new RangeError('Số tiền không hợp lệ');
  const beneficiary = tlv('00', a.bankBin) + tlv('01', a.accountNo);
  const merchant = tlv('00', 'A000000727') + tlv('01', beneficiary) + tlv('02', 'QRIBFTTA');
  let s = tlv('00', '01') + tlv('01', a.amount !== undefined ? '12' : '11') + tlv('38', merchant) + tlv('53', '704');
  if (a.amount !== undefined) s += tlv('54', a.amount.toString());
  s += tlv('58', 'VN');
  const memo = a.memo ? sanitizeMemo(a.memo) : '';
  if (memo) s += tlv('62', tlv('08', memo));
  s += '6304';
  return s + crc16(s);
}

/** Mã thanh toán in vào nội dung chuyển khoản: "LC" + 8 ký tự, không có chữ dễ nhầm (0/O, 1/I). */
export const PAYMENT_REF_RE = /LC[2-9A-HJ-NP-Z]{8}/;
const REF_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const REF_BODY = '[2-9A-HJ-NP-Z]{8}';

/** Tiền tố nội dung chuyển khoản theo tài khoản nhận (20/12/2026): LC + 2-6 chữ, ví dụ LCVCB, LCBIDV. */
export const MEMO_PREFIX_RE = /^LC[A-Z]{2,6}$/;
/** Ngân hàng nhận VietQR đã cấu hình sẵn tiền tố mặc định */
export const BANK_MEMO_PREFIX = { VCB: 'LCVCB', BIDV: 'LCBIDV' } as const;

/**
 * Sinh mã thanh toán. Không truyền tiền tố: "LC" + 8 ký tự (cách cũ, tài khoản trong VIETQR_*).
 * Có tiền tố của tài khoản nhận: "LCVCB" + 8 ký tự, "LCBIDV" + 8 ký tự.
 */
export function newPaymentRef(rand: (n: number) => number = (n) => Math.floor(Math.random() * n), prefix = 'LC'): string {
  if (prefix !== 'LC' && !MEMO_PREFIX_RE.test(prefix)) throw new RangeError(`Tiền tố ${prefix} không hợp lệ`);
  let s = prefix;
  for (let i = 0; i < 8; i++) s += REF_ALPHABET[rand(REF_ALPHABET.length)];
  return s;
}

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * Tìm mã thanh toán trong nội dung chuyển khoản (ngân hàng có thể chèn tiền tố, đổi hoa thường, thêm dấu cách).
 * prefixes: tiền tố của các tài khoản nhận đang dùng (LCVCB, LCBIDV…): thử tiền tố dài trước, cuối cùng mới đến "LC" cũ.
 */
export function findPaymentRef(content: string, prefixes: readonly string[] = []): string | null {
  const known = [...new Set(prefixes.map((p) => p.toUpperCase()).filter((p) => MEMO_PREFIX_RE.test(p)))].sort((a, b) => b.length - a.length);
  const res = [...known.map((p) => new RegExp(`${escapeRe(p)}${REF_BODY}`)), new RegExp(PAYMENT_REF_RE.source)];
  const spaced = content.toUpperCase().replace(/[^A-Z0-9]/g, ' ');
  const compact = content.toUpperCase().replace(/[^A-Z0-9]/g, '');
  for (const re of res) {
    const m = spaced.match(re) ?? compact.match(re);
    if (m) return m[0];
  }
  return null;
}

/** Tiền tố (trong danh sách) mà mã thanh toán bắt đầu bằng; null = mã kiểu cũ "LC" + 8 ký tự */
export function paymentRefPrefix(ref: string, prefixes: readonly string[]): string | null {
  const hit = [...prefixes].sort((a, b) => b.length - a.length).find((p) => ref.startsWith(p) && ref.length === p.length + 8);
  return hit ?? null;
}

export type VietQrMatch = 'MATCHED_FULL' | 'MATCHED_OVERPAID' | 'MATCHED_PARTIAL';
export interface VietQrReconcile {
  status: VietQrMatch;
  /** Tiền thừa ghi có cho khách (số dư âm trên folio) */
  overpaid: Vnd;
  /** Phần còn thiếu, yêu cầu thanh toán giữ trạng thái thu một phần */
  outstanding: Vnd;
}

/**
 * Đối soát số tiền nhận qua VietQR với số tiền yêu cầu (cộng dồn các lần chuyển cho cùng mã).
 * Đủ: MATCHED_FULL. Thừa: MATCHED_OVERPAID, phần thừa thành tiền dư của khách. Thiếu: MATCHED_PARTIAL, giữ phần còn lại.
 */
export function reconcileVietQRPayment(receivedAmount: Vnd, expectedAmount: Vnd): VietQrReconcile {
  if (typeof receivedAmount !== 'bigint' || typeof expectedAmount !== 'bigint') throw new TypeError('Số tiền phải là bigint (VND)');
  if (receivedAmount < 0n || expectedAmount < 0n) throw new RangeError('Số tiền không được âm');
  if (receivedAmount === expectedAmount) return { status: 'MATCHED_FULL', overpaid: 0n, outstanding: 0n };
  if (receivedAmount > expectedAmount) return { status: 'MATCHED_OVERPAID', overpaid: receivedAmount - expectedAmount, outstanding: 0n };
  return { status: 'MATCHED_PARTIAL', overpaid: 0n, outstanding: expectedAmount - receivedAmount };
}
