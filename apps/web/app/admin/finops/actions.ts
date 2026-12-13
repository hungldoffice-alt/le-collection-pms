'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

async function run<T>(fn: () => Promise<T>): Promise<{ error?: string; data?: T }> {
  try {
    const data = await fn();
    revalidatePath('/admin/finops');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const post = <T,>(path: string, body: unknown) => api<T>(path, { method: 'POST', body: JSON.stringify(body) });

/** Phase 144: chi phí hạ tầng tháng, chốt số theo cơ sở, chạy nén ảnh / chuyển kho lạnh */
export const addCost = async (body: { month: string; category: string; vendor: string; amount: string; note?: string }) => run(() => post('/finops/costs', body));
export const voidCost = async (id: string, reason: string) => run(() => post(`/finops/costs/${id}/void`, { reason }));
export const snapshotMonth = async (month: string) => run(() => post(`/finops/snapshots/${month}`, {}));
export const runTier = async () => run(() => post<{ compressed: number; savedBytes: string; movedCold: number; errors: number; note: string | null }>('/finops/storage-tier/run', {}));
