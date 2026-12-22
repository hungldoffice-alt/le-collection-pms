'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { tag, withNotice } from '@/lib/notice';

async function run(fn: () => Promise<unknown>): Promise<{ error?: string }> {
  try {
    await fn();
    revalidatePath('/reviews');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = (path: string, method: string, body: unknown) => api(path, { method, body: JSON.stringify(body) });
export const addReview = async (pid: string, body: Record<string, unknown>) => withNotice(run(() => send(`/properties/${pid}/reviews`, 'POST', body)), (d) => `Đã thêm đánh giá của khách${tag(d, body)}`);
export const draftResponse = async (id: string, draft: string) => withNotice(run(() => send(`/reviews/${id}/response`, 'PUT', { draft })), () => 'Đã lưu bản nháp trả lời đánh giá');
export const approveResponse = async (id: string) => withNotice(run(() => send(`/reviews/${id}/approve`, 'POST', {})), () => 'Đã duyệt câu trả lời đánh giá');
export const rejectResponse = async (id: string, reason: string) => withNotice(run(() => send(`/reviews/${id}/reject`, 'POST', { reason })), () => ['Đã trả lại câu trả lời đánh giá để sửa', `Lý do: ${reason}`]);
export const markPublished = async (id: string) => withNotice(run(() => send(`/reviews/${id}/published`, 'POST', {})), () => 'Đã đánh dấu câu trả lời đã đăng lên trang đánh giá');

// Phase 142: trung tâm danh tiếng, việc liên hệ khách đánh giá thấp
async function runHub<T>(fn: () => Promise<T>): Promise<{ error?: string; data?: T }> {
  try {
    const data = await fn();
    revalidatePath('/reviews/hub');
    revalidatePath('/reviews');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
export const recoveryOutreach = async (id: string, channel: string, note: string) => withNotice(runHub(() => send(`/reviews/${id}/outreach`, 'POST', { channel, note })), () => ['Đã ghi lần liên hệ khách đánh giá thấp', `Ghi chú: ${note}`]);
export const recoveryResolve = async (id: string, note: string) => withNotice(runHub(() => send(`/reviews/${id}/resolve`, 'POST', { note })), () => ['Đã xử lý xong đánh giá thấp', `Kết quả: ${note}`]);
export const tagReview = async (id: string, body: { reservationRef?: string | null; topics?: string[] }) => withNotice(runHub(() => send(`/reviews/${id}/tags`, 'PATCH', body)), () => 'Đã cập nhật chủ đề, đặt phòng gắn với đánh giá');
export const importReviews = async (pid: string, rows: Record<string, unknown>[]) =>
  withNotice(runHub(() => send(`/properties/${pid}/reviews/import`, 'POST', { rows }) as Promise<{ created: number; duplicates: number; recovery: number; errors: { row: number; message: string }[] }>), (d) => `Đã nhập ${d?.created ?? 0} đánh giá (trùng ${d?.duplicates ?? 0}), ${d?.recovery ?? 0} đánh giá thấp cần liên hệ${d?.errors?.length ? `, ${d.errors.length} dòng lỗi` : ''}`);
