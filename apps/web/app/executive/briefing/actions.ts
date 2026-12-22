'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { monthOf, type Notice, vnd } from '@/lib/notice';

export async function setRevenueTarget(propertyId: string, month: string, amount: string): Promise<{ error?: string; notice?: Notice }> {
  try {
    await api('/bi/revenue-targets', { method: 'PUT', body: JSON.stringify({ propertyId, month, amount }) });
    revalidatePath('/executive/briefing');
    return { notice: { text: `Đã đặt mục tiêu doanh thu tháng ${monthOf(month)}: ${vnd(amount)}` } };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
