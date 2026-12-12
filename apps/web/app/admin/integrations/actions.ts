'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

async function run<T>(fn: () => Promise<T>): Promise<{ error?: string; data?: T }> {
  try {
    const data = await fn();
    revalidatePath('/admin/integrations');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const post = <T,>(path: string, body: unknown = {}) => api<T>(path, { method: 'POST', body: JSON.stringify(body) });
export const replayOne = async (id: string) => run(() => post<{ replayed: number }>(`/integrations/webhooks/${id}/replay`));
export const replayDead = async (topic?: string) => run(() => post<{ replayed: number }>('/integrations/webhooks/replay', topic ? { topic } : {}));
export const createKey = async (name: string, username: string) => run(() => post<{ key: string }>('/integrations/api-keys', { name, username }));
export const rotateKey = async (id: string, graceHours: number) => run(() => post<{ key: string; oldKeyValidUntil: string | null }>(`/integrations/api-keys/${id}/rotate`, { graceHours }));
export const expireOld = async (id: string) => run(() => post(`/integrations/api-keys/${id}/expire-old`));
export const revokeKey = async (id: string, reason: string) => run(() => post(`/integrations/api-keys/${id}/revoke`, { reason }));
