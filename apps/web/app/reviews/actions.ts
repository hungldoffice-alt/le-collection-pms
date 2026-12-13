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

// Phase 142: trung tâm danh tiếng, việc liên hệ khách đánh giá thấp
async function runHub<T>(fn: () => Promise<T>): Promise<{ error?: string; data?: T }> {
  try {
    const data = await fn();
    revalidatePath('/reviews/hub');
    revalidatePath('/reviews');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
export const recoveryOutreach = async (id: string, channel: string, note: string) => runHub(() => send(`/reviews/${id}/outreach`, 'POST', { channel, note }));
export const recoveryResolve = async (id: string, note: string) => runHub(() => send(`/reviews/${id}/resolve`, 'POST', { note }));
export const tagReview = async (id: string, body: { reservationRef?: string | null; topics?: string[] }) => runHub(() => send(`/reviews/${id}/tags`, 'PATCH', body));
export const importReviews = async (pid: string, rows: Record<string, unknown>[]) =>
  runHub(() => send(`/properties/${pid}/reviews/import`, 'POST', { rows }) as Promise<{ created: number; duplicates: number; recovery: number; errors: { row: number; message: string }[] }>);
