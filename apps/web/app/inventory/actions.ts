'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

type Result<T = unknown> = { error?: string; data?: T };
async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    const data = await fn();
    revalidatePath('/inventory', 'layout');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = <T>(path: string, method: string, body?: unknown) => api<T>(path, { method, body: JSON.stringify(body ?? {}) });

export const createItem = (body: Record<string, unknown>) => run(() => send<{ code: string }>('/stock-items', 'POST', body));
export const updateItem = (id: string, body: Record<string, unknown>) => run(() => send(`/stock-items/${id}`, 'PATCH', body));
export const createWarehouse = (body: Record<string, unknown>) => run(() => send<{ code: string }>('/warehouses', 'POST', body));
export const createDoc = (body: Record<string, unknown>) => run(() => send<{ id: string; docNo: string }>('/stock-docs', 'POST', body));
export const cancelDoc = (id: string, reason: string) => run(() => send<{ docNo: string }>(`/stock-docs/${id}/cancel`, 'POST', { reason }));
export const createRequest = (body: Record<string, unknown>) => run(() => send<{ requestNo: string }>('/purchase-requests', 'POST', body));
export const decideRequest = (id: string, decision: 'APPROVE' | 'REJECT', note?: string) => run(() => send(`/purchase-requests/${id}/decide`, 'POST', { decision, note }));
export const cancelRequest = (id: string) => run(() => send(`/purchase-requests/${id}/cancel`, 'POST'));
export const createOrder = (body: Record<string, unknown>) => run(() => send<{ orderNo: string }>('/purchase-orders', 'POST', body));
export const cancelOrder = (id: string) => run(() => send(`/purchase-orders/${id}/cancel`, 'POST'));
export const receiveOrder = (id: string, body: Record<string, unknown>) => run(() => send<{ doc: { id: string; docNo: string } | null }>(`/purchase-orders/${id}/receive`, 'POST', body));
// Phase 113: ngân sách bộ phận, duyệt vượt
export const setBudget = (body: Record<string, unknown>) => run(() => send('/budgets', 'PUT', body));
export const budgetOverride = (id: string, decision: 'APPROVE' | 'REJECT', reason: string) => run(() => send(`/purchase-requests/${id}/budget-override`, 'POST', { decision, reason }));
// Phase 115: báo giá, ngoại lệ một nguồn
export const addQuote = (requestId: string, body: Record<string, unknown>) => run(() => send(`/purchase-requests/${requestId}/quotes`, 'POST', body));
export const withdrawQuote = (id: string) => run(() => send(`/purchase-quotes/${id}/withdraw`, 'POST'));
export const requestSoleSource = (body: Record<string, unknown>) => run(() => send('/sole-source-exceptions', 'POST', body));
export const decideSoleSource = (id: string, decision: 'APPROVE' | 'REJECT', note?: string) => run(() => send(`/sole-source-exceptions/${id}/decide`, 'POST', { decision, ...(note ? { note } : {}) }));
