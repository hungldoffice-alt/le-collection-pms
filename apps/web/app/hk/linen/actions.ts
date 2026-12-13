'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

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
  run(() => post(`/properties/${propertyId}/linen-manifests`, { counterpart, counterpartPropertyId: counterpartPropertyId || undefined, lines, note: note.trim() || undefined }));
export const receiveLinen = async (id: string, lines: { itemId: string; receivedCleanQty: number; damagedQty: number; rewashQty: number }[], note: string) =>
  run(() => post(`/linen-manifests/${id}/receive`, { lines, note: note.trim() || undefined }));
export const saveLinenItem = async (code: string, name: string) => run(() => post('/linen-items', { code, name }));
/** Phase 130: xưởng giặt xác nhận đã nhận chuyến (đồ chuyển từ "đang chuyển" sang "ở xưởng") */
export const plantIntakeLinen = async (id: string) => run(() => post(`/linen-manifests/${id}/plant-intake`, {}));
