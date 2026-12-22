'use server';
import { revalidatePath } from 'next/cache';
import type { PaymentRequest, SpaSlot } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { methodVi, timeOf, vnd, withNotice, type Notice } from '@/lib/notice';

type Result<T = unknown> = { error?: string; data?: T; notice?: Notice };
type Appt = { guestName?: string; startsAt?: string; price?: string; serviceName?: string; therapistName?: string; resourceName?: string } | null;
const SPA_VI: Record<string, string> = { BOOKED: 'đã đặt', CHECKED_IN: 'đã đón khách', IN_PROGRESS: 'đang làm', COMPLETED: 'đã xong', CANCELLED: 'đã huỷ', NO_SHOW: 'khách không đến' };
const guestAt = (a: Appt | undefined) => `${a?.guestName ? ` của khách ${a.guestName}` : ''}${a?.startsAt ? ` lúc ${timeOf(a.startsAt)}` : ''}`;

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
  return withNotice(run(() => post<Appt>(`/properties/${propertyId}/spa/appointments`, body)), (d) => [`Đã đặt lịch ${d?.serviceName ?? 'spa'}${guestAt(d)}`, [d?.therapistName && `Kỹ thuật viên ${d.therapistName}`, d?.resourceName, vnd(d?.price)].filter(Boolean).join(', ')]);
}

export async function setSpaStatus(id: string, status: string, reason?: string) {
  return withNotice(run(() => post<Appt>(`/spa-appointments/${id}/status`, { status, reason })), (d) => [`Lịch spa${guestAt(d)}: ${SPA_VI[status] ?? status}`, `Lý do: ${reason}`]);
}

export async function completeSpa(id: string, settlement: 'ROOM' | 'SPA', tip?: { amount: string; method: string }) {
  const t = tip && /^\d+$/.test(tip.amount) && tip.amount !== '0' ? { tipAmount: tip.amount, tipMethod: tip.method } : {};
  return withNotice(run(() => post<{ folioId: string; appointment?: Appt }>(`/spa-appointments/${id}/complete`, { settlement, ...t })), (d) => [`Đã làm xong dịch vụ spa${guestAt(d?.appointment)}`, `${vnd(d?.appointment?.price)} ${settlement === 'ROOM' ? 'đã ghi vào folio phòng' : 'chờ thu tại spa'}${t.tipAmount ? `, tip ${vnd(t.tipAmount)}` : ''}`]);
}

/** Phase 125: ghi tip cho lịch đã xong (không vào folio, không phải doanh thu spa) */
export async function recordSpaTip(id: string, amount: string, method: string) {
  return withNotice(run(() => post(`/spa-appointments/${id}/tip`, { amount, method })), () => `Đã ghi tip ${vnd(amount)}, ${methodVi(method)}`);
}

/** Thu tiền mặt đủ số dư rồi đóng folio vãng lai */
export async function payCashAndClose(folioId: string) {
  return withNotice(run(async () => {
    const f = await api<{ label?: string; totals: { balance: string } }>(`/folios/${folioId}`);
    if (BigInt(f.totals.balance) > 0n) await post(`/folios/${folioId}/payments`, { method: 'CASH', amount: f.totals.balance });
    await post(`/folios/${folioId}/close`);
    return { label: f.label ?? '', paid: BigInt(f.totals.balance) > 0n ? f.totals.balance : '0' };
  }), (d) => `${d?.paid === '0' ? 'Đã đóng' : `Đã thu ${vnd(d?.paid)} tiền mặt và đóng`} folio${d?.label ? ` ${d.label}` : ''}`);
}

/** Tạo mã VietQR cho folio vãng lai, trả mã thanh toán để mở trang /pay */
export async function vietQr(folioId: string) {
  return withNotice(run(() => post<PaymentRequest>(`/folios/${folioId}/payment-requests`)), (d) => ({ text: `Đã tạo mã VietQR ${vnd(d?.amount)}`, detail: `Mã thanh toán ${d?.paymentRef}. Đưa khách quét để trả tiền.` }));
}
