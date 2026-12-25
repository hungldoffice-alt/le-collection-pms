'use server';
import { revalidatePath } from 'next/cache';
import type { Notice } from '@/lib/notice';
import { api, ApiError } from '@/lib/server-api';

export async function ticketDone(id: string, done = true, label = 'phiếu'): Promise<{ error?: string; notice?: Notice }> {
  try {
    await api(`/fnb-tickets/${id}/done`, { method: 'POST', body: JSON.stringify({ done }) });
    revalidatePath('/kitchen');
    return { notice: done ? { text: `Đã xong ${label}, báo phục vụ ra món`, undo: { key: 'ticketReopen', args: [id, label] } } : { text: `Đã mở lại ${label}` } };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}

/** Dọn một lần các phiếu sót: bill đã thanh toán quá một giờ mà bếp chưa bấm Xong */
export async function clearLeftover(propertyId: string): Promise<{ error?: string; notice?: Notice }> {
  try {
    const { cleared } = await api<{ cleared: number }>(`/properties/${propertyId}/kitchen/clear-leftover`, { method: 'POST' });
    revalidatePath('/kitchen');
    return { notice: { text: cleared ? `Đã dọn ${cleared} phiếu cũ của hoá đơn đã thanh toán` : 'Không còn phiếu cũ nào' } };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
