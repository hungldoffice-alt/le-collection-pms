'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

async function run(fn: () => Promise<unknown>): Promise<{ error?: string }> {
  try {
    await fn();
    revalidatePath('/hk/linen/par');
    revalidatePath('/hk/linen');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const post = (path: string, body?: unknown) => api(path, { method: 'POST', body: JSON.stringify(body ?? {}) });

/** Phase 130: định mức đồ vải của một loại (số cái mỗi phòng, định mức %, đơn giá, số lần giặt dự kiến) */
export async function saveLinenPar(item: { code: string; name: string; perRoomQty: number; parPct: number; unitCost: string | null; expectedLifeCycles: number | null }) {
  return run(() => post('/linen-items', { ...item, expectedLifeCycles: item.expectedLifeCycles ?? undefined }));
}
export async function linenStockIn(propertyId: string, body: { itemId: string; qty: number; kind: 'OPENING' | 'PURCHASE'; reason?: string }) {
  return run(() => post(`/properties/${propertyId}/linen-stock/in`, body));
}
export async function linenWriteOff(propertyId: string, body: { itemId: string; qty: number; state: string; kind: 'DISCARD' | 'LOST'; reason: string }) {
  return run(() => post(`/properties/${propertyId}/linen-stock/write-off`, body));
}
export async function linenCount(propertyId: string, body: { itemId: string; counted: number; reason: string }) {
  return run(() => post(`/properties/${propertyId}/linen-stock/count`, body));
}
export async function ackLinenPar(id: string) {
  return run(() => post(`/linen/par-alerts/${id}/ack`));
}
export async function runLinenParCheck() {
  return run(() => post('/linen/par/check'));
}
