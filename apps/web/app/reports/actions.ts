'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

export async function emailFlash(date?: string) {
  try {
    return { data: await api<{ ok: boolean; error?: string; recipients?: number }>('/reports/flash/email', { method: 'POST', body: JSON.stringify(date ? { date } : {}) }) };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}

type R<T> = { data?: T; error?: string };
async function call<T>(path: string, method: string, body?: unknown): Promise<R<T>> {
  try {
    const data = await api<T>(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
    revalidatePath('/reports/schedules');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}

export async function createSchedule(d: Record<string, unknown>) {
  return call<{ id: string }>('/me/report-schedules', 'POST', d);
}
export async function updateSchedule(id: string, d: Record<string, unknown>) {
  return call<{ id: string }>(`/me/report-schedules/${id}`, 'PATCH', d);
}
export async function deleteSchedule(id: string) {
  return call<{ ok: boolean }>(`/me/report-schedules/${id}`, 'DELETE');
}
export async function sendSchedule(id: string) {
  return call<{ ok: boolean; error?: string; rows?: number }>(`/me/report-schedules/${id}/send`, 'POST');
}
