'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

type Result = { error?: string };
async function run(fn: () => Promise<unknown>): Promise<Result> {
  try {
    await fn();
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
  for (const p of ['/hotel-status', '/hk', '/front-desk', '/tape-chart']) revalidatePath(p);
  return {};
}
const post = (path: string, body: unknown = {}) => api(path, { method: 'POST', body: JSON.stringify(body) });

/** Thao tác ngay trên sơ đồ phòng; API vẫn kiểm vai trò, quyền và trạng thái từng thao tác */
export const roomHkStatus = async (roomId: string, status: string, extra?: { note?: string; until?: string }) => run(() => post(`/rooms/${roomId}/hk-status`, { status, ...extra }));
export const roomOutOfOrder = async (roomId: string, from: string, to: string, reason: string, ticketRef?: string) => run(() => post(`/rooms/${roomId}/out-of-order`, { from, to, reason, ticketRef: ticketRef || undefined }));
export const roomReturnToService = async (oooId: string) => run(() => post(`/out-of-orders/${oooId}/return`));
export const roomCheckIn = async (reservationId: string) => run(() => post(`/reservations/${reservationId}/check-in`));
export const roomCheckOut = async (reservationId: string) => run(() => post(`/reservations/${reservationId}/check-out`, { payments: [] }));
