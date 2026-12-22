'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { withNotice } from '@/lib/notice';

async function run<T>(fn: () => Promise<T>): Promise<{ error?: string; data?: T }> {
  try {
    const data = await fn();
    revalidatePath('/revenue/channel-mix');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}

/** Phase 140: tính lại tỉ trọng kênh ngay (thường chạy nền mỗi 6 giờ) và ghi nhận cảnh báo kèm kế hoạch xử lý */
export async function runMix(propertyId: string) {
  return withNotice(run(() => api<{ opened: number; resolved: number }>(`/properties/${propertyId}/channel-mix/run`, { method: 'POST', body: '{}' })), (d) => `Đã tính lại tỉ trọng kênh: mở ${d?.opened ?? 0} cảnh báo, tự đóng ${d?.resolved ?? 0}`);
}
export async function ackAlert(id: string, note: string) {
  return withNotice(run(() => api(`/channel-concentration-alerts/${id}/ack`, { method: 'POST', body: JSON.stringify({ note }) })), () => ['Đã ghi nhận cảnh báo tỉ trọng kênh', `Kế hoạch: ${note}`]);
}
