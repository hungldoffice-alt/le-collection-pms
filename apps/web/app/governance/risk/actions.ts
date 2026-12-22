'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { tag, withNotice } from '@/lib/notice';

type R = { error?: string; data?: unknown };
async function run(fn: () => Promise<unknown>): Promise<R> {
  try {
    const data = await fn();
    revalidatePath('/governance/risk');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const post = (path: string, body: unknown) => api(path, { method: 'POST', body: JSON.stringify(body) });

export const createRisk = async (body: Record<string, unknown>) => withNotice(run(() => post('/governance/risk-entries', body)), (d) => `Đã thêm rủi ro${tag(d, body)}`);
export const reviewRisk = async (id: string, body: Record<string, unknown>) => withNotice(run(() => post(`/governance/risk-entries/${id}/review`, body)), (d) => `Đã ghi lần rà soát rủi ro${tag(d)}`);
