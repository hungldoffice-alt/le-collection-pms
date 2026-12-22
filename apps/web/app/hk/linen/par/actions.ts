'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { withNotice } from '@/lib/notice';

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
  return withNotice(run(() => post('/linen-items', { ...item, expectedLifeCycles: item.expectedLifeCycles ?? undefined })), () => `Đã lưu định mức ${item.name}: ${item.perRoomQty} cái/phòng`);
}
export async function linenStockIn(propertyId: string, body: { itemId: string; qty: number; kind: 'OPENING' | 'PURCHASE'; reason?: string }) {
  return withNotice(run(() => post(`/properties/${propertyId}/linen-stock/in`, body)), () => `Đã nhập ${body.qty} đồ vải (${body.kind === 'OPENING' ? 'tồn đầu' : 'mua mới'})`);
}
export async function linenWriteOff(propertyId: string, body: { itemId: string; qty: number; state: string; kind: 'DISCARD' | 'LOST'; reason: string }) {
  return withNotice(run(() => post(`/properties/${propertyId}/linen-stock/write-off`, body)), () => [`Đã ghi giảm ${body.qty} đồ vải (${body.kind === 'LOST' ? 'mất' : 'loại bỏ'})`, `Lý do: ${body.reason}`]);
}
export async function linenCount(propertyId: string, body: { itemId: string; counted: number; reason: string }) {
  return withNotice(run(() => post(`/properties/${propertyId}/linen-stock/count`, body)), () => `Đã kiểm kê đồ vải: ${body.counted} cái`);
}
export async function ackLinenPar(id: string) {
  return withNotice(run(() => post(`/linen/par-alerts/${id}/ack`)), () => 'Đã ghi nhận cảnh báo thiếu đồ vải');
}
export async function runLinenParCheck() {
  return withNotice(run(() => post('/linen/par/check')), () => 'Đã kiểm tra lại định mức đồ vải');
}
