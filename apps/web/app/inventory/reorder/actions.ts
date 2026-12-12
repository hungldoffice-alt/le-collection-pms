'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

type R = { error?: string };
async function run(fn: () => Promise<unknown>): Promise<R> {
  try {
    await fn();
    revalidatePath('/inventory/reorder');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
export const addBuffer = async (pid: string, body: Record<string, unknown>) => run(() => api(`/properties/${pid}/stock/season-buffers`, { method: 'POST', body: JSON.stringify(body) }));
export const removeBuffer = async (pid: string, id: string) => run(() => api(`/properties/${pid}/stock/season-buffers/${id}`, { method: 'DELETE' }));
