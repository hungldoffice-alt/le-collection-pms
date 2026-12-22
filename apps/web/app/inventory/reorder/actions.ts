'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { span, withNotice } from '@/lib/notice';

type R = { error?: string };
async function run(fn: () => Promise<unknown>): Promise<R> {
  try {
    await fn();
    revalidatePath('/inventory/reorder');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
export const addBuffer = async (pid: string, body: Record<string, unknown>) => withNotice(run(() => api(`/properties/${pid}/stock/season-buffers`, { method: 'POST', body: JSON.stringify(body) })), () => `Đã thêm mức tồn dự phòng theo mùa${span(body)}`);
export const removeBuffer = async (pid: string, id: string) => withNotice(run(() => api(`/properties/${pid}/stock/season-buffers/${id}`, { method: 'DELETE' })), () => 'Đã xoá mức tồn dự phòng theo mùa');
