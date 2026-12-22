'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { dayOf, withNotice } from '@/lib/notice';

async function run(fn: () => Promise<unknown>): Promise<{ error?: string }> {
  try {
    await fn();
    revalidatePath('/fnb/food-cost');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}

/** Phase 126: rà giá vốn một tuần đã kết thúc (thứ Hai → Chủ nhật) */
export async function reviewFoodCostWeek(propertyId: string, weekFrom: string) {
  return withNotice(run(() => api(`/properties/${propertyId}/food-cost/reviews`, { method: 'POST', body: JSON.stringify({ weekFrom }) })), () => `Đã rà giá vốn tuần từ ${dayOf(weekFrom)}`);
}

/** Phase 126: giải trình tuần gắn cờ (chỉ một lần, lưu lại để kiểm tra sau) */
export async function explainFoodCost(id: string, explanation: string) {
  return withNotice(run(() => api(`/food-cost/reviews/${id}/explain`, { method: 'POST', body: JSON.stringify({ explanation }) })), () => ['Đã lưu giải trình giá vốn của tuần', explanation]);
}
