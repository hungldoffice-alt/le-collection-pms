'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type { FnbCheck, PaymentRequest } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';

import { methodVi, vnd, type Notice } from '@/lib/notice';

type Result<T = unknown> = { error?: string; data?: T; notice?: Notice };
const post = <T>(path: string, body?: unknown) => api<T>(path, { method: 'POST', body: JSON.stringify(body ?? {}) });

async function run<T>(fn: () => Promise<T>, notice?: (data: T) => Promise<Notice | undefined> | Notice | undefined): Promise<Result<T>> {
  try {
    const data = await fn();
    revalidatePath('/fnb');
    let n: Notice | undefined;
    try { n = await notice?.(data); } catch { n = undefined; }
    return n ? { data, notice: n } : { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}

/** "bill B-0012, bàn 5" cho câu báo; không đọc được thì chỉ "bill" */
async function bill(id: string) {
  const c = await api<FnbCheck>(`/fnb-checks/${id}`).catch(() => null);
  return { label: c ? `bill ${c.number}${c.table ? `, ${/^bàn/i.test(c.table.name) ? c.table.name : `bàn ${c.table.name}`}` : ''}` : 'bill', room: c?.inHouse ? `phòng ${c.inHouse.rooms.join(', ')}, đặt phòng ${c.inHouse.code}` : '', total: c?.totals.total };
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

export const addItems = async (checkId: string, items: { menuItemId: string; quantity: number; note?: string; course?: number; hold?: boolean }[]) => run(() => post(`/fnb-checks/${checkId}/items`, { items }), async () => { const q = items.reduce((a, i) => a + i.quantity, 0); const b = await bill(checkId); return { text: `Đã thêm ${q} món vào ${b.label}`, detail: b.total ? `Tổng bill ${vnd(b.total)}` : undefined }; });
export const sendKitchen = async (checkId: string) => run(() => post(`/fnb-checks/${checkId}/send`), async () => { const b = await bill(checkId); return { text: `Đã gửi ${b.label} xuống bếp, bar` }; });
export const fireCourse = async (checkId: string, course: number) => run(() => post(`/fnb-checks/${checkId}/fire`, { course }), async () => { const b = await bill(checkId); return { text: `Đã gọi ra món lượt ${course} của ${b.label}` }; });
export const voidItem = async (itemId: string, reason: string) => run(() => post(`/fnb-check-items/${itemId}/void`, { reason }), () => ({ text: 'Đã huỷ món khỏi bill', detail: `Lý do: ${reason}` }));
export const cancelCheck = async (checkId: string) => run(() => post(`/fnb-checks/${checkId}/cancel`), async () => { const b = await bill(checkId); return { text: `Đã huỷ ${b.label}, bàn trống trở lại` }; });
export const voidCheck = async (checkId: string, reason: string) => run(() => post(`/fnb-checks/${checkId}/void`, { reason }), async () => { const b = await bill(checkId); return { text: `Đã huỷ cả ${b.label}`, detail: `Lý do: ${reason}` }; });
export const setDiscount = async (checkId: string, pct: number, note?: string) => run(() => post(`/fnb-checks/${checkId}/discount`, { pct, note }), async () => { const b = await bill(checkId); return { text: pct ? `Đã giảm giá ${pct}% cho ${b.label}` : `Đã bỏ giảm giá của ${b.label}`, detail: b.total ? `Tổng bill ${vnd(b.total)}` : undefined }; });
export const reopenCheck = async (checkId: string, reason: string) => run(() => post(`/fnb-checks/${checkId}/reopen`, { reason }), async () => { const b = await bill(checkId); return { text: `Đã mở lại ${b.label}`, detail: `Lý do: ${reason}` }; });
export const settleCheck = async (checkId: string, settlement: 'ROOM' | 'DIRECT', reservationId?: string) => run(() => post<{ folioId: string }>(`/fnb-checks/${checkId}/settle`, { settlement, reservationId }), async () => { const b = await bill(checkId); return { text: settlement === 'ROOM' ? `Đã ghi ${b.label}${b.total ? `, ${vnd(b.total)}` : ''} vào ${b.room || 'phòng khách'}` : `Đã chốt ${b.label}${b.total ? `, ${vnd(b.total)}` : ''}, chờ thanh toán` }; });

export const payCashAndClose = async (folioId: string) =>
  run(async () => {
    const f = await api<{ label?: string; totals: { balance: string } }>(`/folios/${folioId}`);
    if (BigInt(f.totals.balance) > 0n) await post(`/folios/${folioId}/payments`, { method: 'CASH', amount: f.totals.balance });
    await post(`/folios/${folioId}/close`);
    return { label: f.label ?? '', paid: BigInt(f.totals.balance) > 0n ? f.totals.balance : '0' };
  }, (d) => ({ text: `${d.paid === '0' ? 'Đã đóng' : `Đã thu ${vnd(d.paid)} tiền mặt và đóng`} bill${d.label ? ` ${d.label}` : ''}` }));

export const vietQr = async (folioId: string) => run(() => post<PaymentRequest>(`/folios/${folioId}/payment-requests`), (d) => ({ text: `Đã tạo mã VietQR ${vnd(d.amount)}`, detail: `Mã thanh toán ${d.paymentRef}. Đưa khách quét để trả tiền.` }));

export const splitCheck = async (checkId: string, items: { itemId: string; quantity: number }[]) => run(() => post<{ id: string; number: string }>(`/fnb-checks/${checkId}/split`, { items }), (d) => ({ text: `Đã tách ${items.reduce((a, i) => a + i.quantity, 0)} món sang bill ${d.number}` }));
export const moveTable = async (checkId: string, tableId: string) => run(() => post(`/fnb-checks/${checkId}/transfer`, { tableId }), async () => { const b = await bill(checkId); return { text: `Đã chuyển sang bàn mới: ${b.label}` }; });
export const mergeCheck = async (checkId: string, fromCheckId: string) => run(() => post(`/fnb-checks/${checkId}/merge`, { fromCheckId }), async () => { const b = await bill(checkId); return { text: `Đã gộp vào ${b.label}`, detail: b.total ? `Tổng bill ${vnd(b.total)}` : undefined }; });
export const arAgents = async () => run(() => api<{ id: string; code: string; name: string }[]>('/fnb/ar-agents'));
export const payCheck = async (checkId: string, payments: { method: string; amount: string; reference?: string; agentId?: string; voucherCode?: string }[], memberPhone?: string) => run(() => post<{ folioId: string; total: string; tendered: string; change: string }>(`/fnb-checks/${checkId}/pay`, { payments, ...(memberPhone ? { memberPhone } : {}) }), async (d) => { const b = await bill(checkId); return { text: `Đã thu ${vnd(d.total)} của ${b.label}`, detail: `${payments.map((p) => `${vnd(p.amount)} ${methodVi(p.method)}`).join(', ')}${d.change && d.change !== '0' ? `. Trả lại khách ${vnd(d.change)}` : ''}` }; });
export const openShift = async (propertyId: string, openingFloat: string, outletId?: string, ackLogEntryIds?: string[]) => run(() => post(`/properties/${propertyId}/shifts`, { openingFloat, outletId, ackLogEntryIds }), () => ({ text: `Đã mở ca, tiền đầu ca ${vnd(openingFloat)}` }));
export const closeShift = async (id: string, countedCash: string, note?: string) => run(() => post(`/cashier-shifts/${id}/close`, { countedCash, note }), () => ({ text: `Đã đóng ca, đếm được ${vnd(countedCash)} tiền mặt`, detail: note }));
