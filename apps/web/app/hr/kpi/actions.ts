'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

type R = { error?: string; data?: unknown };
async function run(fn: () => Promise<unknown>): Promise<R> {
  try {
    const data = await fn();
    revalidatePath('/hr/kpi');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
export const freezeKpi = async (pid: string, month: string) => run(() => api(`/properties/${pid}/kpi/freeze`, { method: 'POST', body: JSON.stringify({ month }) }));
export const voidKpi = async (id: string, reason: string) => run(() => api(`/kpi-scorecards/${id}/void`, { method: 'POST', body: JSON.stringify({ reason }) }));
