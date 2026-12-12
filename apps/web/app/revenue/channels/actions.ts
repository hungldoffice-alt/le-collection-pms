'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

type R = { error?: string; data?: unknown };
const call = async (path: string, method: string, body?: unknown): Promise<R> => {
  try {
    const data = await api(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
    revalidatePath('/revenue/channels');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
};
/** Phase 117: hoa hồng kênh, quy tắc đóng kênh theo công suất, đánh dấu đã đóng / mở lại trên kênh */
export const setCommission = async (pid: string, name: string, commissionBp: number | null) => call(`/properties/${pid}/channels/commission`, 'PUT', { name, commissionBp });
export const createRule = async (pid: string, body: { occupancyPct: number; minCommissionBp: number; action: 'CLOSE' | 'MIN_STAY'; minStay?: number; horizonDays?: number; note?: string }) => call(`/properties/${pid}/channel-throttle/rules`, 'POST', body);
export const deactivateRule = async (pid: string, id: string) => call(`/properties/${pid}/channel-throttle/rules/${id}/deactivate`, 'POST', {});
export const scanChannels = async (pid: string) => call(`/properties/${pid}/channel-throttle/scan`, 'POST', {});
export const markApplied = async (pid: string, ids: string[], kind: 'CLOSE' | 'LIFT') => call(`/properties/${pid}/channel-throttle/applied`, 'POST', { ids, kind });
