'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

type R<T = unknown> = { error?: string; data?: T };
async function run<T>(fn: () => Promise<T>, revalidate = true): Promise<R<T>> {
  try {
    const data = await fn();
    if (revalidate) revalidatePath('/accounting/tax-rules');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
export const createTaxRule = async (body: Record<string, unknown>) => run(() => api('/accounting/tax-rules', { method: 'POST', body: JSON.stringify(body) }));
export const retireTaxRule = async (id: string) => run(() => api(`/accounting/tax-rules/${id}/retire`, { method: 'POST', body: '{}' }));
export type Split = { net: string; serviceCharge: string; excise: string; levy: string; vat: string; gross: string; serviceChargeBp: number; vatBp: number; exciseBp: number; revenueAccount: string | null; passThrough: boolean };
export const previewTax = async (propertyId: string, department: string, gross: string) =>
  run(() => api<{ on: string; rule: { describe: string } | null; split: Split }>(`/accounting/tax-rules/preview?propertyId=${encodeURIComponent(propertyId)}&department=${encodeURIComponent(department)}&gross=${gross}`), false);
