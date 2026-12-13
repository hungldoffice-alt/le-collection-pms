import type { IsoDate } from './business-date';

/**
 * Phase 155: vòng đời hợp đồng điện tử ký số từ xa (Remote CA, theo Luật Giao dịch điện tử 2023 và NĐ 23/2025 về chữ ký số).
 * Nháp → chờ đối tác ký → chờ ký số nội bộ → đã ký đủ → hết hạn (hoặc huỷ trước khi ký đủ).
 * Mỗi bước lưu SHA-256 của tệp PDF, số chữ ký số đọc được trong PDF, người ký, nhà cung cấp chữ ký số và giờ ký.
 * Hạn mức tín dụng và hợp đồng giá B2B chỉ có hiệu lực khi hợp đồng gốc đã ký đủ và còn hạn.
 */
export const ECONTRACT_STATES = ['DRAFT', 'PENDING_COUNTERPARTY_SIGN', 'PENDING_INTERNAL_CA_SIGN', 'FULLY_SIGNED', 'EXPIRED', 'VOID'] as const;
export type EContractState = (typeof ECONTRACT_STATES)[number];
export const ECONTRACT_STATE_LABEL: Record<EContractState, string> = {
  DRAFT: 'Nháp',
  PENDING_COUNTERPARTY_SIGN: 'Chờ đối tác ký',
  PENDING_INTERNAL_CA_SIGN: 'Chờ ký số nội bộ',
  FULLY_SIGNED: 'Đã ký đủ, có hiệu lực',
  EXPIRED: 'Hết hạn',
  VOID: 'Đã huỷ',
};
export const ECONTRACT_KINDS = ['AGENCY_RATE', 'CORPORATE_CREDIT', 'VENDOR'] as const;
export type EContractKind = (typeof ECONTRACT_KINDS)[number];
export const ECONTRACT_KIND_LABEL: Record<EContractKind, string> = {
  AGENCY_RATE: 'Hợp đồng giá đại lý / doanh nghiệp',
  CORPORATE_CREDIT: 'Hợp đồng tín dụng (hạn mức công nợ)',
  VENDOR: 'Hợp đồng nhà cung cấp',
};
export const CA_PROVIDERS = ['VNPT_CA', 'VIETTEL_CA', 'FPT_CA', 'BKAV_CA', 'MISA_ESIGN', 'EFY_CA', 'NEWTEL_CA', 'OTHER'] as const;
export const CA_PROVIDER_LABEL: Record<(typeof CA_PROVIDERS)[number], string> = {
  VNPT_CA: 'VNPT-CA (SmartCA)',
  VIETTEL_CA: 'Viettel-CA (MySign)',
  FPT_CA: 'FPT-CA',
  BKAV_CA: 'BKAV-CA',
  MISA_ESIGN: 'MISA eSign',
  EFY_CA: 'EFY-CA',
  NEWTEL_CA: 'NewTel-CA',
  OTHER: 'Nhà cung cấp khác',
};

export type EContractAction = 'SEND' | 'COUNTERPARTY_SIGNED' | 'INTERNAL_SIGNED' | 'EXPIRE' | 'VOID';
const NEXT: Record<EContractAction, { from: EContractState[]; to: EContractState }> = {
  SEND: { from: ['DRAFT'], to: 'PENDING_COUNTERPARTY_SIGN' },
  COUNTERPARTY_SIGNED: { from: ['PENDING_COUNTERPARTY_SIGN'], to: 'PENDING_INTERNAL_CA_SIGN' },
  INTERNAL_SIGNED: { from: ['PENDING_INTERNAL_CA_SIGN'], to: 'FULLY_SIGNED' },
  EXPIRE: { from: ['FULLY_SIGNED'], to: 'EXPIRED' },
  VOID: { from: ['DRAFT', 'PENDING_COUNTERPARTY_SIGN', 'PENDING_INTERNAL_CA_SIGN'], to: 'VOID' },
};
/** Trạng thái sau thao tác, hoặc null nếu không được phép ở trạng thái hiện tại */
export function econtractNext(state: EContractState, action: EContractAction): EContractState | null {
  const n = NEXT[action];
  return n.from.includes(state) ? n.to : null;
}

/**
 * Đếm chữ ký số trong PDF (thuần, không kiểm chuỗi chứng thư): mỗi chữ ký PAdES / PKCS#7 có một từ điển /Type /Sig với
 * /ByteRange và /Contents. Dùng để chặn tải nhầm bản chưa ký; xác thực chứng thư do phần mềm của nhà cung cấp CA.
 */
export function pdfSignatureCount(buf: Uint8Array): number {
  const s = latin1(buf);
  if (!s.startsWith('%PDF-')) return -1;
  const re = /\/ByteRange\s*\[\s*\d+\s+\d+\s+\d+\s+\d+\s*\]/g;
  let n = 0;
  while (re.exec(s)) n++;
  return n;
}
/** Giờ ký ghi trong từ điển chữ ký (/M (D:20261213103000+07'00')), lấy giờ muộn nhất; null nếu không có */
export function pdfLatestSigningTime(buf: Uint8Array): Date | null {
  const s = latin1(buf);
  const re = /\/M\s*\(D:(\d{4})(\d{2})(\d{2})(\d{2})(\d{2})(\d{2})?([Z+-])?(\d{2})?'?(\d{2})?'?\)/g;
  let best: Date | null = null;
  let m: RegExpExecArray | null;
  while ((m = re.exec(s))) {
    const [, y, mo, d, h, mi, se, sign, oh, om] = m;
    let t = Date.UTC(+y, +mo - 1, +d, +h, +mi, +(se ?? 0));
    if (sign === '+' || sign === '-') t -= (sign === '+' ? 1 : -1) * ((+(oh ?? 0)) * 60 + +(om ?? 0)) * 60_000;
    const dt = new Date(t);
    if (!Number.isNaN(dt.getTime()) && (!best || dt > best)) best = dt;
  }
  return best;
}
function latin1(buf: Uint8Array): string {
  let out = '';
  for (let i = 0; i < buf.length; i += 0x8000) out += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  return out;
}

/** Bước ký cần ít nhất bao nhiêu chữ ký số trong PDF: đối tác ký ≥ 1, nội bộ ký thêm ≥ 2 */
export const ECONTRACT_MIN_SIGNATURES: Record<'COUNTERPARTY_SIGNED' | 'INTERNAL_SIGNED', number> = { COUNTERPARTY_SIGNED: 1, INTERNAL_SIGNED: 2 };

/** Hợp đồng còn hiệu lực ở ngày kinh doanh này */
export const econtractEffective = (c: { state: string; effectiveFrom: IsoDate; effectiveTo: IsoDate }, today: IsoDate) =>
  c.state === 'FULLY_SIGNED' && c.effectiveFrom <= today && today <= c.effectiveTo;

/** Còn hiệu lực để làm căn cứ (đã ký đủ, chưa qua ngày hết hạn); dùng cho kiểm tra hạn mức, kích hoạt hợp đồng giá */
export const econtractInForce = (c: { state: string; effectiveTo: IsoDate }, today: IsoDate) => c.state === 'FULLY_SIGNED' && today <= c.effectiveTo;

/**
 * Bản ký sau phải là bản ký tiếp (incremental update) của bản trước: chữ ký số PDF giữ nguyên toàn bộ byte của bản trước và
 * nối thêm phần chữ ký mới ở cuối. Bản khác nội dung (in lại, chuyển đổi) sẽ làm hỏng chữ ký trước nên không nhận.
 */
export function pdfIsIncrementalOf(prev: Uint8Array, next: Uint8Array): boolean {
  if (next.length <= prev.length) return false;
  for (let i = 0; i < prev.length; i++) if (prev[i] !== next[i]) return false;
  return true;
}

/**
 * Kiểm tra đổi hạn mức công nợ khi bật kiểm soát hợp đồng điện tử. null = không giới hạn.
 * Giảm hoặc đặt hạn mức lần đầu (từ không giới hạn xuống có hạn mức) luôn được; tăng cần hợp đồng tín dụng đã ký đủ, còn hạn,
 * hạn mức ≥ mức mới; bỏ hạn mức (thành không giới hạn) không làm được.
 */
export function creditLimitChangeCheck(before: bigint | null, after: bigint | null, signedMax: bigint | null): 'OK' | 'UNLIMITED_BLOCKED' | 'NEEDS_SIGNED' | 'ABOVE_SIGNED' {
  if (after === before) return 'OK';
  if (after === null) return 'UNLIMITED_BLOCKED';
  if (before === null || after <= before) return 'OK';
  if (signedMax === null) return 'NEEDS_SIGNED';
  return after <= signedMax ? 'OK' : 'ABOVE_SIGNED';
}
