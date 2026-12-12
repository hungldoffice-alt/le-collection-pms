'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

export async function decideAi(id: string, approve: boolean, note: string): Promise<{ error?: string }> {
  try {
    await api(`/ai-approvals/${id}/${approve ? 'approve' : 'reject'}`, { method: 'POST', body: JSON.stringify({ note: note.trim() || undefined }) });
    revalidatePath('/ai-approvals');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
