'use server';
import { api, ApiError } from '@/lib/server-api';

/** Phase 70: mã điểm chấm công đang hiệu lực của cơ sở */
export async function currentCheckpoint(pid: string): Promise<{ code?: string; secondsLeft?: number; error?: string }> {
  try {
    return await api<{ code: string; secondsLeft: number }>(`/properties/${encodeURIComponent(pid)}/clock-checkpoint`);
  } catch (e) {
    if (e instanceof ApiError) return { error: e.message };
    throw e;
  }
}
