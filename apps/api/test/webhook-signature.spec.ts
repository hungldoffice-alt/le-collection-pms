import { createHmac } from 'crypto';
import { safeEqual, verifyWebhookSignature } from '../src/payments/webhook-signature';

describe('verifyWebhookSignature: HMAC so sánh thời gian không đổi', () => {
  const secret = 'test-secret';
  const body = JSON.stringify({ id: 92704, transferAmount: 2_000_000, content: 'LCABCDEFGH' });
  const sign = (ts?: string, b = body) => createHmac('sha256', secret).update(ts ? `${ts}.${b}` : b).digest('hex');
  it('chữ ký đúng, có và không có tiền tố sha256=', () => {
    expect(verifyWebhookSignature({ secret, payload: body, signature: sign() })).toBe(true);
    expect(verifyWebhookSignature({ secret, payload: Buffer.from(body), signature: 'sha256=' + sign() })).toBe(true);
  });
  it('sửa 1 ký tự thân yêu cầu (đổi số tiền) thì từ chối', () => {
    expect(verifyWebhookSignature({ secret, payload: body.replace('2000000', '9000000'), signature: sign() })).toBe(false);
  });
  it('thiếu khoá, thiếu chữ ký, chữ ký sai độ dài: false, không ném lỗi', () => {
    expect(verifyWebhookSignature({ secret: undefined, payload: body, signature: sign() })).toBe(false);
    expect(verifyWebhookSignature({ secret, payload: body, signature: undefined })).toBe(false);
    expect(verifyWebhookSignature({ secret, payload: body, signature: 'abc' })).toBe(false);
  });
  it('có dấu thời gian: đúng hạn chấp nhận, quá 5 phút từ chối (chống phát lại)', () => {
    const now = 1_765_500_000_000;
    const ts = String(now / 1000);
    expect(verifyWebhookSignature({ secret, payload: body, signature: sign(ts), timestamp: ts, now })).toBe(true);
    expect(verifyWebhookSignature({ secret, payload: body, signature: sign(ts), timestamp: ts, now: now + 301_000 })).toBe(false);
  });
  it('safeEqual', () => {
    expect(safeEqual('abc', 'abc')).toBe(true);
    expect(safeEqual('abc', 'abd')).toBe(false);
    expect(safeEqual('abc', 'abcd')).toBe(false);
  });
});

