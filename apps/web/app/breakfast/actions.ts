'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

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
  run(() => api(`/properties/${propertyId}/breakfast/checks`, { method: 'POST', body: JSON.stringify(body) }));
export const breakfastUncheck = async (id: string) => run(() => api(`/breakfast-checks/${id}`, { method: 'DELETE' }));
