'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { dayOf, tag, vnd, withNotice } from '@/lib/notice';

type Result<T = unknown> = { error?: string; data?: T };
async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    const data = await fn();
    revalidatePath('/ar');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = <T>(path: string, method: string, body?: unknown) => api<T>(path, { method, body: JSON.stringify(body ?? {}) });

export const createCompany = async (body: Record<string, unknown>) => withNotice(run(() => send('/ar/companies', 'POST', body)), (d) => `Đã thêm công ty công nợ${tag(d, body)}`);
export const updateAccount = async (id: string, body: { creditLimit?: string | null; paymentTermDays?: number; billingEmail?: string; billingCurrency?: string }) => withNotice(run(() => send(`/ar/accounts/${id}`, 'PATCH', body)), () => `Đã lưu điều khoản công nợ${body.creditLimit ? `: hạn mức ${vnd(body.creditLimit)}` : ''}${body.paymentTermDays != null ? `, hạn thanh toán ${body.paymentTermDays} ngày` : ''}`);
export const createReceipt = async (body: { agentId: string; propertyId?: string; method: 'CASH' | 'BANK'; amount?: string; currency?: string; foreignAmount?: string; settledFxRate?: string; date: string; description?: string; autoApply?: boolean }) => withNotice(run(() => send('/ar/receipts', 'POST', body)), () => `Đã thu công nợ ${body.currency && body.currency !== 'VND' ? `${body.foreignAmount ?? ''} ${body.currency}` : vnd(body.amount)}, ${body.method === 'CASH' ? 'tiền mặt' : 'chuyển khoản'}, ngày ${dayOf(body.date)}`);
export const applyReceipt = async (id: string, allocations: { invoiceId: string; amount?: string; foreignAmount?: string }[]) => withNotice(run(() => send(`/ar/receipts/${id}/apply`, 'POST', { allocations })), () => `Đã phân bổ phiếu thu cho ${allocations.length} hoá đơn công nợ`);
/** Huỷ phiếu thu: gỡ cấn trừ (hoá đơn mở lại) và lập chứng từ đảo. finishOnly: chứng từ đã đảo từ trước, chỉ còn gỡ cấn trừ. */
export const cancelReceipt = async (id: string, body: { postingDate: string; reason: string }, info: { receiptNo: string; finishOnly?: boolean }) =>
  withNotice(run(() => send<{ cancelled: { voucherNo: string } | null }>(`/ar/receipts/${id}/cancel`, 'POST', body)), (d) =>
    info.finishOnly ? [`Đã gỡ cấn trừ của phiếu thu ${info.receiptNo}`, 'Hoá đơn đã cấn được mở lại'] : [`Đã huỷ phiếu thu ${info.receiptNo}${d?.cancelled ? `, chứng từ đảo ${d.cancelled.voucherNo}` : ''}`, 'Hoá đơn đã cấn được mở lại']);
/** Nhận một khoản thu ghi ở Kế toán theo cách cũ thành phiếu thu công nợ (không ghi thêm bút toán) */
export const adoptReceipt = async (body: { glEntryId: string; autoApply: boolean }, voucherNo: string) =>
  withNotice(run(() => send<{ applied: string; unapplied: string }>('/ar/unlinked-receipts/adopt', 'POST', body)), (d) => [
    `Đã nhận chứng từ ${voucherNo} thành phiếu thu công nợ`,
    d ? (d.applied !== '0' ? `Đã cấn hoá đơn ${vnd(d.applied)}${d.unapplied !== '0' ? `, còn ${vnd(d.unapplied)} chưa cấn trừ` : ''}` : `Chưa cấn hoá đơn nào: ${vnd(d.unapplied)} nằm ở tiền thu chưa cấn trừ`) : undefined,
  ]);
export const unapply = async (id: string) => withNotice(run(() => send(`/ar/allocations/${id}/unapply`, 'POST')), () => 'Đã gỡ phân bổ khỏi hoá đơn công nợ');
export const transferCityLedger = async (propertyId: string, items: { folioId: string; agentId?: string }[]) =>
  withNotice(run(() => send<{ done: number; failed: number; results: { folioId: string; ok: boolean; amount?: string; invoiceNo?: string; error?: string }[] }>(`/properties/${propertyId}/city-ledger-transfer`, 'POST', { items })), (d) => `Đã chuyển ${d?.done ?? 0} folio sang công nợ đối tác${d?.failed ? `, ${d.failed} folio chưa chuyển được` : ''}`);
/** Phase 141: chuyển hoá đơn công nợ VND còn mở sang ngoại tệ (tỷ giá ghi sổ cố định đến khi thu) */
export const convertInvoice = async (id: string, body: { currency: string; invoicedFxRate?: string; reason?: string }) => withNotice(run(() => send(`/ar/invoices/${id}/currency`, 'POST', body)), () => `Đã chuyển hoá đơn công nợ sang ${body.currency}${body.invoicedFxRate ? `, tỷ giá ${body.invoicedFxRate}` : ''}`);
