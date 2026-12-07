'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

export async function setHkStatus(roomId: string, status: string): Promise<{ error?: string }> {
  try {
    await api(`/rooms/${roomId}/hk-status`, { method: 'POST', body: JSON.stringify({ status }) });
  } catch (e) {
    if (e instanceof ApiError) return { error: e.message };
    throw e;
  }
  revalidatePath('/hk');
  return {};
}
