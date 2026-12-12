'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

type R = { error?: string };
const call = async (id: string, path: string, method: string, body: unknown): Promise<R> => {
  try {
    await api(path, { method, body: JSON.stringify(body) });
    revalidatePath(`/sales/contracts/${id}`);
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
};
export const saveTerms = async (id: string, body: { focPerPaid: number | null; focMaxPerGroup: number | null; tiers: { minRoomNights: number; rebateBp: number }[] }) => call(id, `/contracts/${id}/wholesale-terms`, 'PUT', body);
export const accrueRebate = async (id: string, period: string) => call(id, `/contracts/${id}/rebate-accruals`, 'POST', { period });
