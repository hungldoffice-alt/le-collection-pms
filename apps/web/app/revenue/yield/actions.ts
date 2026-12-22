'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { span, tag, withNotice } from '@/lib/notice';

async function run<T>(fn: () => Promise<T>): Promise<{ error?: string; data?: T }> {
  try {
    const data = await fn();
    revalidatePath('/revenue/yield');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = <T,>(path: string, method: string, body: unknown = {}) => api<T>(path, { method, body: JSON.stringify(body) });
export const createYieldRule = async (pid: string, body: Record<string, unknown>) => withNotice(run(() => send(`/properties/${pid}/yield-rules`, 'POST', body)), (d) => `Đã thêm quy tắc giá theo công suất${tag(d, body)}`);
export const toggleYieldRule = async (id: string, isActive: boolean) => withNotice(run(() => send(`/yield-rules/${id}`, 'PATCH', { isActive })), (d) => `Đã ${isActive ? 'bật' : 'tắt'} quy tắc giá theo công suất${tag(d)}`);
export const createRateLock = async (pid: string, body: Record<string, unknown>) => withNotice(run(() => send(`/properties/${pid}/rate-locks`, 'POST', body)), () => `Đã khoá giá${span(body)}`);
export const deleteRateLock = async (id: string) => withNotice(run(() => send(`/rate-locks/${id}`, 'DELETE')), (d) => `Đã bỏ khoá giá${span(d)}`);
