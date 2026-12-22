'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { tag, withNotice } from '@/lib/notice';

type R<T = unknown> = { error?: string; data?: T };
async function run<T>(fn: () => Promise<T>): Promise<R<T>> {
  try {
    const data = await fn();
    revalidatePath('/winback');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const p = (pid: string) => `/properties/${pid}`;
export const saveWinback = async (pid: string, body: { enabled: boolean; promotionId: string | null; validDays: number }) => withNotice(run(() => api(`${p(pid)}/winback-settings`, { method: 'PUT', body: JSON.stringify(body) })), () => `Đã ${body.enabled ? `bật mời khách quay lại, mã có hạn ${body.validDays} ngày` : 'tắt mời khách quay lại'}`);
export const runWinback = async (pid: string) => withNotice(run(() => api<{ issued: number; queued: number; skipped: number }>(`${p(pid)}/winback/run`, { method: 'POST', body: '{}' })), (d) => [`Đã phát ${d?.issued ?? 0} mã mời quay lại, xếp gửi ${d?.queued ?? 0} tin`, `Bỏ qua ${d?.skipped ?? 0} tin do thiếu mẫu tin hoặc liên hệ.`]);
export const reopenWinback = async (id: string) => withNotice(run(() => api(`/winback-offers/${id}/reopen`, { method: 'POST', body: '{}' })), (d) => `Đã mở lại lời mời quay lại${tag(d)}`);
