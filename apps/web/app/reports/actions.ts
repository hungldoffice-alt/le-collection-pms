'use server';
import { api, ApiError } from '@/lib/server-api';

export async function emailFlash(date?: string) {
  try {
    return { data: await api<{ ok: boolean; error?: string; recipients?: number }>('/reports/flash/email', { method: 'POST', body: JSON.stringify(date ? { date } : {}) }) };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
