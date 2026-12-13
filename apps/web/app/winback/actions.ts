'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

type R<T = unknown> = { error?: string; data?: T };
async function run<T>(fn: () => Promise<T>): Promise<R<T>> {
  try {
    const data = await fn();
    revalidatePath('/winback');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const p = (pid: string) => `/properties/${pid}`;
export const saveWinback = async (pid: string, body: { enabled: boolean; promotionId: string | null; validDays: number }) => run(() => api(`${p(pid)}/winback-settings`, { method: 'PUT', body: JSON.stringify(body) }));
export const runWinback = async (pid: string) => run(() => api<{ issued: number; queued: number; skipped: number }>(`${p(pid)}/winback/run`, { method: 'POST', body: '{}' }));
export const reopenWinback = async (id: string) => run(() => api(`/winback-offers/${id}/reopen`, { method: 'POST', body: '{}' }));
