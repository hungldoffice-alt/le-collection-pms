'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { type Notice } from '@/lib/notice';

export async function addOptIn(pid: string, body: { reservationId: string; kind: 'LINEN_REUSE' | 'SKIP_SERVICE' }): Promise<{ error?: string; notice?: Notice }> {
  try {
    await api(`/properties/${pid}/eco-opt-ins`, { method: 'POST', body: JSON.stringify(body) });
    revalidatePath('/esg');
    return { notice: { text: `Đã ghi khách ${body.kind === 'LINEN_REUSE' ? 'dùng lại đồ vải' : 'không cần dọn phòng'}` } };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
