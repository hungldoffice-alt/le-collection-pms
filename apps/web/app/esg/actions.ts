'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

export async function addOptIn(pid: string, body: { reservationId: string; kind: 'LINEN_REUSE' | 'SKIP_SERVICE' }): Promise<{ error?: string }> {
  try {
    await api(`/properties/${pid}/eco-opt-ins`, { method: 'POST', body: JSON.stringify(body) });
    revalidatePath('/esg');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
