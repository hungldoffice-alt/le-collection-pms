'use server';
import { revalidatePath } from 'next/cache';
import type { OccupantForm } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';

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
export const saveOccupants = async (reservationId: string, occupants: Record<string, unknown>[]) => run(() => api(`/reservations/${reservationId}/occupants`, { method: 'PUT', body: JSON.stringify({ occupants }) }));
export const markDeclared = async (propertyId: string, occupantIds: string[]) => run(() => api<{ marked: number }>(`/properties/${propertyId}/residence/declare`, { method: 'POST', body: JSON.stringify({ occupantIds }) }));
