'use server';
import { revalidatePath } from 'next/cache';
import type { GuestRow } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';

type Result<T = unknown> = { error?: string; data?: T };
async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    const data = await fn();
    revalidatePath('/guests', 'layout');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = <T>(path: string, method: string, body?: unknown) => api<T>(path, { method, body: JSON.stringify(body ?? {}) });

export const updateGuest = async (id: string, body: Record<string, unknown>) => run(() => send(`/guests/${id}`, 'PATCH', body));
export const mergeGuests = async (id: string, fromIds: string[], reason?: string) => run(() => send<{ merged: number; reservationsMoved: number }>(`/guests/${id}/merge`, 'POST', { fromIds, reason }));
/** Tìm khách cũ khi tạo đặt phòng */
export const lookupGuests = async (q: string): Promise<GuestRow[]> => {
  if (q.trim().length < 2) return [];
  try {
    return (await api<{ rows: GuestRow[] }>(`/guests?${new URLSearchParams({ q: q.trim() })}`)).rows.slice(0, 8);
  } catch {
    return [];
  }
};
export const revealGuestPii = async (id: string, reason: string) => run(() => send<{ idType: string | null; idNumber: string | null; phone: string | null; email: string | null }>(`/guests/${id}/pii`, 'POST', { reason }));
/** Phase 112: sở thích, dị ứng có cấu trúc; áp hạng gợi ý */
export const addGuestPref = async (id: string, body: { category: string; value: string; note?: string }) => run(() => send(`/guests/${id}/preferences`, 'POST', body));
export const removeGuestPref = async (id: string, prefId: string, reason?: string) => run(() => send(`/guests/${id}/preferences/${prefId}/remove`, 'POST', { reason }));
export const applyGuestTier = async (id: string) => run(() => send<{ vip: string }>(`/guests/${id}/apply-tier`, 'POST', {}));
