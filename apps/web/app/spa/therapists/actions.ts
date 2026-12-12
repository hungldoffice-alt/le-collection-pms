'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

export async function updateTherapist(id: string, body: Record<string, unknown>): Promise<{ error?: string }> {
  try {
    await api(`/spa/therapists/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
    revalidatePath('/spa/therapists');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
