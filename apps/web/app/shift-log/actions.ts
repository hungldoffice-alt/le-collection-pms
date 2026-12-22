'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { withNotice } from '@/lib/notice';

type R = { error?: string; data?: unknown };
async function run(fn: () => Promise<unknown>): Promise<R> {
  try {
    const data = await fn();
    revalidatePath('/shift-log');
    revalidatePath('/front-desk');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = (path: string, body: unknown) => api(path, { method: 'POST', body: JSON.stringify(body) });
export const addEntry = async (pid: string, body: Record<string, unknown>) => withNotice(run(() => send(`/properties/${pid}/shift-log`, body)), () => 'Đã ghi vào sổ bàn giao ca');
export const resolveEntry = async (pid: string, id: string, resolution: string) => withNotice(run(() => send(`/properties/${pid}/shift-log/${id}/resolve`, { resolution })), () => ['Đã xử lý xong việc trong sổ bàn giao', `Kết quả: ${resolution}`]);
