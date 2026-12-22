'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { monthOf, tag, withNotice } from '@/lib/notice';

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
export const createContract = async (body: Record<string, unknown>) => withNotice(run(() => send('POST', '/profit-share/contracts', body)), (d) => `Đã tạo hợp đồng chia lợi nhuận${tag(d, body)}`);
export const updateContract = async (id: string, body: Record<string, unknown>) => withNotice(run(() => send('PATCH', `/profit-share/contracts/${id}`, body)), (d) => `Đã cập nhật hợp đồng chia lợi nhuận${tag(d, body)}`);
export const issueStatement = async (id: string, period: string) => withNotice(run(() => send('POST', `/profit-share/contracts/${id}/statements`, { period })), () => `Đã chốt bảng chia lợi nhuận kỳ ${monthOf(period)}`);
export const voidStatement = async (id: string, reason: string) => withNotice(run(() => send('POST', `/profit-share/statements/${id}/void`, { reason })), () => ['Đã huỷ bảng chia lợi nhuận', `Lý do: ${reason}`]);
