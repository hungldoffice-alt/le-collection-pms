'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

type R<T = unknown> = { error?: string; data?: T };
async function run<T>(fn: () => Promise<T>): Promise<R<T>> {
  try {
    const data = await fn();
    revalidatePath('/prearrival');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}

/** Lấy liên kết nhận phòng trước (tạo nếu chưa có) để gửi tay qua hộp thư khách, email */
export const prearrivalLink = async (reservationId: string) => run(() => api<{ url: string; expiresAt: string }>(`/reservations/${reservationId}/prearrival-link`, { method: 'POST', body: '{}' }));
export const reviewPrearrival = async (id: string) => run(() => api(`/prearrival/${id}/review`, { method: 'POST', body: '{}' }));
