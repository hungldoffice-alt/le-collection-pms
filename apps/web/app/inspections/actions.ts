'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

type R = { error?: string };
const err = (e: unknown): R => {
  if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
  throw e;
};
const call = async (path: string, method: string, body?: unknown): Promise<R> => {
  try {
    await api(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
    revalidatePath('/inspections');
    return {};
  } catch (e) {
    return err(e);
  }
};

export const createCheckpoint = async (pid: string, body: { code: string; name: string; kind: string; location?: string; frequency: string; requiresPhoto: boolean }) => call(`/properties/${pid}/inspections/checkpoints`, 'POST', body);
export const updateCheckpoint = async (pid: string, id: string, body: { isActive?: boolean; frequency?: string; requiresPhoto?: boolean }) => call(`/properties/${pid}/inspections/checkpoints/${id}`, 'PATCH', body);
export const rotateQr = async (pid: string, id: string) => call(`/properties/${pid}/inspections/checkpoints/${id}/rotate-qr`, 'POST');
export const ackAlert = async (pid: string, id: string, note: string) => call(`/properties/${pid}/inspections/alerts/${id}/ack`, 'POST', { note });

export async function recordInspection(token: string, body: { result: 'OK' | 'ABNORMAL'; photoAssetId?: string; readings?: Record<string, number | boolean>; failedItems?: string[]; notes?: string }): Promise<R & { result?: string; issues?: string[] }> {
  try {
    const r = await api<{ result: string; issues: string[] }>(`/inspections/scan/${encodeURIComponent(token)}/log`, { method: 'POST', body: JSON.stringify(body) });
    revalidatePath('/inspections');
    return { result: r.result, issues: r.issues };
  } catch (e) {
    return err(e);
  }
}

export async function socketTicket(): Promise<string | null> {
  try {
    return (await api<{ ticket: string }>('/auth/socket-ticket', { method: 'POST' })).ticket;
  } catch {
    return null;
  }
}
