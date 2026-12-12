'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

/** Phase 90: lễ tân bắt đầu trả phòng, gọi buồng phòng kiểm phòng (minibar, hư hỏng) */
export async function requestInspection(reservationId: string): Promise<{ error?: string }> {
  try {
    await api(`/reservations/${reservationId}/checkout-inspection`, { method: 'POST', body: '{}' });
  } catch (e) {
    if (e instanceof ApiError) return { error: e.message };
    throw e;
  }
  revalidatePath('/front-desk');
  return {};
}
