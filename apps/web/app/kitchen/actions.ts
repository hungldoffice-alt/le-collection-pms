'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

export async function ticketDone(id: string, done = true): Promise<{ error?: string }> {
  try {
    await api(`/fnb-tickets/${id}/done`, { method: 'POST', body: JSON.stringify({ done }) });
    revalidatePath('/kitchen');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
