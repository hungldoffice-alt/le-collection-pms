'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

async function run(fn: () => Promise<unknown>): Promise<{ error?: string; data?: unknown }> {
  try {
    const data = await fn();
    revalidatePath('/hr/headcount');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
export const setHeadcount = async (pid: string, department: string, approved: number) => run(() => api(`/properties/${pid}/headcount`, { method: 'PUT', body: JSON.stringify({ department, approved }) }));
export const scanHr = async (pid: string) => run(() => api(`/properties/${pid}/hr-alerts/scan`, { method: 'POST', body: '{}' }));
export const ackHr = async (pid: string, id: string) => run(() => api(`/properties/${pid}/hr-alerts/${id}/ack`, { method: 'POST', body: '{}' }));
