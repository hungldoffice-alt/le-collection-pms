'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

async function run(fn: () => Promise<unknown>): Promise<{ error?: string }> {
  try {
    await fn();
    revalidatePath('/property-costs');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const post = (path: string, body: unknown) => api(path, { method: 'POST', body: JSON.stringify(body) });
export const addLease = async (pid: string, body: Record<string, unknown>) => run(() => post(`/properties/${pid}/leases`, body));
export const addReading = async (pid: string, body: Record<string, unknown>) => run(() => post(`/properties/${pid}/utility-readings`, body));
export const addInterCompany = async (body: Record<string, unknown>) => run(() => post('/intercompany-charges', body));
export const ackUtilityAlert = async (id: string, note: string) => run(() => post(`/utility-alerts/${id}/ack`, { note }));
