import { describe, expect, it } from 'vitest';
import { DEMO_ACCOUNTS, stripOutboundEnv } from './demo-mode';

describe('bản demo: bỏ biến dẫn ra ngoài', () => {
  const base = () => ({ SMTP_URL: 'smtp://x', VNPT_URL: 'https://x', ZALO_APP_ID: '1', ALERT_WEBHOOK_URL: 'https://x', HR_ALERT_WEBHOOK_URL: 'https://y', SEPAY_WEBHOOK_API_KEY: 'k', VIETQR_ACCOUNT_NO: '123', VIETQR_BANK_BIN: '970422', AI_API_KEY: 'k', DATABASE_URL: 'postgres://db', JWT_SECRET: 's', EMPTY_WEBHOOK_URL: '' } as Record<string, string | undefined>);
  it('không ở chế độ demo thì giữ nguyên', () => {
    const env = base();
    expect(stripOutboundEnv(env)).toEqual([]);
    expect(env.SMTP_URL).toBe('smtp://x');
  });
  it('DEMO_MODE=1: xoá email, hoá đơn, Zalo, webhook, ngân hàng, AI; giữ CSDL, JWT, mã ngân hàng', () => {
    const env = { ...base(), DEMO_MODE: '1' };
    expect(stripOutboundEnv(env)).toEqual(['AI_API_KEY', 'ALERT_WEBHOOK_URL', 'HR_ALERT_WEBHOOK_URL', 'SEPAY_WEBHOOK_API_KEY', 'SMTP_URL', 'VIETQR_ACCOUNT_NO', 'VNPT_URL', 'ZALO_APP_ID']);
    expect(env.SMTP_URL).toBeUndefined();
    expect(env).toMatchObject({ DATABASE_URL: 'postgres://db', JWT_SECRET: 's', VIETQR_BANK_BIN: '970422' });
  });
  it('tài khoản demo đều bắt đầu bằng demo.', () => {
    expect(DEMO_ACCOUNTS.every((a) => a.username.startsWith('demo.'))).toBe(true);
    expect(new Set(DEMO_ACCOUNTS.map((a) => a.username)).size).toBe(DEMO_ACCOUNTS.length);
  });
});
