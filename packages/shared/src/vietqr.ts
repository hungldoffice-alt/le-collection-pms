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
export function newPaymentRef(rand: (n: number) => number = (n) => Math.floor(Math.random() * n)): string {
  const A = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
  let s = 'LC';
  for (let i = 0; i < 8; i++) s += A[rand(A.length)];
  return s;
}

/** Tìm mã thanh toán trong nội dung chuyển khoản (ngân hàng có thể chèn tiền tố, đổi hoa thường, thêm dấu cách). */
export function findPaymentRef(content: string): string | null {
  const m = content.toUpperCase().replace(/[^A-Z0-9]/g, ' ').match(new RegExp(PAYMENT_REF_RE.source));
  if (m) return m[0];
  const compact = content.toUpperCase().replace(/[^A-Z0-9]/g, '').match(new RegExp(PAYMENT_REF_RE.source));
  return compact ? compact[0] : null;
}
