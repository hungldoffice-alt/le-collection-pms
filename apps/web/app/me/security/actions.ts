'use server';
import QRCode from 'qrcode';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { replaceToken } from '../../login/actions';

async function run<T>(fn: () => Promise<T>): Promise<{ error?: string; data?: T }> {
  try {
    const data = await fn();
    revalidatePath('/me/security');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const post = <T,>(path: string, body: unknown = {}) => api<T>(path, { method: 'POST', body: JSON.stringify(body) });

export const mfaSetup = async () => run(async () => {
  const r = await post<{ secret: string; otpauth: string }>('/auth/mfa/setup');
  return { secret: r.secret, qr: await QRCode.toString(r.otpauth, { type: 'svg', margin: 1, errorCorrectionLevel: 'M' }) };
});
export const mfaEnable = async (code: string) => run(async () => {
  const r = await post<{ recoveryCodes: string[]; accessToken: string }>('/auth/mfa/enable', { code });
  await replaceToken(r.accessToken);
  return { recoveryCodes: r.recoveryCodes };
});
export const mfaDisable = async (password: string, code: string) => run(async () => {
  const r = await post<{ accessToken: string }>('/auth/mfa/disable', { password, code });
  await replaceToken(r.accessToken);
  return { ok: true };
});

/** Phase 70: thu hồi một thiết bị của chính mình / đăng xuất mọi thiết bị khác */
export const revokeMySession = async (sid: string, reason: string) => run(() => post(`/auth/me/sessions/${encodeURIComponent(sid)}/revoke`, { reason }));
export const revokeMyOtherSessions = async () => run(() => post('/auth/me/sessions/revoke-others'));
