'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { withNotice } from '@/lib/notice';

type R = { error?: string; data?: unknown };
async function run(fn: () => Promise<unknown>): Promise<R> {
  try {
    const data = await fn();
    revalidatePath('/production/trace');
    revalidatePath('/production');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const post = (path: string, body: unknown) => api(path, { method: 'POST', body: JSON.stringify(body) });

export const addTreatmentLog = async (pid: string, body: Record<string, unknown>) => withNotice(run(() => post(`/properties/${pid}/water/treatment-logs`, body)), () => 'Đã ghi nhật ký xử lý nước');
export const recallBatch = async (pid: string, id: string, body: { recallClass: string; reason: string }) => withNotice(run(() => post(`/properties/${pid}/water/batches/${id}/recall`, body)), () => [`Đã mở thu hồi mẻ nước mức ${body.recallClass}`, `Lý do: ${body.reason}`]);
export const updateRecallLine = async (id: string, body: { status: string; retrievedQty?: number; note?: string }) => withNotice(run(() => post(`/water/recall-lines/${id}`, body)), () => `Đã cập nhật thu hồi${body.retrievedQty != null ? `: lấy lại ${body.retrievedQty}` : ''}`);
export const closeRecall = async (pid: string, id: string, note: string) => withNotice(run(() => post(`/properties/${pid}/water/recalls/${id}/close`, { note })), () => ['Đã đóng đợt thu hồi', `Ghi chú: ${note}`]);
