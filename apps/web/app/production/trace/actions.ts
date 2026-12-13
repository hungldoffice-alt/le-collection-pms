'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

type R = { error?: string; data?: unknown };
async function run(fn: () => Promise<unknown>): Promise<R> {
  try {
    const data = await fn();
    revalidatePath('/production/trace');
    revalidatePath('/production');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const post = (path: string, body: unknown) => api(path, { method: 'POST', body: JSON.stringify(body) });

export const addTreatmentLog = async (pid: string, body: Record<string, unknown>) => run(() => post(`/properties/${pid}/water/treatment-logs`, body));
export const recallBatch = async (pid: string, id: string, body: { recallClass: string; reason: string }) => run(() => post(`/properties/${pid}/water/batches/${id}/recall`, body));
export const updateRecallLine = async (id: string, body: { status: string; retrievedQty?: number; note?: string }) => run(() => post(`/water/recall-lines/${id}`, body));
export const closeRecall = async (pid: string, id: string, note: string) => run(() => post(`/properties/${pid}/water/recalls/${id}/close`, { note }));
