'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { timeOf, withNotice } from '@/lib/notice';

async function run<T>(fn: () => Promise<T>): Promise<{ error?: string; data?: T }> {
  try {
    const data = await fn();
    revalidatePath('/admin/maintenance');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const post = <T,>(path: string, body: unknown) => api<T>(path, { method: 'POST', body: JSON.stringify(body) });

/** Phase 145: lên lịch, kết thúc sớm, gia hạn, huỷ bảo trì */
export const scheduleMaintenance = async (body: { startsAt: string; durationMinutes: number; message: string; urgent?: boolean; urgentReason?: string }) => withNotice(run(() => post('/system/maintenance', body)), () => `Đã đặt lịch bảo trì ${body.urgent ? 'khẩn, bắt đầu ngay' : `lúc ${timeOf(body.startsAt)}`}, trong ${body.durationMinutes} phút`);
export const endMaintenance = async (id: string) => withNotice(run(() => post(`/system/maintenance/${id}/end`, {})), () => 'Đã kết thúc bảo trì, mọi người thao tác lại được');
export const cancelMaintenance = async (id: string, reason: string) => withNotice(run(() => post(`/system/maintenance/${id}/cancel`, { reason })), () => ['Đã huỷ lịch bảo trì', `Lý do: ${reason}`]);
export const extendMaintenance = async (id: string, minutes: number) => withNotice(run(() => post(`/system/maintenance/${id}/extend`, { minutes })), () => `Đã kéo dài bảo trì thêm ${minutes} phút`);
