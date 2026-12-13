'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

async function run<T>(fn: () => Promise<T>): Promise<{ error?: string; data?: T }> {
  try {
    const data = await fn();
    revalidatePath('/accounting/tax-provision');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const post = <T,>(path: string, body?: unknown) => api<T>(path, { method: 'POST', body: JSON.stringify(body ?? {}) });

/** Phase 152: khoản điều chỉnh thu nhập tính thuế TNDN, huỷ có lý do; ghi nhận nhắc giữ tiền; chạy nhắc ngay */
export const addTaxAdjustment = async (body: { entityKey: string; fiscalYear: number; kind: 'ADD_BACK' | 'DEDUCT'; amount: string; reason: string; ref?: string }) => run(() => post('/finance/tax-provision/adjustments', body));
export const voidTaxAdjustment = async (id: string, reason: string) => run(() => post(`/finance/tax-provision/adjustments/${id}/void`, { reason }));
export const ackTaxFunding = async (id: string) => run(() => post(`/finance/tax-funding-alerts/${id}/ack`));
export const runTaxFunding = async () => run(() => post<{ alerted: number }>('/finance/tax-provision/check'));
