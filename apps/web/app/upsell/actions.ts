'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { tag, withNotice } from '@/lib/notice';

async function run<T>(fn: () => Promise<T>): Promise<{ error?: string; data?: T }> {
  try {
    const data = await fn();
    revalidatePath('/upsell');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const post = <T,>(path: string, body: unknown = {}) => api<T>(path, { method: 'POST', body: JSON.stringify(body) });
export const generateOffers = async (pid: string) => withNotice(run(() => post<{ created: number }>(`/properties/${pid}/upgrade-offers/generate`)), (d) => `Đã tạo ${d?.created ?? 0} lời mời nâng hạng`);
export const acceptOffer = async (id: string) => withNotice(run(() => post<{ room: string }>(`/upgrade-offers/${id}/accept`)), (d) => `Đã nhận nâng hạng, khách chuyển sang phòng ${d?.room ?? ''}`);
export const cancelOffer = async (id: string) => withNotice(run(() => post(`/upgrade-offers/${id}/cancel`)), (d) => `Đã huỷ lời mời nâng hạng${tag(d)}`);
