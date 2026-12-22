'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { tag, vnd, withNotice } from '@/lib/notice';

type R = { error?: string; data?: unknown };
async function run(fn: () => Promise<unknown>): Promise<R> {
  try {
    const data = await fn();
    revalidatePath('/marketing');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = (path: string, method: string, body: unknown) => api(path, { method, body: JSON.stringify(body) });

export const createCampaign = async (body: Record<string, unknown>) => withNotice(run(() => send('/marketing/campaigns', 'POST', body)), (d) => `Đã tạo chiến dịch${tag(d, body)}`);
export const patchCampaign = async (id: string, body: Record<string, unknown>) => withNotice(run(() => send(`/marketing/campaigns/${id}`, 'PATCH', body)), (d) => `Đã cập nhật chiến dịch${tag(d, body)}`);
export const addSpend = async (id: string, body: Record<string, unknown>) => withNotice(run(() => send(`/marketing/campaigns/${id}/spends`, 'POST', body)), () => `Đã ghi chi tiêu quảng cáo ${vnd(body.amount)}`);
