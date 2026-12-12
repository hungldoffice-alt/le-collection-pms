'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

async function run(fn: () => Promise<unknown>): Promise<{ error?: string }> {
  try {
    await fn();
    revalidatePath('/licenses');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = (path: string, method: string, body: unknown) => api(path, { method, body: JSON.stringify(body) });
export const addDoc = async (pid: string, body: Record<string, unknown>) => run(() => send(`/properties/${pid}/compliance-documents`, 'POST', body));
export const renewDoc = async (id: string, body: Record<string, unknown>) => run(() => send(`/compliance-documents/${id}/renew`, 'POST', body));
export const ackAlert = async (id: string) => run(() => send(`/compliance-alerts/${id}/ack`, 'POST', {}));
