'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

type R = { error?: string; data?: unknown };
async function run(fn: () => Promise<unknown>): Promise<R> {
  try {
    const data = await fn();
    revalidatePath('/capex');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = (path: string, method: string, body: unknown) => api(path, { method, body: JSON.stringify(body) });
const base = (pid: string) => `/properties/${pid}/capex`;

export const createProject = async (pid: string, body: Record<string, unknown>) => run(() => send(base(pid), 'POST', body));
export const addMilestone = async (pid: string, id: string, body: Record<string, unknown>) => run(() => send(`${base(pid)}/${id}/milestones`, 'POST', body));
export const linkInvoice = async (pid: string, id: string, mid: string, purchaseInvoiceId: string) => run(() => send(`${base(pid)}/${id}/milestones/${mid}/invoice`, 'POST', { purchaseInvoiceId }));
export const certify = async (pid: string, id: string, mid: string, body: Record<string, unknown>) => run(() => send(`${base(pid)}/${id}/milestones/${mid}/certify`, 'POST', body));
export const setRooms = async (pid: string, id: string, rooms: { roomId: string; impact: string }[]) => run(() => send(`${base(pid)}/${id}/rooms`, 'PUT', { rooms }));
export const setStatus = async (pid: string, id: string, status: string, note?: string) => run(() => send(`${base(pid)}/${id}/status`, 'POST', { status, note }));
export const addSnag = async (pid: string, id: string, body: Record<string, unknown>) => run(() => send(`${base(pid)}/${id}/snags`, 'POST', body));
export const closeSnag = async (pid: string, id: string, sid: string, status: 'FIXED' | 'WAIVED', note: string) => run(() => send(`${base(pid)}/${id}/snags/${sid}/close`, 'POST', { status, note }));
export const releaseRetention = async (pid: string, id: string, note: string) => run(() => send(`${base(pid)}/${id}/retention/release`, 'POST', { note }));
