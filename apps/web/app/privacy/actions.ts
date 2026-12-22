'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { withNotice } from '@/lib/notice';

type Result<T = unknown> = { error?: string; data?: T };
async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    const data = await fn();
    revalidatePath('/privacy');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}

export const anonymize = async (id: string, reason: string) => withNotice(run(() => api(`/privacy/guests/${id}/anonymize`, { method: 'POST', body: JSON.stringify({ reason }) })), () => ['Đã ẩn danh hồ sơ khách, không khôi phục được', `Lý do: ${reason}`]);
export const setConsent = async (id: string, consent: boolean) => withNotice(run(() => api(`/privacy/guests/${id}/consent`, { method: 'PUT', body: JSON.stringify({ consent }) })), () => `Đã ghi khách ${consent ? 'đồng ý' : 'rút đồng ý'} cho dùng dữ liệu cá nhân`);
export const retention = async (months: number, dryRun: boolean) => withNotice(run(() => api<{ cutoff: string; candidates: number; anonymized: number }>('/privacy/retention', { method: 'POST', body: JSON.stringify({ months, dryRun }) })), (d) => `${dryRun ? `Có ${d?.candidates ?? 0} hồ sơ khách quá ${months} tháng, chưa xoá gì` : `Đã ẩn danh ${d?.anonymized ?? 0} hồ sơ khách quá ${months} tháng`}`);
export const createPrivacyRequest = async (guestId: string, kind: string, channel: string, note: string) => withNotice(run(() => api('/privacy/requests', { method: 'POST', body: JSON.stringify({ guestId, kind, channel, note: note || undefined }) })), () => 'Đã ghi yêu cầu về dữ liệu cá nhân của khách');
export const completePrivacyRequest = async (id: string, resultNote: string) => withNotice(run(() => api(`/privacy/requests/${id}/complete`, { method: 'POST', body: JSON.stringify({ resultNote }) })), () => ['Đã hoàn tất yêu cầu về dữ liệu cá nhân', `Kết quả: ${resultNote}`]);
export const rejectPrivacyRequest = async (id: string, resultNote: string) => withNotice(run(() => api(`/privacy/requests/${id}/reject`, { method: 'POST', body: JSON.stringify({ resultNote }) })), () => ['Đã từ chối yêu cầu về dữ liệu cá nhân', `Lý do: ${resultNote}`]);
