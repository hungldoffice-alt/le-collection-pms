'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { type Notice, tag, withNotice } from '@/lib/notice';

async function run(fn: () => Promise<unknown>): Promise<{ error?: string }> {
  try {
    await fn();
    revalidatePath('/spa/therapists');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}

export async function updateTherapist(id: string, body: Record<string, unknown>): Promise<{ error?: string; notice?: Notice }> {
  return withNotice(run(() => api(`/spa/therapists/${id}`, { method: 'PATCH', body: JSON.stringify(body) })), () => `Đã cập nhật kỹ thuật viên${tag(body)}`);
}

/** Phase 125: dịch vụ kỹ thuật viên được làm (bỏ chọn hết = làm được mọi dịch vụ) */
export async function setTherapistSkills(id: string, serviceIds: string[]): Promise<{ error?: string; notice?: Notice }> {
  return withNotice(run(() => api(`/spa/therapists/${id}/skills`, { method: 'PUT', body: JSON.stringify({ serviceIds }) })), () => `Đã lưu dịch vụ kỹ thuật viên làm được: ${serviceIds.length ? `${serviceIds.length} dịch vụ` : 'mọi dịch vụ'}`);
}

/** Phase 125: sức chứa (số giường) và hạng VIP của phòng trị liệu */
export async function updateSpaResource(id: string, body: { capacity?: number; isVip?: boolean; isActive?: boolean }): Promise<{ error?: string; notice?: Notice }> {
  return withNotice(run(() => api(`/spa/resources/${id}`, { method: 'PATCH', body: JSON.stringify(body) })), () => `Đã cập nhật phòng trị liệu${body.capacity != null ? `, ${body.capacity} giường` : ''}${body.isActive === false ? ', tạm ngừng dùng' : ''}`);
}
