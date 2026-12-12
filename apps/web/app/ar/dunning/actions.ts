'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

type R = { error?: string; data?: unknown };
async function run(fn: () => Promise<unknown>): Promise<R> {
  try {
    const data = await fn();
    revalidatePath('/ar/dunning');
    revalidatePath('/ar');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
export const runDunning = async () => run(() => api('/ar/dunning/run', { method: 'POST', body: JSON.stringify({}) }));
export const overrideHold = async (agentId: string, until: string, reason: string) => run(() => api(`/ar/accounts/${agentId}/credit-override`, { method: 'POST', body: JSON.stringify({ until, reason }) }));
export const endOverride = async (agentId: string) => run(() => api(`/ar/accounts/${agentId}/credit-override`, { method: 'DELETE' }));
