'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

async function run(fn: () => Promise<unknown>): Promise<{ error?: string }> {
  try {
    await fn();
    revalidatePath('/reviews');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = (path: string, method: string, body: unknown) => api(path, { method, body: JSON.stringify(body) });
export const addReview = async (pid: string, body: Record<string, unknown>) => run(() => send(`/properties/${pid}/reviews`, 'POST', body));
export const draftResponse = async (id: string, draft: string) => run(() => send(`/reviews/${id}/response`, 'PUT', { draft }));
export const approveResponse = async (id: string) => run(() => send(`/reviews/${id}/approve`, 'POST', {}));
export const rejectResponse = async (id: string, reason: string) => run(() => send(`/reviews/${id}/reject`, 'POST', { reason }));
export const markPublished = async (id: string) => run(() => send(`/reviews/${id}/published`, 'POST', {}));
