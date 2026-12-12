'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

export async function setRevenueTarget(propertyId: string, month: string, amount: string): Promise<{ error?: string }> {
  try {
    await api('/bi/revenue-targets', { method: 'PUT', body: JSON.stringify({ propertyId, month, amount }) });
    revalidatePath('/executive/briefing');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
