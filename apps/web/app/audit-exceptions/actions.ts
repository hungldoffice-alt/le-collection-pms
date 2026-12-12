'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

export async function clearException(pid: string, id: string, note: string): Promise<{ error?: string }> {
  try {
    await api(`/properties/${pid}/audit-exceptions/${id}/clear`, { method: 'POST', body: JSON.stringify({ note }) });
    revalidatePath('/audit-exceptions');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
