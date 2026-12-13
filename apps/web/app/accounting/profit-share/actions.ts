'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

type R = { error?: string; data?: unknown };
async function run(fn: () => Promise<unknown>): Promise<R> {
  try {
    const data = await fn();
    revalidatePath('/accounting/profit-share');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = (method: string, path: string, body?: unknown) => api(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });

/** Phase 178: hợp đồng chia lợi nhuận, chốt / huỷ bảng chia */
export const createContract = async (body: Record<string, unknown>) => run(() => send('POST', '/profit-share/contracts', body));
export const updateContract = async (id: string, body: Record<string, unknown>) => run(() => send('PATCH', `/profit-share/contracts/${id}`, body));
export const issueStatement = async (id: string, period: string) => run(() => send('POST', `/profit-share/contracts/${id}/statements`, { period }));
export const voidStatement = async (id: string, reason: string) => run(() => send('POST', `/profit-share/statements/${id}/void`, { reason }));
