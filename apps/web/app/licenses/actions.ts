'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { tag, withNotice } from '@/lib/notice';

async function run(fn: () => Promise<unknown>): Promise<{ error?: string }> {
  try {
    await fn();
    revalidatePath('/licenses');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = (path: string, method: string, body: unknown) => api(path, { method, body: JSON.stringify(body) });
export const addDoc = async (pid: string, body: Record<string, unknown>) => withNotice(run(() => send(`/properties/${pid}/compliance-documents`, 'POST', body)), (d) => `Đã thêm giấy phép${tag(d, body)}`);
export const renewDoc = async (id: string, body: Record<string, unknown>) => withNotice(run(() => send(`/compliance-documents/${id}/renew`, 'POST', body)), (d) => `Đã gia hạn giấy phép${tag(d, body)}`);
export const ackAlert = async (id: string) => withNotice(run(() => send(`/compliance-alerts/${id}/ack`, 'POST', {})), () => 'Đã ghi nhận cảnh báo hết hạn giấy phép');
