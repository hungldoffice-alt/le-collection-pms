'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type { PaymentRequest } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';

import { vnd, type Notice } from '@/lib/notice';

type Result<T = unknown> = { error?: string; data?: T; notice?: Notice };
const post = <T>(path: string, body?: unknown) => api<T>(path, { method: 'POST', body: JSON.stringify(body ?? {}) });

async function run<T>(fn: () => Promise<T>, notice?: (data: T) => Notice | undefined): Promise<Result<T>> {
  try {
    const data = await fn();
    revalidatePath('/fnb');
    let n: Notice | undefined;
    try { n = notice?.(data); } catch { n = undefined; }
    return n ? { data, notice: n } : { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}

/** Mở order cho bàn trống (hoặc order không bàn cho room service) rồi chuyển sang màn hình order */
export async function openCheck(propertyId: string, outletId: string, body: { tableId?: string; covers?: number; reservationId?: string; guestName?: string }) {
  let id: string;
  try {
    id = (await post<{ id: string }>(`/fnb-outlets/${outletId}/checks`, body)).id;
  } catch (e) {
    if (e instanceof ApiError) return { error: e.message };
    throw e;
  }
  redirect(`/fnb?property=${propertyId}&outlet=${outletId}&check=${id}`);
}

export const addItems = async (checkId: string, items: { menuItemId: string; quantity: number; note?: string; course?: number; hold?: boolean }[]) => run(() => post(`/fnb-checks/${checkId}/items`, { items }), () => { const q = items.reduce((a, i) => a + i.quantity, 0); return { text: `Đã thêm ${q} món vào order` }; });
export const sendKitchen = async (checkId: string) => run(() => post(`/fnb-checks/${checkId}/send`), () => ({ text: 'Đã gửi order xuống bếp, bar' }));
export const fireCourse = async (checkId: string, course: number) => run(() => post(`/fnb-checks/${checkId}/fire`, { course }), () => ({ text: `Đã gọi ra món lượt ${course}` }));
export const voidItem = async (itemId: string, reason: string) => run(() => post(`/fnb-check-items/${itemId}/void`, { reason }), () => ({ text: 'Đã huỷ món' }));
export const cancelCheck = async (checkId: string) => run(() => post(`/fnb-checks/${checkId}/cancel`), () => ({ text: 'Đã huỷ order, bàn trống trở lại' }));
export const voidCheck = async (checkId: string, reason: string) => run(() => post(`/fnb-checks/${checkId}/void`, { reason }), () => ({ text: 'Đã huỷ cả order' }));
export const setDiscount = async (checkId: string, pct: number, note?: string) => run(() => post(`/fnb-checks/${checkId}/discount`, { pct, note }), () => ({ text: pct ? `Đã giảm giá ${pct}% cho bill` : 'Đã bỏ giảm giá' }));
export const reopenCheck = async (checkId: string, reason: string) => run(() => post(`/fnb-checks/${checkId}/reopen`, { reason }), () => ({ text: 'Đã mở lại bill' }));
export const settleCheck = async (checkId: string, settlement: 'ROOM' | 'DIRECT', reservationId?: string) => run(() => post<{ folioId: string }>(`/fnb-checks/${checkId}/settle`, { settlement, reservationId }), () => ({ text: settlement === 'ROOM' ? 'Đã chuyển bill vào phòng khách' : 'Đã chốt bill, chờ thanh toán' }));

export const payCashAndClose = async (folioId: string) =>
  run(async () => {
    const f = await api<{ totals: { balance: string } }>(`/folios/${folioId}`);
    if (BigInt(f.totals.balance) > 0n) await post(`/folios/${folioId}/payments`, { method: 'CASH', amount: f.totals.balance });
    return post(`/folios/${folioId}/close`);
  }, () => ({ text: 'Đã thu tiền mặt và đóng bill' }));

export const vietQr = async (folioId: string) => run(() => post<PaymentRequest>(`/folios/${folioId}/payment-requests`));

export const splitCheck = async (checkId: string, items: { itemId: string; quantity: number }[]) => run(() => post<{ id: string; number: string }>(`/fnb-checks/${checkId}/split`, { items }), (d) => ({ text: `Đã tách sang bill ${d.number}` }));
export const mergeCheck = async (checkId: string, fromCheckId: string) => run(() => post(`/fnb-checks/${checkId}/merge`, { fromCheckId }), () => ({ text: 'Đã gộp bill' }));
export const arAgents = async () => run(() => api<{ id: string; code: string; name: string }[]>('/fnb/ar-agents'));
export const payCheck = async (checkId: string, payments: { method: string; amount: string; reference?: string; agentId?: string; voucherCode?: string }[], memberPhone?: string) => run(() => post<{ folioId: string; total: string; tendered: string; change: string }>(`/fnb-checks/${checkId}/pay`, { payments, ...(memberPhone ? { memberPhone } : {}) }), (d) => ({ text: `Đã thanh toán ${vnd(d.total)}`, detail: d.change && d.change !== '0' ? `Trả lại khách ${vnd(d.change)}` : undefined }));
export const openShift = async (propertyId: string, openingFloat: string, outletId?: string, ackLogEntryIds?: string[]) => run(() => post(`/properties/${propertyId}/shifts`, { openingFloat, outletId, ackLogEntryIds }), () => ({ text: `Đã mở ca, tiền đầu ca ${vnd(openingFloat)}` }));
export const closeShift = async (id: string, countedCash: string, note?: string) => run(() => post(`/cashier-shifts/${id}/close`, { countedCash, note }), () => ({ text: 'Đã đóng ca' }));
