'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

type R = { error?: string };
const call = async (path: string, body: unknown): Promise<R> => {
  try {
    await api(path, { method: 'POST', body: JSON.stringify(body) });
    revalidatePath('/business-interruption');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
};
/** Phase 120: ghi / xác minh / gắn sự kiện / huỷ bản tin gián đoạn */
export const recordAdvisory = async (pid: string, body: Record<string, unknown>) => call(`/properties/${pid}/disruptions`, body);
export const verifyAdvisory = async (id: string) => call(`/disruptions/${id}/verify`, {});
export const linkAdvisory = async (id: string, forceMajeureEventId: string | null) => call(`/disruptions/${id}/link`, { forceMajeureEventId });
export const voidAdvisory = async (id: string, reason: string) => call(`/disruptions/${id}/void`, { reason });
