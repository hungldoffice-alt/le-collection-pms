'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import type { LockEventIn } from './types';
import { withNotice } from '@/lib/notice';

const msg = (e: ApiError) => (Array.isArray(e.message) ? e.message.join(', ') : e.message);
async function run<T>(fn: () => Promise<T>): Promise<{ error?: string; data?: T }> {
  try {
    const data = await fn();
    revalidatePath('/integrity');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: msg(e) };
    throw e;
  }
}

export async function importLockEvents(pid: string, events: LockEventIn[], source: 'CSV' | 'MANUAL') {
  return withNotice(run(() => api<{ imported: number; duplicates: number; unknownRooms: string[]; signals: number }>(`/properties/${pid}/lock-events`, { method: 'POST', body: JSON.stringify({ source, events }) })), (d) => `Đã nhập ${d?.imported ?? 0} lượt mở khoá (trùng ${d?.duplicates ?? 0}), ${d?.signals ?? 0} dấu hiệu cần kiểm`);
}
export async function clearSignal(id: string, note: string) {
  return withNotice(run(() => api(`/occupancy-signals/${id}/clear`, { method: 'POST', body: JSON.stringify({ note }) })), () => ['Đã đóng dấu hiệu phòng có người ở', `Ghi chú: ${note}`]);
}
export async function scanIntegrity(pid: string) {
  return withNotice(run(() => api<{ businessDate: string; raised: number }>(`/properties/${pid}/occupancy-integrity/scan`, { method: 'POST' })), (d) => `Đã quét phòng trống có dấu hiệu sử dụng: ${d?.raised ?? 0} dấu hiệu mới`);
}
