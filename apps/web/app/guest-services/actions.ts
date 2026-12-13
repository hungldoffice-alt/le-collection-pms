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
export const createLost = async (body: { propertyId: string; location: string; roomNumber?: string; description: string; storedAt?: string; guestName?: string; category?: string; estimatedValue?: string }) => run(() => send('/lost-items', 'POST', body));
// Phase 149: chuỗi giao nhận
export const moveLost = async (id: string, body: { storedAt: string; note?: string }) => run(() => send(`/lost-items/${id}/move`, 'POST', body));
export const sealLost = async (id: string, body: { sealNo: string; storedAt: string }) => run(() => send(`/lost-items/${id}/seal`, 'POST', body));
export const unsealLost = async (id: string, reason: string) => run(() => send(`/lost-items/${id}/unseal`, 'POST', { reason }));
export const noteLost = async (id: string, kind: 'claim' | 'note', note: string) => run(() => send(`/lost-items/${id}/${kind}`, 'POST', { note }));
export const releaseLost = async (id: string, body: { outcome: 'RETURNED' | 'SHIPPED'; recipientName: string; idType?: string; idLast4?: string; carrier?: string; trackingNo?: string; note: string }) => run(() => send(`/lost-items/${id}/release`, 'POST', body));
export const disposeLost = async (id: string, body: { method: string; docRef?: string; note: string }) => run(() => send(`/lost-items/${id}/dispose`, 'POST', body));
export const refreshLost = async () => run(async () => true);
