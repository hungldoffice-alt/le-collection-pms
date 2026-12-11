'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import type { PaymentRequest } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';

type Result<T = unknown> = { error?: string; data?: T };
const post = <T>(path: string, body?: unknown) => api<T>(path, { method: 'POST', body: JSON.stringify(body ?? {}) });

async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    const data = await fn();
    revalidatePath('/fnb');
    return { data };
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

export const addItems = (checkId: string, items: { menuItemId: string; quantity: number; note?: string; course?: number; hold?: boolean }[]) => run(() => post(`/fnb-checks/${checkId}/items`, { items }));
export const sendKitchen = (checkId: string) => run(() => post(`/fnb-checks/${checkId}/send`));
export const fireCourse = (checkId: string, course: number) => run(() => post(`/fnb-checks/${checkId}/fire`, { course }));
export const voidItem = (itemId: string, reason: string) => run(() => post(`/fnb-check-items/${itemId}/void`, { reason }));
export const setDiscount = (checkId: string, pct: number, note?: string) => run(() => post(`/fnb-checks/${checkId}/discount`, { pct, note }));
export const reopenCheck = (checkId: string, reason: string) => run(() => post(`/fnb-checks/${checkId}/reopen`, { reason }));
export const settleCheck = (checkId: string, settlement: 'ROOM' | 'DIRECT', reservationId?: string) => run(() => post<{ folioId: string }>(`/fnb-checks/${checkId}/settle`, { settlement, reservationId }));

export const payCashAndClose = (folioId: string) =>
  run(async () => {
    const f = await api<{ totals: { balance: string } }>(`/folios/${folioId}`);
    if (BigInt(f.totals.balance) > 0n) await post(`/folios/${folioId}/payments`, { method: 'CASH', amount: f.totals.balance });
    return post(`/folios/${folioId}/close`);
  });

export const vietQr = (folioId: string) => run(() => post<PaymentRequest>(`/folios/${folioId}/payment-requests`));

export const splitCheck = (checkId: string, items: { itemId: string; quantity: number }[]) => run(() => post<{ id: string; number: string }>(`/fnb-checks/${checkId}/split`, { items }));
export const mergeCheck = (checkId: string, fromCheckId: string) => run(() => post(`/fnb-checks/${checkId}/merge`, { fromCheckId }));
export const arAgents = () => run(() => api<{ id: string; code: string; name: string }[]>('/fnb/ar-agents'));
export const payCheck = (checkId: string, payments: { method: string; amount: string; reference?: string; agentId?: string; voucherCode?: string }[]) => run(() => post<{ folioId: string; total: string; tendered: string; change: string }>(`/fnb-checks/${checkId}/pay`, { payments }));
export const openShift = (propertyId: string, openingFloat: string, outletId?: string) => run(() => post(`/properties/${propertyId}/shifts`, { openingFloat, outletId }));
export const closeShift = (id: string, countedCash: string, note?: string) => run(() => post(`/cashier-shifts/${id}/close`, { countedCash, note }));
