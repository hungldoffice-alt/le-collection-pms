'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { tag, withNotice } from '@/lib/notice';

const msg = (e: unknown) => {
  if (e instanceof ApiError) return Array.isArray(e.message) ? e.message.join(', ') : e.message;
  throw e;
};
async function run<T>(fn: () => Promise<T>): Promise<{ error?: string; data?: T }> {
  try {
    const data = await fn();
    revalidatePath('/liability');
    return { data };
  } catch (e) {
    return { error: msg(e) };
  }
}

/** Phase 133: hồ sơ sự cố khách: nháp → nộp (niêm phong) → phụ lục */
export async function createIncident(propertyId: string) {
  return withNotice(run(() => api<{ id: string }>(`/properties/${propertyId}/liability-incidents`, { method: 'POST', body: JSON.stringify({ occurredAt: new Date().toISOString() }) })), () => 'Đã mở hồ sơ sự cố mới (bản nháp)');
}
export async function saveIncident(id: string, body: Record<string, unknown>) {
  return withNotice(run(() => api<{ submitErrors: string[] }>(`/liability-incidents/${id}`, { method: 'PATCH', body: JSON.stringify(body) })), (d) => `Đã lưu nháp hồ sơ sự cố${d?.submitErrors?.length ? `, còn thiếu ${d.submitErrors.length} mục để nộp` : ', đủ thông tin để nộp'}`);
}
export async function submitIncident(id: string) {
  return withNotice(run(() => api(`/liability-incidents/${id}/submit`, { method: 'POST', body: '{}' })), (d) => [`Đã nộp và niêm phong hồ sơ sự cố${tag(d)}`, 'Từ giờ chỉ thêm được phụ lục.']);
}
export async function detachFile(id: string, mediaId: string) {
  return withNotice(run(() => api(`/liability-incidents/${id}/files/${mediaId}/detach`, { method: 'POST', body: '{}' })), () => 'Đã gỡ tệp khỏi hồ sơ sự cố');
}
export async function addAddendum(id: string, kind: string, body: string) {
  return withNotice(run(() => api(`/liability-incidents/${id}/addenda`, { method: 'POST', body: JSON.stringify({ kind, body }) })), () => 'Đã thêm phụ lục vào hồ sơ sự cố');
}
export type VerifyResult = { ok: boolean; sealOk: boolean; sealHash: string; files: { mediaId: string; where: string; ok: boolean; reason?: string }[]; checkedAt: string };
export async function verifyIncident(id: string) {
  try {
    return { data: await api<VerifyResult>(`/liability-incidents/${id}/verify`) };
  } catch (e) {
    return { error: msg(e) };
  }
}
