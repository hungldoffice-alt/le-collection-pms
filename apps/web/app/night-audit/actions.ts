'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

export async function runNightAudit(propertyId: string, markNoShows: boolean): Promise<{ error?: string }> {
  try {
    await api(`/properties/${propertyId}/night-audit`, { method: 'POST', body: JSON.stringify({ markNoShows }) });
  } catch (e) {
    if (e instanceof ApiError) return { error: e.message };
    throw e;
  }
  revalidatePath('/night-audit');
  return {};
}
