'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

export async function saveRule(pid: string, body: Record<string, unknown>): Promise<{ error?: string }> {
  try {
    await api(`/brand-fees/rules/${pid}`, { method: 'PUT', body: JSON.stringify(body) });
    revalidatePath('/accounting/brand-fees');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
