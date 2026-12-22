'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { dayOf, tag, withNotice } from '@/lib/notice';

type Result<T = unknown> = { error?: string; data?: T };
async function run<T>(fn: () => Promise<T>, paths: string[] = []): Promise<Result<T>> {
  try {
    const data = await fn();
    for (const p of ['/guest-services', ...paths]) revalidatePath(p);
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = <T>(path: string, method: string, body?: unknown) => api<T>(path, { method, body: JSON.stringify(body ?? {}) });

export const bookService = async (resId: string, body: { serviceId: string; serviceDate: string; quantity?: number; note?: string }) => withNotice(run(() => send(`/reservations/${resId}/services`, 'POST', body), [`/reservations/${resId}`]), (d) => `Đã đặt dịch vụ${tag(d)} cho khách ngày ${dayOf(body.serviceDate)}, số lượng ${body.quantity ?? 1}`);
export const completeService = async (id: string, resId?: string) => withNotice(run(() => send(`/reservation-services/${id}/done`, 'POST'), resId ? [`/reservations/${resId}`] : []), (d) => `Đã làm xong dịch vụ${tag(d)} cho khách`);
export const cancelService = async (id: string, resId?: string) => withNotice(run(() => send(`/reservation-services/${id}/cancel`, 'POST'), resId ? [`/reservations/${resId}`] : []), (d) => `Đã huỷ dịch vụ${tag(d)} của khách`);
export const createLost = async (body: { propertyId: string; location: string; roomNumber?: string; description: string; storedAt?: string; guestName?: string; category?: string; estimatedValue?: string }) => withNotice(run(() => send('/lost-items', 'POST', body)), () => `Đã ghi đồ thất lạc "${body.description}"${body.roomNumber ? `, phòng ${body.roomNumber}` : `, ${body.location}`}`);
// Phase 149: chuỗi giao nhận
export const moveLost = async (id: string, body: { storedAt: string; note?: string }) => withNotice(run(() => send(`/lost-items/${id}/move`, 'POST', body)), (d) => `Đã chuyển đồ thất lạc${tag(d)} tới ${body.storedAt}`);
export const sealLost = async (id: string, body: { sealNo: string; storedAt: string }) => withNotice(run(() => send(`/lost-items/${id}/seal`, 'POST', body)), (d) => `Đã niêm phong đồ thất lạc${tag(d)}, số niêm phong ${body.sealNo}, cất tại ${body.storedAt}`);
export const unsealLost = async (id: string, reason: string) => withNotice(run(() => send(`/lost-items/${id}/unseal`, 'POST', { reason })), (d) => [`Đã mở niêm phong đồ thất lạc${tag(d)}`, `Lý do: ${reason}`]);
export const noteLost = async (id: string, kind: 'claim' | 'note', note: string) => withNotice(run(() => send(`/lost-items/${id}/${kind}`, 'POST', { note })), (d) => `Đã ghi ${kind === 'claim' ? 'có người nhận' : 'ghi chú'} cho đồ thất lạc${tag(d)}`);
export const releaseLost = async (id: string, body: { outcome: 'RETURNED' | 'SHIPPED'; recipientName: string; idType?: string; idLast4?: string; carrier?: string; trackingNo?: string; note: string }) => withNotice(run(() => send(`/lost-items/${id}/release`, 'POST', body)), (d) => `Đã ${body.outcome === 'SHIPPED' ? 'gửi' : 'trao'} đồ thất lạc${tag(d)} cho ${body.recipientName}${body.trackingNo ? `, vận đơn ${body.trackingNo}` : ''}`);
export const disposeLost = async (id: string, body: { method: string; docRef?: string; note: string }) => withNotice(run(() => send(`/lost-items/${id}/dispose`, 'POST', body)), (d) => [`Đã xử lý đồ thất lạc${tag(d)} hết hạn giữ`, `Ghi chú: ${body.note}`]);
export const refreshLost = async () => run(async () => true);
