'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { dayOf, withNotice } from '@/lib/notice';

type R = { error?: string; data?: unknown };
async function run(fn: () => Promise<unknown>): Promise<R> {
  try {
    const data = await fn();
    revalidatePath('/ar/dunning');
    revalidatePath('/ar');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
export const runDunning = async () => withNotice(run(() => api('/ar/dunning/run', { method: 'POST', body: JSON.stringify({}) })), () => 'Đã chạy nhắc nợ quá hạn');
export const overrideHold = async (agentId: string, until: string, reason: string) => withNotice(run(() => api(`/ar/accounts/${agentId}/credit-override`, { method: 'POST', body: JSON.stringify({ until, reason }) })), () => [`Đã cho đối tác bán chịu tạm tới ${dayOf(until)}`, `Lý do: ${reason}`]);
export const endOverride = async (agentId: string) => withNotice(run(() => api(`/ar/accounts/${agentId}/credit-override`, { method: 'DELETE' })), () => 'Đã kết thúc cho bán chịu tạm');
