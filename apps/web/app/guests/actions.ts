'use server';
import { revalidatePath } from 'next/cache';
import type { GuestRow } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { tag, withNotice } from '@/lib/notice';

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

export const updateGuest = async (id: string, body: Record<string, unknown>) => withNotice(run(() => send(`/guests/${id}`, 'PATCH', body)), (d) => `Đã lưu hồ sơ khách${tag(d, body)}`);
export const mergeGuests = async (id: string, fromIds: string[], reason?: string) => withNotice(run(() => send<{ merged: number; reservationsMoved: number }>(`/guests/${id}/merge`, 'POST', { fromIds, reason })), (d) => `Đã gộp ${d?.merged ?? 0} hồ sơ khách, chuyển ${d?.reservationsMoved ?? 0} đặt phòng`);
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
export const addGuestPref = async (id: string, body: { category: string; value: string; note?: string }) => withNotice(run(() => send(`/guests/${id}/preferences`, 'POST', body)), () => `Đã ghi sở thích, lưu ý của khách: ${body.value}`);
export const removeGuestPref = async (id: string, prefId: string, reason?: string) => withNotice(run(() => send(`/guests/${id}/preferences/${prefId}/remove`, 'POST', { reason })), () => 'Đã bỏ một sở thích, lưu ý của khách');
export const applyGuestTier = async (id: string) => withNotice(run(() => send<{ vip: string }>(`/guests/${id}/apply-tier`, 'POST', {})), (d) => `Đã nâng khách lên hạng ${d?.vip ?? ''}`);
