'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { deptVi, withNotice } from '@/lib/notice';

async function run(fn: () => Promise<unknown>): Promise<{ error?: string; data?: unknown }> {
  try {
    const data = await fn();
    revalidatePath('/hr/headcount');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
export const setHeadcount = async (pid: string, department: string, approved: number) => withNotice(run(() => api(`/properties/${pid}/headcount`, { method: 'PUT', body: JSON.stringify({ department, approved }) })), () => `Đã đặt định biên bộ phận ${deptVi(department)}: ${approved} người`);
export const scanHr = async (pid: string) => withNotice(run(() => api(`/properties/${pid}/hr-alerts/scan`, { method: 'POST', body: '{}' })), () => 'Đã quét lại cảnh báo nhân sự');
export const ackHr = async (pid: string, id: string) => withNotice(run(() => api(`/properties/${pid}/hr-alerts/${id}/ack`, { method: 'POST', body: '{}' })), () => 'Đã ghi nhận cảnh báo nhân sự');
