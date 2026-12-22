'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { dayOf, HK_VI, withNotice } from '@/lib/notice';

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

const label = (room?: string) => (room ? `Phòng ${room}` : 'Phòng');
/** Thao tác ngay trên sơ đồ phòng; API vẫn kiểm vai trò, quyền và trạng thái từng thao tác */
export const roomHkStatus = async (roomId: string, status: string, extra?: { note?: string; until?: string }, room?: string) => withNotice(run(() => post(`/rooms/${roomId}/hk-status`, { status, ...extra })), () => `${label(room)} chuyển sang "${HK_VI[status] ?? status}"`);
export const roomOutOfOrder = async (roomId: string, from: string, to: string, reason: string, ticketRef?: string, room?: string) => withNotice(run(() => post(`/rooms/${roomId}/out-of-order`, { from, to, reason, ticketRef: ticketRef || undefined })), () => [`${label(room)} khoá để sửa, ${dayOf(from)} đến ${dayOf(to)}`, `Lý do: ${reason}`]);
export const roomReturnToService = async (oooId: string, room?: string) => withNotice(run(() => post(`/out-of-orders/${oooId}/return`)), () => `${label(room)} đã sửa xong, bán lại được`);
export const roomCheckIn = async (reservationId: string, room?: string) => withNotice(run(() => post(`/reservations/${reservationId}/check-in`)), () => `Đã nhận phòng${room ? ` ${room}` : ''} cho khách`);
export const roomCheckOut = async (reservationId: string, room?: string) => withNotice(run(() => post(`/reservations/${reservationId}/check-out`, { payments: [] })), () => [`Đã trả phòng${room ? ` ${room}` : ''}`, 'Phòng chuyển sang Bẩn để buồng phòng dọn.']);
