'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { tag, withNotice } from '@/lib/notice';

async function run<T>(fn: () => Promise<T>): Promise<{ error?: string; data?: T }> {
  try {
    const data = await fn();
    revalidatePath('/messages');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: e.message };
    throw e;
  }
}

export async function retryMessage(id: string) {
  return withNotice(run(() => api<{ status: string; error: string | null }>(`/guest-messages/${id}/retry`, { method: 'POST' })), (d) => d?.error ? `Gửi lại tin chưa được: ${d.error}` : 'Đã gửi lại tin cho khách');
}

export async function runNow(propertyId: string) {
  return withNotice(run(() => api<{ planned: { queued: number; skipped: number }; sent: number; failed: number; busy?: boolean }>(`/properties/${propertyId}/messaging/run`, { method: 'POST' })), (d) => `${d?.busy ? 'Lượt gửi trước còn đang chạy, chưa chạy thêm' : `Đã gửi ${d?.sent ?? 0} tin cho khách, xếp thêm ${d?.planned?.queued ?? 0} tin${d?.failed ? `, lỗi ${d.failed}` : ''}`}`);
}

export async function handleSurvey(id: string, note: string) {
  return withNotice(run(() => api(`/surveys/${id}/handle`, { method: 'POST', body: JSON.stringify({ note }) })), () => ['Đã xử lý phiếu khảo sát của khách', `Ghi chú: ${note}`]);
}

export async function saveTemplate(id: string, patch: { providerTemplate?: string; subject?: string; body?: string; isActive?: boolean }) {
  return withNotice(run(() => api(`/message-templates/${id}`, { method: 'PATCH', body: JSON.stringify(patch) })), (d) => `Đã lưu mẫu tin${tag(d)}${patch.isActive == null ? '' : patch.isActive ? ', đang bật' : ', đang tắt'}`);
}

/** Phase 30: liên kết đánh giá công khai mời khách hài lòng */
export async function saveReviewLinks(propertyId: string, links: Record<string, string>) {
  const body = Object.fromEntries(Object.entries(links).filter(([, v]) => v.trim()).map(([k, v]) => [k, v.trim()]));
  return withNotice(run(() => api(`/properties/${propertyId}/review-links`, { method: 'PUT', body: JSON.stringify(body) })), () => `Đã lưu ${Object.values(links).filter((v) => v.trim()).length} liên kết mời khách đánh giá`);
}
