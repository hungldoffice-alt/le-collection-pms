'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

type Result<T = unknown> = { error?: string; data?: T };
async function run<T>(fn: () => Promise<T>, paths: string[] = []): Promise<Result<T>> {
  try {
    const data = await fn();
    for (const p of ['/guest-services', ...paths]) revalidatePath(p);
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = <T>(path: string, method: string, body?: unknown) => api<T>(path, { method, body: JSON.stringify(body ?? {}) });

export const bookService = async (resId: string, body: { serviceId: string; serviceDate: string; quantity?: number; note?: string }) => run(() => send(`/reservations/${resId}/services`, 'POST', body), [`/reservations/${resId}`]);
export const completeService = async (id: string, resId?: string) => run(() => send(`/reservation-services/${id}/done`, 'POST'), resId ? [`/reservations/${resId}`] : []);
export const cancelService = async (id: string, resId?: string) => run(() => send(`/reservation-services/${id}/cancel`, 'POST'), resId ? [`/reservations/${resId}`] : []);
export const createLost = async (body: { propertyId: string; location: string; roomNumber?: string; description: string; storedAt?: string; guestName?: string }) => run(() => send('/lost-items', 'POST', body));
export const closeLost = async (id: string, body: { status: 'RETURNED' | 'DISPOSED'; returnedTo?: string; note: string }) => run(() => send(`/lost-items/${id}/close`, 'POST', body));
