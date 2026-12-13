'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

type R = { error?: string; data?: unknown };
async function run(fn: () => Promise<unknown>): Promise<R> {
  try {
    const data = await fn();
    revalidatePath('/hr/key-roles');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const post = (path: string, body: unknown) => api(path, { method: 'POST', body: JSON.stringify(body) });

export const assignKeyRole = async (body: Record<string, unknown>) => run(() => post('/hr/key-roles', body));
export const revokeKeyRole = async (id: string, reason: string) => run(() => post(`/hr/key-roles/${id}/revoke`, { reason }));
export const grantActing = async (body: Record<string, unknown>) => run(() => post('/hr/acting', body));
export const revokeActing = async (id: string, reason: string) => run(() => post(`/hr/acting/${id}/revoke`, { reason }));
