'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { withNotice } from '@/lib/notice';

async function run<T>(fn: () => Promise<T>): Promise<{ error?: string; data?: T }> {
  try {
    const data = await fn();
    revalidatePath('/maintenance/locks');
    revalidatePath('/maintenance');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = <T,>(path: string, body: unknown, method = 'POST') => api<T>(path, { method, body: JSON.stringify(body) });

/** Phase 151: khai khoá theo phòng, nhập tín hiệu, xử lý xong lỗi khoá */
export const saveLock = async (pid: string, roomId: string, body: { deviceId: string; vendor?: string; isActive?: boolean }) => withNotice(run(() => send(`/properties/${pid}/locks/${roomId}`, body, 'PUT')), () => `Đã lưu khoá cửa, mã thiết bị ${body.deviceId}`);
export const addReading = async (pid: string, body: { roomNumber: string; batteryPct?: number }) => withNotice(run(() => send(`/properties/${pid}/locks/readings`, body)), () => `Đã ghi pin khoá phòng ${body.roomNumber}${body.batteryPct != null ? `: ${body.batteryPct}%` : ''}`);
export const importReadings = async (pid: string, csv: string) => withNotice(run(() => send<{ saved: number; errors: { row: number; message: string }[]; opened: number; escalated: number }>(`/properties/${pid}/locks/import`, { csv })), (d) => `Đã nhập ${d?.saved ?? 0} tín hiệu khoá, ${d?.opened ?? 0} lỗi mới${d?.errors?.length ? `, ${d.errors.length} dòng sai` : ''}`);
export const scanLocks = async (pid: string) => withNotice(run(() => send<{ opened: number; escalated: number }>(`/properties/${pid}/locks/scan`, {})), (d) => `Đã quét khoá cửa: ${d?.opened ?? 0} lỗi mới, ${d?.escalated ?? 0} lỗi chuyển kỹ thuật`);
export const clearFault = async (id: string, note: string) => withNotice(run(() => send(`/lock-faults/${id}/clear`, { note })), () => ['Đã xử lý xong lỗi khoá cửa', `Ghi chú: ${note}`]);
