'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

export async function ackAlert(id: string, note: string): Promise<{ error?: string }> {
  try {
    await api(`/security/alerts/${id}/ack`, { method: 'POST', body: JSON.stringify({ note: note.trim() || undefined }) });
    revalidatePath('/security');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
