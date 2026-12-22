'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { dayOf, withNotice } from '@/lib/notice';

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
  return withNotice(run(() => api(`/statutory/profiles/${encodeURIComponent(entityKey)}`, { method: 'PUT', body: JSON.stringify(body) })), () => 'Đã lưu hồ sơ kê khai thuế của pháp nhân');
}
export async function runStatutory() {
  return withNotice(run(() => post('/statutory/run')), () => 'Đã cập nhật lịch thuế, bảo hiểm');
}
export async function completeObligation(id: string, receiptRef: string, note: string) {
  return withNotice(run(() => post(`/statutory-obligations/${id}/complete`, { receiptRef, ...(note.trim() ? { note: note.trim() } : {}) })), () => `Đã nộp xong nghĩa vụ, biên nhận ${receiptRef}`);
}
export async function obligationNotApplicable(id: string, reason: string) {
  return withNotice(run(() => post(`/statutory-obligations/${id}/not-applicable`, { reason })), () => ['Đã đánh dấu nghĩa vụ không áp dụng', `Lý do: ${reason}`]);
}
export async function changeObligationDue(id: string, dueDate: string, reason: string) {
  return withNotice(run(() => post(`/statutory-obligations/${id}/due-date`, { dueDate, reason })), () => [`Đã đổi hạn nộp sang ${dayOf(dueDate)}`, `Lý do: ${reason}`]);
}
export async function ackStatutoryAlert(id: string) {
  return withNotice(run(() => post(`/statutory-alerts/${id}/ack`)), () => 'Đã ghi nhận nhắc hạn nộp');
}
