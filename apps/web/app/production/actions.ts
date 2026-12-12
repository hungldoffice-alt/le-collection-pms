'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

type R = { error?: string; data?: unknown };
async function run(fn: () => Promise<unknown>): Promise<R> {
  try {
    const data = await fn();
    revalidatePath('/production');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = (path: string, method: string, body: unknown) => api(path, { method, body: JSON.stringify(body) });

export const createBatch = async (pid: string, body: Record<string, unknown>) => run(() => send(`/properties/${pid}/production-batches`, 'POST', body));
export const createContainerAccount = async (pid: string, body: Record<string, unknown>) => run(() => send(`/properties/${pid}/container-accounts`, 'POST', body));
export const patchContainerAccount = async (pid: string, id: string, body: Record<string, unknown>) => run(() => send(`/properties/${pid}/container-accounts/${id}`, 'PATCH', body));
export const addContainerMove = async (pid: string, id: string, body: Record<string, unknown>) => run(() => send(`/properties/${pid}/container-accounts/${id}/moves`, 'POST', body));
export const waterQc = async (pid: string, id: string, body: Record<string, unknown>) => run(() => send(`/properties/${pid}/production-batches/${id}/qc`, 'POST', body));
