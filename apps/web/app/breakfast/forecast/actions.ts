'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { dayOf, type Notice } from '@/lib/notice';

/** Phase 126: lập / tính lại dự báo ăn sáng cho một ngày phục vụ (bếp nhận ngay qua màn hình và webhook) */
export async function runBreakfastForecast(propertyId: string, date: string): Promise<{ error?: string; notice?: Notice }> {
  try {
    await api(`/properties/${propertyId}/breakfast/forecast`, { method: 'POST', body: JSON.stringify({ date }) });
    revalidatePath('/breakfast/forecast');
    return { notice: { text: `Đã tính dự báo ăn sáng ngày ${dayOf(date)}, bếp đã nhận` } };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}

/** Vé 2 phút để mở WebSocket; token đăng nhập vẫn ở cookie httpOnly */
export async function socketTicket(): Promise<string | null> {
  try {
    return (await api<{ ticket: string }>('/auth/socket-ticket', { method: 'POST' })).ticket;
  } catch {
    return null;
  }
}
