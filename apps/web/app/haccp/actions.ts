'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

type R = { error?: string; data?: unknown };
async function run(fn: () => Promise<unknown>): Promise<R> {
  try {
    const data = await fn();
    revalidatePath('/haccp');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = (path: string, body: unknown) => api(path, { method: 'POST', body: JSON.stringify(body) });
const base = (pid: string) => `/properties/${pid}/food-safety`;
export const recordStep = async (pid: string, body: Record<string, unknown>) => run(() => send(`${base(pid)}/logs`, body));
export const addSample = async (pid: string, body: Record<string, unknown>) => run(() => send(`${base(pid)}/samples`, body));
export const discardSample = async (pid: string, id: string) => run(() => send(`${base(pid)}/samples/${id}/discard`, {}));
export const ackAlert = async (pid: string, id: string, note: string) => run(() => send(`${base(pid)}/alerts/${id}/ack`, { note }));
