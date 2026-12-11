'use server';
import { revalidatePath } from 'next/cache';
import type { Notice } from '@/lib/notice';
import { api, ApiError } from '@/lib/server-api';

export type NightAuditDone = { voucherNo: string; nextBusinessDate: string; summary?: { roomsOccupied?: number; roomsAvailable?: number; roomChargesPosted?: number; noShows?: number | unknown[]; occupancyPct?: string | number; roomRevenueTonight?: string; totals?: { gross?: string; paid?: string } } | null };
export async function runNightAudit(propertyId: string, markNoShows: boolean): Promise<{ error?: string; data?: NightAuditDone; notice?: Notice }> {
  let data: NightAuditDone;
  try {
    data = await api<NightAuditDone>(`/properties/${propertyId}/night-audit`, { method: 'POST', body: JSON.stringify({ markNoShows }) });
  } catch (e) {
    if (e instanceof ApiError) return { error: e.message };
    throw e;
  }
  revalidatePath('/night-audit');
  return { data: { voucherNo: data.voucherNo, nextBusinessDate: data.nextBusinessDate, summary: data.summary ?? null }, notice: { text: `Đã chốt ngày, chuyển sang ngày kinh doanh ${data.nextBusinessDate.split('-').reverse().join('/')}`, detail: `Chứng từ ${data.voucherNo}` } };
}
