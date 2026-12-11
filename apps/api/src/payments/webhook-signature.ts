/**
 * Xác thực chữ ký webhook (cổng thanh toán, ngân hàng). Chỉ chạy phía máy chủ (Node crypto).
 * Dùng chung cho SePay, Casso và cổng sau này.
 */
import { createHmac, timingSafeEqual } from 'crypto';

/** So sánh hai chuỗi trong thời gian không đổi (chống timing attack). Khác độ dài trả false ngay, không ném lỗi. */
export function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a, 'utf8');
  const y = Buffer.from(b, 'utf8');
  if (x.length !== y.length) {
    // vẫn chạy một lần so sánh cùng độ dài để thời gian phản hồi không lộ độ dài chữ ký
    timingSafeEqual(x, x);
    return false;
  }
  return timingSafeEqual(x, y);
}

export interface WebhookSignatureInput {
  secret: string | undefined;
  /** Thân yêu cầu nguyên bản (đúng từng byte đã nhận) */
  payload: string | Buffer;
  /** Chữ ký trong header, dạng hex; chấp nhận tiền tố "sha256=" */
  signature: string | undefined;
  algorithm?: 'sha256' | 'sha512';
  /** Dấu thời gian (giây) trong header: nếu có, chữ ký ký trên "{timestamp}.{payload}" và bị từ chối khi lệch quá toleranceSec */
  timestamp?: string;
  toleranceSec?: number;
  now?: number;
}

/** Kiểm tra HMAC của webhook. Thiếu khoá, thiếu chữ ký, sai chữ ký hoặc quá hạn đều trả false. */
export function verifyWebhookSignature(i: WebhookSignatureInput): boolean {
  if (!i.secret || !i.signature) return false;
  const algo = i.algorithm ?? 'sha256';
  const h = createHmac(algo, i.secret);
  if (i.timestamp !== undefined) {
    const ts = Number(i.timestamp);
    if (!Number.isFinite(ts) || Math.abs((i.now ?? Date.now()) / 1000 - ts) > (i.toleranceSec ?? 300)) return false;
    h.update(`${i.timestamp}.`);
  }
  h.update(i.payload);
  const expect = h.digest('hex');
  const got = i.signature.trim().replace(new RegExp(`^${algo}=`), '').toLowerCase();
  return safeEqual(expect, got);
}
