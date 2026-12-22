'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { type Notice, vnd } from '@/lib/notice';

type R = { error?: string; notice?: Notice; message?: string };
const err = (e: unknown): R => {
  if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
  throw e;
};
export async function saveAttritionTerms(eventId: string, body: { contractedRoomNights?: number; allowableBp: number; minCatering?: string; cateringAllowableBp?: number; penaltyRate?: string; milestoneDays?: number[]; contractRef?: string; note?: string }): Promise<R> {
  try {
    await api(`/events/${eventId}/attrition`, { method: 'PUT', body: JSON.stringify(body) });
    revalidatePath(`/mice/${eventId}/attrition`);
    return { notice: { text: `Đã lưu điều khoản hụt phòng đoàn: cho phép giảm ${body.allowableBp / 100}%` } };
  } catch (e) {
    return err(e);
  }
}
export async function reviewAttritionNow(eventId: string): Promise<R> {
  try {
    const r = await api<{ reviewed: number; charged: string; message?: string }>(`/events/${eventId}/attrition/review`, { method: 'POST', body: '{}' });
    revalidatePath(`/mice/${eventId}/attrition`);
    return { message: r.message ?? `Đã soát ${r.reviewed} mốc, ghi ${Number(r.charged).toLocaleString('vi-VN')} ₫ vào folio tổng`, notice: { text: `Đã soát hụt phòng đoàn: ${r.reviewed} mốc, ghi ${vnd(r.charged)} vào folio tổng` } };
  } catch (e) {
    return err(e);
  }
}
