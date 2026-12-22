'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { tag, withNotice } from '@/lib/notice';

type R = { error?: string; data?: unknown };
async function run(fn: () => Promise<unknown>): Promise<R> {
  try {
    const data = await fn();
    revalidatePath('/production');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = (path: string, method: string, body: unknown) => api(path, { method, body: JSON.stringify(body) });

export const createBatch = async (pid: string, body: Record<string, unknown>) => withNotice(run(() => send(`/properties/${pid}/production-batches`, 'POST', body)), (d) => `Đã ghi mẻ sản xuất${tag(d, body)}`);
export const createContainerAccount = async (pid: string, body: Record<string, unknown>) => withNotice(run(() => send(`/properties/${pid}/container-accounts`, 'POST', body)), (d) => `Đã thêm khách giữ vỏ bình${tag(d, body)}`);
export const patchContainerAccount = async (pid: string, id: string, body: Record<string, unknown>) => withNotice(run(() => send(`/properties/${pid}/container-accounts/${id}`, 'PATCH', body)), (d) => `Đã cập nhật khách giữ vỏ bình${tag(d, body)}`);
export const addContainerMove = async (pid: string, id: string, body: Record<string, unknown>) => withNotice(run(() => send(`/properties/${pid}/container-accounts/${id}/moves`, 'POST', body)), () => 'Đã ghi giao, nhận vỏ bình');
export const waterQc = async (pid: string, id: string, body: Record<string, unknown>) => withNotice(run(() => send(`/properties/${pid}/production-batches/${id}/qc`, 'POST', body)), (d) => `Đã ghi kết quả kiểm nước của mẻ${tag(d)}`);
