'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

type Result<T = unknown> = { error?: string; data?: T };
async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    const data = await fn();
    revalidatePath('/accounting');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = <T>(path: string, method: string, body?: unknown) => api<T>(path, { method, body: JSON.stringify(body ?? {}) });

export const createEntry = (body: Record<string, unknown>) => run(() => send<{ voucherNo: string }>('/accounting/entries', 'POST', body));
export const reverseEntry = (id: string, postingDate: string, reason: string) => run(() => send<{ voucherNo: string }>(`/accounting/entries/${id}/reverse`, 'POST', { postingDate, reason }));
export const closePeriod = (month: string) => run(() => send(`/accounting/periods/${month}/close`, 'POST'));
export const reopenPeriod = (month: string, reason: string) => run(() => send(`/accounting/periods/${month}/reopen`, 'POST', { reason }));
export const createAccount = (body: Record<string, unknown>) => run(() => send('/accounting/accounts', 'POST', body));
export const createSupplier = (body: Record<string, unknown>) => run(() => send<{ code: string }>('/accounting/suppliers', 'POST', body));
export const updateSupplier = (id: string, body: Record<string, unknown>) => run(() => send(`/accounting/suppliers/${id}`, 'PATCH', body));
export const createPurchaseInvoice = (body: Record<string, unknown>) => run(() => send<{ total: string }>('/accounting/purchase-invoices', 'POST', body));
export const cancelPurchaseInvoice = (id: string, postingDate: string, reason: string) => run(() => send(`/accounting/purchase-invoices/${id}/cancel`, 'POST', { postingDate, reason }));
export const attachNonCashRef = (id: string, ref: string, paidAt: string) => run(() => send(`/accounting/purchase-invoices/${id}/non-cash-ref`, 'POST', { ref, paidAt }));
export const settle = (body: Record<string, unknown>) => run(() => send<{ voucherNo: string }>('/accounting/settlements', 'POST', body));
export const fileVat = (period: string) => run(() => send<{ payable: string; carryForward: string }>(`/accounting/vat-returns/${period}/file`, 'POST'));
export const revokeVat = (period: string, reason: string) => run(() => send(`/accounting/vat-returns/${period}/revoke`, 'POST', { reason }));
export const approveVariance = (id: string, reason: string) => run(() => send(`/accounting/purchase-invoices/${id}/approve-variance`, 'POST', { reason }));
export const settleCard = (paymentId: string, body: { netSettled: string; settledOn: string; bankRef?: string }) => run(() => send<{ voucherNo: string | null; mdrFee: string }>(`/payments/${paymentId}/card-settlement`, 'POST', body));
export const setAgentFct = (agentId: string, body: { isForeign: boolean; fctVatBp?: number; fctCitBp?: number; fctGrossUp?: boolean }) => run(() => send(`/sales-agents/${agentId}/fct`, 'PUT', body));
export const createFctInvoice = (body: { propertyId: string; agentId: string; invoiceNo: string; invoiceDate: string; commission: string }) => run(() => send(`/fct/invoices`, 'POST', body));
export const importStatement = (body: { bankAccount: string; lines: { transactionRef: string; valueDate: string; amount: string; description: string }[] }) => run(() => send<{ imported: number; duplicates: number; matched: number; unmatched: number }>('/bank-recon/import', 'POST', body));
export const autoMatchBank = (bankAccount: string) => run(() => send<{ matched: number }>('/bank-recon/auto-match', 'POST', { bankAccount }));
export const matchStatementLine = (id: string, glLineId: string) => run(() => send(`/bank-statement-lines/${id}/match`, 'POST', { glLineId }));
export const ignoreStatementLine = (id: string, reason: string) => run(() => send(`/bank-statement-lines/${id}/ignore`, 'POST', { reason }));
export const unmatchStatementLine = (id: string, reason: string) => run(() => send(`/bank-statement-lines/${id}/unmatch`, 'POST', { reason }));
export const setCashReserve = (propertyId: string, amount: string | null) => run(() => send(`/properties/${propertyId}/cash-reserve`, 'PUT', { amount }));
