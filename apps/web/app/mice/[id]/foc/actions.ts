'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { withNotice } from '@/lib/notice';

type R = { error?: string };
const call = async (eventId: string, path: string, body: unknown): Promise<R> => {
  try {
    await api(path, { method: 'POST', body: JSON.stringify(body) });
    revalidatePath(`/mice/${eventId}/foc`);
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
};
export const grantFoc = async (eventId: string, reservationRoomId: string, nights: string[], reason: string) => withNotice(call(eventId, `/events/${eventId}/foc`, { reservationRoomId, nights, reason }), () => [`Đã cho miễn phí ${nights.length} đêm phòng của đoàn`, `Lý do: ${reason}`]);
export const revokeFoc = async (eventId: string, grantId: string, reason: string) => withNotice(call(eventId, `/events/${eventId}/foc/${grantId}/revoke`, { reason }), () => ['Đã thu hồi đêm phòng miễn phí của đoàn', `Lý do: ${reason}`]);
