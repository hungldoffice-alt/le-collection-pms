'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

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
  return run(() => api<{ opened: number; resolved: number }>(`/properties/${propertyId}/channel-mix/run`, { method: 'POST', body: '{}' }));
}
export async function ackAlert(id: string, note: string) {
  return run(() => api(`/channel-concentration-alerts/${id}/ack`, { method: 'POST', body: JSON.stringify({ note }) }));
}
