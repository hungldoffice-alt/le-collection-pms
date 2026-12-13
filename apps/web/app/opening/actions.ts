'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

type R = { error?: string; data?: unknown };
async function run(fn: () => Promise<unknown>): Promise<R> {
  try {
    const data = await fn();
    revalidatePath('/opening');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = (path: string, method: string, body?: unknown) => api(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
const p = (pid: string) => `/properties/${pid}`;

export const addReadinessItem = async (pid: string, body: { title: string; dueDate?: string; owner?: string }) => run(() => send(`${p(pid)}/readiness`, 'POST', body));
export const markReadinessDone = async (pid: string, id: string, evidenceNote: string) => run(() => send(`${p(pid)}/readiness/${id}/done`, 'POST', { evidenceNote }));
export const markReadinessNa = async (pid: string, id: string, reason: string) => run(() => send(`${p(pid)}/readiness/${id}/not-applicable`, 'POST', { reason }));
export const signReadiness = async (pid: string, id: string, note?: string) => run(() => send(`${p(pid)}/readiness/${id}/sign-off`, 'POST', { note }));
export const saveRampStages = async (pid: string, stages: { fromDate: string; capPct: number; note?: string }[]) => run(() => send(`${p(pid)}/ramp-up`, 'PUT', { stages }));
export const saveHiringPlan = async (pid: string, body: { department: string; needBy: string; targetHeadcount: number; note?: string }) => run(() => send(`${p(pid)}/preopening-hiring`, 'POST', body));
export const removeHiringPlan = async (pid: string, id: string) => run(() => send(`${p(pid)}/preopening-hiring/${id}`, 'DELETE'));
