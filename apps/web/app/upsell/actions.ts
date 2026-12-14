'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

async function run<T>(fn: () => Promise<T>): Promise<{ error?: string; data?: T }> {
  try {
    const data = await fn();
    revalidatePath('/upsell');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const post = <T,>(path: string, body: unknown = {}) => api<T>(path, { method: 'POST', body: JSON.stringify(body) });
export const generateOffers = async (pid: string) => run(() => post<{ created: number }>(`/properties/${pid}/upgrade-offers/generate`));
export const acceptOffer = async (id: string) => run(() => post<{ room: string }>(`/upgrade-offers/${id}/accept`));
export const cancelOffer = async (id: string) => run(() => post(`/upgrade-offers/${id}/cancel`));
