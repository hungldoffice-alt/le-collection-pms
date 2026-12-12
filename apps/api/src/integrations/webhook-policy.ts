import { createHmac } from 'node:crypto';

/** Số lần thử tối đa trước khi đưa vào hàng chết (DLQ) */
export const webhookMaxAttempts = () => Math.min(Math.max(Number(process.env.WEBHOOK_MAX_ATTEMPTS ?? 8) || 8, 1), 20);

/**
 * Thời gian chờ trước lần thử thứ attempt+1 (attempt = số lần đã thử, từ 1): lũy thừa 2 từ WEBHOOK_RETRY_BASE_MS (mặc định 30 giây),
 * trần 6 giờ, cộng nhiễu tối đa 10% để nhiều bản tin không dồn cùng lúc.
 */
export function backoffMs(attempt: number, base = Number(process.env.WEBHOOK_RETRY_BASE_MS ?? 30_000), cap = 6 * 3600_000, rand = Math.random) {
  const raw = Math.min(base * 2 ** Math.max(attempt - 1, 0), cap);
  return Math.round(raw + raw * 0.1 * rand());
}

/** Chữ ký HMAC-SHA256 trên "{timestamp}.{body}" để đối tác kiểm bản tin thật từ PMS (header X-LC-Signature) */
export function signWebhook(secret: string, timestamp: string, body: string) {
  return 'sha256=' + createHmac('sha256', secret).update(`${timestamp}.${body}`).digest('hex');
}

/** HTTP 2xx là giao thành công; 4xx (trừ 408, 429) là lỗi cố định nhưng vẫn thử lại vì có thể do cấu hình đối tác */
export const delivered = (status: number) => status >= 200 && status < 300;
