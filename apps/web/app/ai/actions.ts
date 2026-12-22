'use server';
import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { PROPERTY_COOKIE } from '@/lib/property-pages';
import type { AiSettingsInput, AiStatus } from './types';
import { withNotice } from '@/lib/notice';

const pidOf = async (pid?: string) => pid || (await cookies()).get(PROPERTY_COOKIE)?.value || '';

/** Nút AI nào hiện được ở cơ sở (theo cài đặt cơ sở và quyền tài khoản); null = không hỏi được, coi như tắt */
export async function aiStatus(propertyId?: string): Promise<AiStatus | null> {
  const pid = await pidOf(propertyId);
  if (!/^[A-Z0-9_]{2,40}$/.test(pid)) return null;
  try {
    return await api<AiStatus>(`/properties/${pid}/ai/status`);
  } catch (e) {
    if (e instanceof ApiError) return null;
    throw e;
  }
}

type R = { error?: string; data?: unknown };
async function run(fn: () => Promise<unknown>): Promise<R> {
  try {
    const data = await fn();
    revalidatePath('/admin/ai');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}

export const saveAiSettings = async (pid: string, body: AiSettingsInput) => withNotice(run(() => api(`/properties/${pid}/ai/settings`, { method: 'PUT', body: JSON.stringify(body) })), () => 'Đã lưu cài đặt AI của cơ sở');
export const pauseAllAi = async () => withNotice(run(() => api('/ai/settings/pause-all', { method: 'POST' })), () => 'Đã tạm dừng AI ở mọi cơ sở');
