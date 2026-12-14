'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

async function run<T>(fn: () => Promise<T>): Promise<{ error?: string; data?: T }> {
  try {
    const data = await fn();
    revalidatePath('/revenue/yield');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = <T,>(path: string, method: string, body: unknown = {}) => api<T>(path, { method, body: JSON.stringify(body) });
export const createYieldRule = async (pid: string, body: Record<string, unknown>) => run(() => send(`/properties/${pid}/yield-rules`, 'POST', body));
export const toggleYieldRule = async (id: string, isActive: boolean) => run(() => send(`/yield-rules/${id}`, 'PATCH', { isActive }));
export const createRateLock = async (pid: string, body: Record<string, unknown>) => run(() => send(`/properties/${pid}/rate-locks`, 'POST', body));
export const deleteRateLock = async (id: string) => run(() => send(`/rate-locks/${id}`, 'DELETE'));
