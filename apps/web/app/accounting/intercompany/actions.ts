'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { dayOf, tag, vnd, withNotice } from '@/lib/notice';

type R<T = unknown> = { error?: string; data?: T };
async function call<T>(path: string, body: unknown): Promise<R<T>> {
  try {
    const data = await api<T>(path, { method: 'POST', body: JSON.stringify(body) });
    revalidatePath('/accounting/intercompany');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
export const addIcRate = async (body: { providerPropertyId: string; service: string; itemKey?: string; unitPrice: string; receiverDept?: string; effectiveFrom: string }) => withNotice(call('/intercompany/rates', body), () => `Đã thêm giá nội bộ ${vnd(body.unitPrice)}, áp dụng từ ${dayOf(body.effectiveFrom)}`);
export const generateIc = async (body: { fromPropertyId: string; periodFrom: string; periodTo: string }) =>
  withNotice(call<{ created: { invoiceNo: string; total: string }[]; skipped: { toPropertyId: string; reason: string }[] }>('/intercompany/invoices/generate', body), (d) => `${d?.created.length ? `Đã lập ${d.created.length} hoá đơn nội bộ nháp` : 'Không có chứng từ mới để lập hoá đơn nội bộ'}, kỳ ${dayOf(body.periodFrom)} đến ${dayOf(body.periodTo)}`);
export const issueIc = async (id: string) => withNotice(call(`/intercompany/invoices/${id}/issue`, {}), (d) => `Đã phát hành hoá đơn nội bộ${tag(d)}`);
export const voidIc = async (id: string, reason: string) => withNotice(call(`/intercompany/invoices/${id}/void`, { reason }), (d) => [`Đã huỷ hoá đơn nội bộ${tag(d)}`, `Lý do: ${reason}`]);
