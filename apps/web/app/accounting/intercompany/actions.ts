'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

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
export const addIcRate = async (body: { providerPropertyId: string; service: string; itemKey?: string; unitPrice: string; receiverDept?: string; effectiveFrom: string }) => call('/intercompany/rates', body);
export const generateIc = async (body: { fromPropertyId: string; periodFrom: string; periodTo: string }) =>
  call<{ created: { invoiceNo: string; total: string }[]; skipped: { toPropertyId: string; reason: string }[] }>('/intercompany/invoices/generate', body);
export const issueIc = async (id: string) => call(`/intercompany/invoices/${id}/issue`, {});
export const voidIc = async (id: string, reason: string) => call(`/intercompany/invoices/${id}/void`, { reason });
