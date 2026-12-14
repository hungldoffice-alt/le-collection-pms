'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

type Result<T = unknown> = { error?: string; data?: T };
async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    const data = await fn();
    revalidatePath('/assets', 'layout');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = <T>(path: string, method: string, body?: unknown) => api<T>(path, { method, body: JSON.stringify(body ?? {}) });

export const createAsset = async (body: Record<string, unknown>) => run(() => send<{ code: string; voucherNo: string | null }>('/assets', 'POST', body));
export const updateAsset = async (id: string, body: Record<string, unknown>) => run(() => send(`/assets/${id}`, 'PATCH', body));
export const disposeAsset = async (id: string, body: Record<string, unknown>) => run(() => send<{ voucherNo: string | null }>(`/assets/${id}/dispose`, 'POST', body));
export const transferAsset = async (id: string, body: Record<string, unknown>) => run(() => send<{ voucherNo: string | null }>(`/assets/${id}/transfer`, 'POST', body));
export const runDepreciation = async (period: string, propertyId?: string) => run(() => send<{ runs: { propertyId: string; voucherNo: string | null; total: string; assets: number; skipped: { code: string; skip?: string }[] }[] }>('/assets/depreciation', 'POST', { period, ...(propertyId ? { propertyId } : {}) }));
export const reverseRun = async (id: string, date: string, reason: string) => run(() => send<{ reversal: string }>(`/assets/depreciation/runs/${id}/reverse`, 'POST', { date, reason }));
export const createTemplate = async (body: Record<string, unknown>) => run(() => send<{ code: string }>('/journal-templates', 'POST', body));
export const updateTemplate = async (id: string, body: Record<string, unknown>) => run(() => send(`/journal-templates/${id}`, 'PATCH', body));
export const postTemplate = async (id: string, body: Record<string, unknown>) => run(() => send<{ voucherNo: string }>(`/journal-templates/${id}/post`, 'POST', body));
export const createRule = async (body: Record<string, unknown>) => run(() => send<{ code: string }>('/allocation-rules', 'POST', body));
export const updateRule = async (id: string, body: Record<string, unknown>) => run(() => send(`/allocation-rules/${id}`, 'PATCH', body));
export const runRule = async (id: string, period: string) => run(() => send<{ voucherNo: string }>(`/allocation-rules/${id}/run`, 'POST', { period }));
