'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

type R = { error?: string; data?: unknown };
async function run(fn: () => Promise<unknown>): Promise<R> {
  try {
    const data = await fn();
    revalidatePath('/shift-log');
    revalidatePath('/front-desk');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = (path: string, body: unknown) => api(path, { method: 'POST', body: JSON.stringify(body) });
export const addEntry = async (pid: string, body: Record<string, unknown>) => run(() => send(`/properties/${pid}/shift-log`, body));
export const resolveEntry = async (pid: string, id: string, resolution: string) => run(() => send(`/properties/${pid}/shift-log/${id}/resolve`, { resolution }));
