'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { dayOf, vnd, withNotice } from '@/lib/notice';

async function run<T>(fn: () => Promise<T>) {
  try {
    const data = await fn();
    revalidatePath('/breakfast');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}

export const breakfastCheck = async (propertyId: string, body: { reservationId: string; date: string; adults: number; children?: number; extraPrice?: string; note?: string }) =>
  withNotice(run(() => api(`/properties/${propertyId}/breakfast/checks`, { method: 'POST', body: JSON.stringify(body) })), () => `Đã ghi ăn sáng ngày ${dayOf(body.date)}: ${body.adults} người lớn${body.children ? `, ${body.children} trẻ em` : ''}${body.extraPrice && body.extraPrice !== '0' ? `, thu thêm ${vnd(body.extraPrice)}` : ''}`);
export const breakfastUncheck = async (id: string) => withNotice(run(() => api(`/breakfast-checks/${id}`, { method: 'DELETE' })), () => 'Đã bỏ lượt ghi ăn sáng');
