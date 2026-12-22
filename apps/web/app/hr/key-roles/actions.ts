'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { span, tag, withNotice } from '@/lib/notice';

type R = { error?: string; data?: unknown };
async function run(fn: () => Promise<unknown>): Promise<R> {
  try {
    const data = await fn();
    revalidatePath('/hr/key-roles');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const post = (path: string, body: unknown) => api(path, { method: 'POST', body: JSON.stringify(body) });

export const assignKeyRole = async (body: Record<string, unknown>) => withNotice(run(() => post('/hr/key-roles', body)), (d) => `Đã chỉ định người giữ vị trí then chốt${tag(d, body)}`);
export const revokeKeyRole = async (id: string, reason: string) => withNotice(run(() => post(`/hr/key-roles/${id}/revoke`, { reason })), () => ['Đã thôi chỉ định vị trí then chốt', `Lý do: ${reason}`]);
export const grantActing = async (body: Record<string, unknown>) => withNotice(run(() => post('/hr/acting', body)), () => `Đã giao quyền thay tạm thời${span(body)}`);
export const revokeActing = async (id: string, reason: string) => withNotice(run(() => post(`/hr/acting/${id}/revoke`, { reason })), () => ['Đã thu hồi quyền thay tạm thời', `Lý do: ${reason}`]);
