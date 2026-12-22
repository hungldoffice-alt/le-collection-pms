'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { tag, withNotice } from '@/lib/notice';

type R = { error?: string; data?: unknown };
async function run(fn: () => Promise<unknown>): Promise<R> {
  try {
    const data = await fn();
    revalidatePath('/haccp');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = (path: string, body: unknown) => api(path, { method: 'POST', body: JSON.stringify(body) });
const base = (pid: string) => `/properties/${pid}/food-safety`;
export const recordStep = async (pid: string, body: Record<string, unknown>) => withNotice(run(() => send(`${base(pid)}/logs`, body)), (d) => `Đã ghi nhật ký an toàn thực phẩm${tag(d, body)}`);
export const addSample = async (pid: string, body: Record<string, unknown>) => withNotice(run(() => send(`${base(pid)}/samples`, body)), (d) => `Đã ghi lưu mẫu thức ăn${tag(d, body)}`);
export const discardSample = async (pid: string, id: string) => withNotice(run(() => send(`${base(pid)}/samples/${id}/discard`, {})), (d) => `Đã huỷ mẫu thức ăn lưu${tag(d)}`);
export const ackAlert = async (pid: string, id: string, note: string) => withNotice(run(() => send(`${base(pid)}/alerts/${id}/ack`, { note })), () => ['Đã xử lý cảnh báo an toàn thực phẩm', `Ghi chú: ${note}`]);
