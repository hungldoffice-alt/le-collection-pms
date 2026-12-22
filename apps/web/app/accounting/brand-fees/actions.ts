'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { type Notice } from '@/lib/notice';

export async function saveRule(pid: string, body: Record<string, unknown>): Promise<{ error?: string; notice?: Notice }> {
  try {
    await api(`/brand-fees/rules/${pid}`, { method: 'PUT', body: JSON.stringify(body) });
    revalidatePath('/accounting/brand-fees');
    return { notice: { text: 'Đã lưu mức phí thương hiệu của cơ sở' } };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
