'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { type Notice } from '@/lib/notice';
import { noticeDetail } from '@lc/shared';

export async function clearException(pid: string, id: string, note: string): Promise<{ error?: string; notice?: Notice }> {
  try {
    await api(`/properties/${pid}/audit-exceptions/${id}/clear`, { method: 'POST', body: JSON.stringify({ note }) });
    revalidatePath('/audit-exceptions');
    return { notice: { text: 'Đã giải trình ngoại lệ kiểm toán', detail: noticeDetail(`Ghi chú: ${note}`) } };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
