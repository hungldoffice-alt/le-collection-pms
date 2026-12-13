'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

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

export const createCompany = async (body: Record<string, unknown>) => run(() => send('/ar/companies', 'POST', body));
export const updateAccount = async (id: string, body: { creditLimit?: string | null; paymentTermDays?: number; billingEmail?: string; billingCurrency?: string }) => run(() => send(`/ar/accounts/${id}`, 'PATCH', body));
export const createReceipt = async (body: { agentId: string; propertyId?: string; method: 'CASH' | 'BANK'; amount?: string; currency?: string; foreignAmount?: string; settledFxRate?: string; date: string; description?: string; autoApply?: boolean }) => run(() => send('/ar/receipts', 'POST', body));
export const applyReceipt = async (id: string, allocations: { invoiceId: string; amount?: string; foreignAmount?: string }[]) => run(() => send(`/ar/receipts/${id}/apply`, 'POST', { allocations }));
export const unapply = async (id: string) => run(() => send(`/ar/allocations/${id}/unapply`, 'POST'));
export const transferCityLedger = async (propertyId: string, items: { folioId: string; agentId?: string }[]) =>
  run(() => send<{ done: number; failed: number; results: { folioId: string; ok: boolean; amount?: string; invoiceNo?: string; error?: string }[] }>(`/properties/${propertyId}/city-ledger-transfer`, 'POST', { items }));
/** Phase 141: chuyển hoá đơn công nợ VND còn mở sang ngoại tệ (tỷ giá ghi sổ cố định đến khi thu) */
export const convertInvoice = async (id: string, body: { currency: string; invoicedFxRate?: string; reason?: string }) => run(() => send(`/ar/invoices/${id}/currency`, 'POST', body));
