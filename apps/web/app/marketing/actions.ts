'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

type R = { error?: string; data?: unknown };
async function run(fn: () => Promise<unknown>): Promise<R> {
  try {
    const data = await fn();
    revalidatePath('/marketing');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = (path: string, method: string, body: unknown) => api(path, { method, body: JSON.stringify(body) });

export const createCampaign = async (body: Record<string, unknown>) => run(() => send('/marketing/campaigns', 'POST', body));
export const patchCampaign = async (id: string, body: Record<string, unknown>) => run(() => send(`/marketing/campaigns/${id}`, 'PATCH', body));
export const addSpend = async (id: string, body: Record<string, unknown>) => run(() => send(`/marketing/campaigns/${id}/spends`, 'POST', body));
