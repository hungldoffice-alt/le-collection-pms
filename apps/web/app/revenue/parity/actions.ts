'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

type R = { error?: string };
const call = async (path: string, method: string, body?: unknown): Promise<R> => {
  try {
    await api(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
    revalidatePath('/revenue/parity');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
};
export const saveOtaRates = async (pid: string, rates: { roomTypeId: string; stayDate: string; channel: string; rate: string }[], source: 'MANUAL' | 'CSV') => call(`/properties/${pid}/parity/rates`, 'PUT', { rates, source });
export const ackParity = async (pid: string, id: string, note: string) => call(`/properties/${pid}/parity/alerts/${id}/ack`, 'POST', { note });
export const scanParity = async (pid: string) => call(`/properties/${pid}/parity/scan`, 'POST', {});
