'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { type Notice } from '@/lib/notice';

/** Báo buồng phòng dọn gấp phòng của khách đến hôm nay */
export async function requestRushClean(reservationId: string): Promise<{ error?: string; notice?: Notice }> {
  try {
    const d = await api<{ rooms: string[]; alreadyRequested: boolean }>(`/reservations/${reservationId}/rush-clean`, { method: 'POST', body: '{}' });
    revalidatePath('/front-desk');
    return { notice: { text: `${d.alreadyRequested ? 'Đã có người báo' : 'Đã báo'} buồng phòng dọn gấp phòng ${d.rooms.join(', ')}` } };
  } catch (e) {
    if (e instanceof ApiError) return { error: e.message };
    throw e;
  }
}

/** Phase 90: lễ tân bắt đầu trả phòng, gọi buồng phòng kiểm phòng (minibar, hư hỏng) */
export async function requestInspection(reservationId: string): Promise<{ error?: string; notice?: Notice }> {
  try {
    await api(`/reservations/${reservationId}/checkout-inspection`, { method: 'POST', body: '{}' });
  } catch (e) {
    if (e instanceof ApiError) return { error: e.message };
    throw e;
  }
  revalidatePath('/front-desk');
  return { notice: { text: 'Đã báo buồng phòng kiểm phòng trước khi khách trả' } };
}
