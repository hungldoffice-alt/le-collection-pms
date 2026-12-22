'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { type Notice } from '@/lib/notice';

export async function decideAi(id: string, approve: boolean, note: string): Promise<{ error?: string; notice?: Notice }> {
  try {
    await api(`/ai-approvals/${id}/${approve ? 'approve' : 'reject'}`, { method: 'POST', body: JSON.stringify({ note: note.trim() || undefined }) });
    revalidatePath('/ai-approvals');
    return { notice: { text: `Đã ${approve ? 'duyệt, thao tác AI đề xuất được thực hiện' : 'từ chối thao tác AI đề xuất'}` } };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
