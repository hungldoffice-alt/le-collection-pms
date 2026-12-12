'use server';
import { revalidatePath } from 'next/cache';
import type { PaymentRequest, SpaSlot } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';

type Result<T = unknown> = { error?: string; data?: T };

async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    const data = await fn();
    revalidatePath('/spa');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}

const post = <T>(path: string, body?: unknown) => api<T>(path, { method: 'POST', body: JSON.stringify(body ?? {}) });

export async function spaSlots(propertyId: string, serviceId: string, date: string, gender?: string): Promise<Result<{ slots: SpaSlot[] }>> {
  try {
    return { data: await api(`/properties/${propertyId}/spa/availability?serviceId=${serviceId}&date=${date}${gender ? `&gender=${gender}` : ''}`) };
  } catch (e) {
    if (e instanceof ApiError) return { error: e.message };
    throw e;
  }
}

export async function bookSpa(propertyId: string, body: Record<string, unknown>) {
  return run(() => post(`/properties/${propertyId}/spa/appointments`, body));
}

export async function setSpaStatus(id: string, status: string, reason?: string) {
  return run(() => post(`/spa-appointments/${id}/status`, { status, reason }));
}

export async function completeSpa(id: string, settlement: 'ROOM' | 'SPA', tip?: { amount: string; method: string }) {
  const t = tip && /^\d+$/.test(tip.amount) && tip.amount !== '0' ? { tipAmount: tip.amount, tipMethod: tip.method } : {};
  return run(() => post<{ folioId: string }>(`/spa-appointments/${id}/complete`, { settlement, ...t }));
}

/** Phase 125: ghi tip cho lịch đã xong (không vào folio, không phải doanh thu spa) */
export async function recordSpaTip(id: string, amount: string, method: string) {
  return run(() => post(`/spa-appointments/${id}/tip`, { amount, method }));
}

/** Thu tiền mặt đủ số dư rồi đóng folio vãng lai */
export async function payCashAndClose(folioId: string) {
  return run(async () => {
    const f = await api<{ totals: { balance: string } }>(`/folios/${folioId}`);
    if (BigInt(f.totals.balance) > 0n) await post(`/folios/${folioId}/payments`, { method: 'CASH', amount: f.totals.balance });
    return post(`/folios/${folioId}/close`);
  });
}

/** Tạo mã VietQR cho folio vãng lai, trả mã thanh toán để mở trang /pay */
export async function vietQr(folioId: string) {
  return run(() => post<PaymentRequest>(`/folios/${folioId}/payment-requests`));
}
