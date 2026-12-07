'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { api, ApiError } from '@/lib/server-api';

type Result<T = unknown> = { error?: string; data?: T };
const send = <T>(path: string, method: string, body?: unknown) => api<T>(path, { method, body: JSON.stringify(body ?? {}) });

async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    const data = await fn();
    revalidatePath('/sc');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}

export async function createPeriod(propertyId: string, month: string, retainPct: number) {
  let id: string;
  try {
    id = (await send<{ id: string }>(`/properties/${propertyId}/sc-periods`, 'POST', { month, retainPct })).id;
  } catch (e) {
    if (e instanceof ApiError) return { error: e.message };
    throw e;
  }
  redirect(`/sc?property=${propertyId}&period=${id}`);
}

export const saveEntries = (periodId: string, entries: { employeeId: string; workDays: number; kpiPct: number; note?: string }[]) => run(() => send(`/sc-periods/${periodId}/entries`, 'PATCH', { entries }));
export const recompute = (periodId: string) => run(() => send(`/sc-periods/${periodId}/recompute`, 'POST'));
export const approve = (periodId: string) => run(() => send(`/sc-periods/${periodId}/approve`, 'POST'));
export const createEmployee = (propertyId: string, body: Record<string, unknown>) => run(() => send(`/properties/${propertyId}/employees`, 'POST', body));
export const updateEmployee = (id: string, body: Record<string, unknown>) => run(() => send(`/employees/${id}`, 'PATCH', body));
