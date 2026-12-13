'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

const msg = (e: unknown) => {
  if (e instanceof ApiError) return Array.isArray(e.message) ? e.message.join(', ') : e.message;
  throw e;
};
async function run(fn: () => Promise<unknown>): Promise<{ error?: string }> {
  try {
    await fn();
    revalidatePath('/loyalty');
    return {};
  } catch (e) {
    return { error: msg(e) };
  }
}

/** Phase 131: tỉ lệ tích điểm theo bộ phận của một cơ sở (điểm cơ bản: 100 = 1% doanh thu) */
export async function saveLoyaltyRates(propertyId: string, rates: { usaliDept: string; rateBp: number }[]) {
  return run(() => api(`/properties/${propertyId}/loyalty-rates`, { method: 'PUT', body: JSON.stringify({ rates }) }));
}
export async function runLoyaltyScan() {
  return run(() => api('/loyalty/scan', { method: 'POST', body: '{}' }));
}
export type MemberRow = { guestId: string; fullName: string; phone: string; points: string; value: string; nextExpiry: { date: string; points: string } | null };
export async function lookupMember(phone: string): Promise<{ error?: string; rows?: MemberRow[] }> {
  try {
    return { rows: await api<MemberRow[]>(`/loyalty/lookup?phone=${encodeURIComponent(phone)}`) };
  } catch (e) {
    return { error: msg(e) };
  }
}

/** Phase 157: điểm bị giữ vì vượt trần tích điểm trong ngày */
export async function releaseVelocityHold(id: string, note: string) {
  return run(() => api(`/loyalty/velocity-holds/${id}/release`, { method: 'POST', body: JSON.stringify({ note }) }));
}
export async function rejectVelocityHold(id: string, note: string) {
  return run(() => api(`/loyalty/velocity-holds/${id}/reject`, { method: 'POST', body: JSON.stringify({ note }) }));
}
