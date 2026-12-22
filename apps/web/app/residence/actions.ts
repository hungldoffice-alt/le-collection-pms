'use server';
import { revalidatePath } from 'next/cache';
import type { OccupantForm } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { withNotice } from '@/lib/notice';

type Result<T = unknown> = { error?: string; data?: T };
async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    const data = await fn();
    revalidatePath('/residence');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}

export const loadOccupants = async (reservationId: string) => run(() => api<OccupantForm>(`/reservations/${reservationId}/occupants`));
export const saveOccupants = async (reservationId: string, occupants: Record<string, unknown>[]) => withNotice(run(() => api(`/reservations/${reservationId}/occupants`, { method: 'PUT', body: JSON.stringify({ occupants }) })), () => `Đã lưu thông tin khai báo của ${occupants.length} khách`);
export const markDeclared = async (propertyId: string, occupantIds: string[]) => withNotice(run(() => api<{ marked: number }>(`/properties/${propertyId}/residence/declare`, { method: 'POST', body: JSON.stringify({ occupantIds }) })), (d) => `Đã đánh dấu ${d?.marked ?? occupantIds.length} khách đã khai báo lưu trú`);
