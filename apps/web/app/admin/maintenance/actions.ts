'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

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
export const scheduleMaintenance = async (body: { startsAt: string; durationMinutes: number; message: string; urgent?: boolean; urgentReason?: string }) => run(() => post('/system/maintenance', body));
export const endMaintenance = async (id: string) => run(() => post(`/system/maintenance/${id}/end`, {}));
export const cancelMaintenance = async (id: string, reason: string) => run(() => post(`/system/maintenance/${id}/cancel`, { reason }));
export const extendMaintenance = async (id: string, minutes: number) => run(() => post(`/system/maintenance/${id}/extend`, { minutes }));
