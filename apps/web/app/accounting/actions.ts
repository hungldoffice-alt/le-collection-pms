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

export const createEntry = async (body: Record<string, unknown>) => run(() => send<{ voucherNo: string }>('/accounting/entries', 'POST', body));
export const reverseEntry = async (id: string, postingDate: string, reason: string) => run(() => send<{ voucherNo: string }>(`/accounting/entries/${id}/reverse`, 'POST', { postingDate, reason }));
export const closePeriod = async (month: string) => run(() => send(`/accounting/periods/${month}/close`, 'POST'));
export const reopenPeriod = async (month: string, reason: string) => run(() => send(`/accounting/periods/${month}/reopen`, 'POST', { reason }));
export const createAccount = async (body: Record<string, unknown>) => run(() => send('/accounting/accounts', 'POST', body));
export const createSupplier = async (body: Record<string, unknown>) => run(() => send<{ code: string }>('/accounting/suppliers', 'POST', body));
export const updateSupplier = async (id: string, body: Record<string, unknown>) => run(() => send(`/accounting/suppliers/${id}`, 'PATCH', body));
export const createPurchaseInvoice = async (body: Record<string, unknown>) => run(() => send<{ total: string }>('/accounting/purchase-invoices', 'POST', body));
export const cancelPurchaseInvoice = async (id: string, postingDate: string, reason: string) => run(() => send(`/accounting/purchase-invoices/${id}/cancel`, 'POST', { postingDate, reason }));
export const attachNonCashRef = async (id: string, ref: string, paidAt: string) => run(() => send(`/accounting/purchase-invoices/${id}/non-cash-ref`, 'POST', { ref, paidAt }));
export const settle = async (body: Record<string, unknown>) => run(() => send<{ voucherNo: string }>('/accounting/settlements', 'POST', body));
export const fileVat = async (period: string) => run(() => send<{ payable: string; carryForward: string }>(`/accounting/vat-returns/${period}/file`, 'POST'));
export const revokeVat = async (period: string, reason: string) => run(() => send(`/accounting/vat-returns/${period}/revoke`, 'POST', { reason }));
export const approveVariance = async (id: string, reason: string) => run(() => send(`/accounting/purchase-invoices/${id}/approve-variance`, 'POST', { reason }));
export const settleCard = async (paymentId: string, body: { netSettled: string; settledOn: string; bankRef?: string }) => run(() => send<{ voucherNo: string | null; mdrFee: string }>(`/payments/${paymentId}/card-settlement`, 'POST', body));
export const setAgentFct = async (agentId: string, body: { isForeign: boolean; fctVatBp?: number; fctCitBp?: number; fctGrossUp?: boolean }) => run(() => send(`/sales-agents/${agentId}/fct`, 'PUT', body));
export const createFctInvoice = async (body: { propertyId: string; agentId: string; invoiceNo: string; invoiceDate: string; commission: string }) => run(() => send(`/fct/invoices`, 'POST', body));
export const importStatement = async (body: { bankAccount: string; lines: { transactionRef: string; valueDate: string; amount: string; description: string }[] }) => run(() => send<{ imported: number; duplicates: number; matched: number; unmatched: number }>('/bank-recon/import', 'POST', body));
export const autoMatchBank = async (bankAccount: string) => run(() => send<{ matched: number }>('/bank-recon/auto-match', 'POST', { bankAccount }));
export const matchStatementLine = async (id: string, glLineId: string) => run(() => send(`/bank-statement-lines/${id}/match`, 'POST', { glLineId }));
export const ignoreStatementLine = async (id: string, reason: string) => run(() => send(`/bank-statement-lines/${id}/ignore`, 'POST', { reason }));
export const unmatchStatementLine = async (id: string, reason: string) => run(() => send(`/bank-statement-lines/${id}/unmatch`, 'POST', { reason }));
export const setCashReserve = async (propertyId: string, amount: string | null) => run(() => send(`/properties/${propertyId}/cash-reserve`, 'PUT', { amount }));
