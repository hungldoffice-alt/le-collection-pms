'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import type { AiModeState, Avail } from './types';
import { tag, timeOf, vnd, withNotice } from '@/lib/notice';

type R<T = unknown> = { error?: string; data?: T };
async function run<T>(fn: () => Promise<T>, revalidate = true): Promise<R<T>> {
  try {
    const data = await fn();
    if (revalidate) revalidatePath('/guest-inbox');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = <T = unknown>(path: string, body?: unknown) => api<T>(path, { method: 'POST', body: JSON.stringify(body ?? {}) });
const c = (id: string) => `/guest-conversations/${id}`;

export const replyConvo = async (id: string, text: string) => withNotice(run(() => send(`${c(id)}/reply`, { text })), () => 'Đã gửi tin trả lời khách');
export const noteConvo = async (id: string, text: string) => withNotice(run(() => send(`${c(id)}/note`, { text })), () => 'Đã lưu ghi chú nội bộ, khách không thấy');
export const setConvoStatus = async (id: string, status: string) => withNotice(run(() => send(`${c(id)}/status`, { status })), () => `Đã ${status === 'CLOSED' ? 'đóng' : status === 'OPEN' ? 'mở lại' : 'đổi trạng thái'} hội thoại với khách`);
export const assignConvo = async (id: string, body: { propertyId?: string | null; toMe?: boolean }) => withNotice(run(() => send(`${c(id)}/assign`, body)), () => `Đã ${body.toMe ? 'nhận hội thoại về bạn' : 'chuyển hội thoại sang cơ sở khác'}`);
export const linkConvo = async (id: string, guestId: string) => withNotice(run(() => send(`${c(id)}/link`, { guestId })), (d) => `Đã gắn hội thoại với hồ sơ khách${tag(d)}`);
export const unlinkConvo = async (id: string) => withNotice(run(() => send(`${c(id)}/unlink`)), () => 'Đã bỏ gắn hội thoại với hồ sơ khách');
export const optOutConvo = async (id: string) => withNotice(run(() => send(`${c(id)}/opt-out`)), () => 'Đã ghi khách không nhận tin quảng cáo');
export const convoAvailability = async (id: string, q: { propertyId: string; checkIn: string; checkOut: string }) =>
  run(() => api<Avail[]>(`${c(id)}/availability?${new URLSearchParams(q)}`), false);
export const createHold = async (body: Record<string, unknown>) =>
  withNotice(run(() => send<{ id: string; reservationCode: string; payUrl: string; expiresAt: string; deposit: string; sent: boolean | null; sendError: string | null }>('/soft-holds', body)), (d) => [`Đã giữ phòng ${d?.reservationCode ?? ''} tới ${timeOf(d?.expiresAt)}, cọc ${vnd(d?.deposit)}`, d?.sent ? 'Đã gửi liên kết thanh toán cho khách.' : 'Chưa gửi được liên kết cho khách, hãy chép và gửi tay.']);
export const releaseHold = async (id: string, reason: string) => withNotice(run(() => send(`/soft-holds/${id}/release`, { reason })), () => ['Đã nhả phòng đang giữ', `Lý do: ${reason}`]);
export const setAiMode = async (id: string, mode: 'AI' | 'HUMAN') => withNotice(run(() => send<AiModeState>(`${c(id)}/ai-mode`, { mode })), () => mode === 'AI' ? 'Lễ tân AI trả lời hội thoại này' : 'Nhân viên trả lời hội thoại này, AI đã dừng');
