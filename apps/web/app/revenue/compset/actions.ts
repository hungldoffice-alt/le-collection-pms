'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

type R = { error?: string };
const call = async (path: string, method: string, body?: unknown): Promise<R> => {
  try {
    await api(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
    revalidatePath('/revenue/compset');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
};
export const addCompset = async (pid: string, name: string, reference: string) => call(`/properties/${pid}/compset`, 'POST', { name, reference: reference || undefined });
export const toggleCompset = async (pid: string, id: string, isActive: boolean) => call(`/properties/${pid}/compset/${id}`, 'PATCH', { isActive });
export const saveCompsetRates = async (pid: string, rates: { compsetId: string; stayDate: string; rate: string }[], source: 'MANUAL' | 'CSV') => call(`/properties/${pid}/compset/rates`, 'PUT', { rates, source });
