'use server';
import { revalidatePath } from 'next/cache';
import type { Notice } from '@/lib/notice';
import { api, ApiError } from '@/lib/server-api';

export async function ticketDone(id: string, done = true): Promise<{ error?: string; notice?: Notice }> {
  try {
    await api(`/fnb-tickets/${id}/done`, { method: 'POST', body: JSON.stringify({ done }) });
    revalidatePath('/kitchen');
    return { notice: { text: done ? 'Đã xong phiếu, báo phục vụ ra món' : 'Đã mở lại phiếu' } };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
