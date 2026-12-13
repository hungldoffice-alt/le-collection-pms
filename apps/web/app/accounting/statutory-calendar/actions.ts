'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

async function run(fn: () => Promise<unknown>): Promise<{ error?: string }> {
  try {
    await fn();
    revalidatePath('/accounting/statutory-calendar');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}

const post = (path: string, body?: unknown) => api(path, { method: 'POST', body: JSON.stringify(body ?? {}) });

/** Phase 129: hồ sơ kê khai của pháp nhân (kỳ khai GTGT, TNCN, nhà thầu, BHXH, năm tài chính) */
export async function saveStatutoryProfile(entityKey: string, body: { vatPeriod: string; pitPeriod: string; fctEnabled: boolean; siEnabled: boolean; fiscalYearEndMonth: number; citRateBp?: number | null }) {
  return run(() => api(`/statutory/profiles/${encodeURIComponent(entityKey)}`, { method: 'PUT', body: JSON.stringify(body) }));
}
export async function runStatutory() {
  return run(() => post('/statutory/run'));
}
export async function completeObligation(id: string, receiptRef: string, note: string) {
  return run(() => post(`/statutory-obligations/${id}/complete`, { receiptRef, ...(note.trim() ? { note: note.trim() } : {}) }));
}
export async function obligationNotApplicable(id: string, reason: string) {
  return run(() => post(`/statutory-obligations/${id}/not-applicable`, { reason }));
}
export async function changeObligationDue(id: string, dueDate: string, reason: string) {
  return run(() => post(`/statutory-obligations/${id}/due-date`, { dueDate, reason }));
}
export async function ackStatutoryAlert(id: string) {
  return run(() => post(`/statutory-alerts/${id}/ack`));
}
