'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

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

export async function updateTherapist(id: string, body: Record<string, unknown>): Promise<{ error?: string }> {
  return run(() => api(`/spa/therapists/${id}`, { method: 'PATCH', body: JSON.stringify(body) }));
}

/** Phase 125: dịch vụ kỹ thuật viên được làm (bỏ chọn hết = làm được mọi dịch vụ) */
export async function setTherapistSkills(id: string, serviceIds: string[]): Promise<{ error?: string }> {
  return run(() => api(`/spa/therapists/${id}/skills`, { method: 'PUT', body: JSON.stringify({ serviceIds }) }));
}

/** Phase 125: sức chứa (số giường) và hạng VIP của phòng trị liệu */
export async function updateSpaResource(id: string, body: { capacity?: number; isVip?: boolean; isActive?: boolean }): Promise<{ error?: string }> {
  return run(() => api(`/spa/resources/${id}`, { method: 'PATCH', body: JSON.stringify(body) }));
}
