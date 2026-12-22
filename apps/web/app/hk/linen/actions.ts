'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { withNotice } from '@/lib/notice';

type R = { error?: string };
async function run(fn: () => Promise<unknown>): Promise<R> {
  try {
    await fn();
    revalidatePath('/hk/linen');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const post = (path: string, body: unknown) => api(path, { method: 'POST', body: JSON.stringify(body) });

export const dispatchLinen = async (propertyId: string, counterpart: string, lines: { itemId: string; sentQty: number }[], note: string, counterpartPropertyId?: string) =>
  withNotice(run(() => post(`/properties/${propertyId}/linen-manifests`, { counterpart, counterpartPropertyId: counterpartPropertyId || undefined, lines, note: note.trim() || undefined })), () => `Đã gửi ${lines.reduce((a, l) => a + l.sentQty, 0)} đồ vải đi giặt tại ${counterpart || 'cơ sở khác'}`);
export const receiveLinen = async (id: string, lines: { itemId: string; receivedCleanQty: number; damagedQty: number; rewashQty: number }[], note: string) =>
  withNotice(run(() => post(`/linen-manifests/${id}/receive`, { lines, note: note.trim() || undefined })), () => `Đã nhận đồ vải: ${lines.reduce((a, l) => a + l.receivedCleanQty, 0)} sạch, ${lines.reduce((a, l) => a + l.damagedQty, 0)} hỏng, ${lines.reduce((a, l) => a + l.rewashQty, 0)} giặt lại`);
export const saveLinenItem = async (code: string, name: string) => withNotice(run(() => post('/linen-items', { code, name })), () => `Đã lưu loại đồ vải ${code} · ${name}`);
/** Phase 130: xưởng giặt xác nhận đã nhận chuyến (đồ chuyển từ "đang chuyển" sang "ở xưởng") */
export const plantIntakeLinen = async (id: string) => withNotice(run(() => post(`/linen-manifests/${id}/plant-intake`, {})), () => 'Xưởng giặt đã nhận chuyến đồ vải');
