'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { withNotice } from '@/lib/notice';

async function run<T>(fn: () => Promise<T>): Promise<{ error?: string; data?: T }> {
  try {
    const data = await fn();
    revalidatePath('/admin/integrations');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const post = <T,>(path: string, body: unknown = {}) => api<T>(path, { method: 'POST', body: JSON.stringify(body) });
export const replayOne = async (id: string) => withNotice(run(() => post<{ replayed: number }>(`/integrations/webhooks/${id}/replay`)), () => 'Đã gửi lại webhook');
export const replayDead = async (topic?: string) => withNotice(run(() => post<{ replayed: number }>('/integrations/webhooks/replay', topic ? { topic } : {})), (d) => `Đã gửi lại ${d?.replayed ?? 0} webhook lỗi${topic ? ` loại ${topic}` : ''}`);
export const createKey = async (name: string, username: string) => withNotice(run(() => post<{ key: string }>('/integrations/api-keys', { name, username })), () => [`Đã tạo khoá API "${name}" cho tài khoản ${username}`, 'Chép khoá ngay, khoá chỉ hiện một lần.']);
export const rotateKey = async (id: string, graceHours: number) => withNotice(run(() => post<{ key: string; oldKeyValidUntil: string | null }>(`/integrations/api-keys/${id}/rotate`, { graceHours })), () => [`Đã đổi khoá API, khoá cũ còn dùng được ${graceHours} giờ`, 'Chép khoá mới ngay, khoá chỉ hiện một lần.']);
export const expireOld = async (id: string) => withNotice(run(() => post(`/integrations/api-keys/${id}/expire-old`)), () => 'Đã ngắt khoá API cũ');
export const revokeKey = async (id: string, reason: string) => withNotice(run(() => post(`/integrations/api-keys/${id}/revoke`, { reason })), () => ['Đã thu hồi khoá API', `Lý do: ${reason}`]);
