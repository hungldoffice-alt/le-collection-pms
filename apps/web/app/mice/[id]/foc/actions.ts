'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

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
export const grantFoc = async (eventId: string, reservationRoomId: string, nights: string[], reason: string) => call(eventId, `/events/${eventId}/foc`, { reservationRoomId, nights, reason });
export const revokeFoc = async (eventId: string, grantId: string, reason: string) => call(eventId, `/events/${eventId}/foc/${grantId}/revoke`, { reason });
