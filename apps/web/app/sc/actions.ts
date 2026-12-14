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

export async function createPeriod(propertyId: string, month: string, retainPct: number, basis: 'DAYS' | 'HOURS' = 'DAYS') {
  let id: string;
  try {
    id = (await send<{ id: string }>(`/properties/${propertyId}/sc-periods`, 'POST', { month, retainPct, basis })).id;
  } catch (e) {
    if (e instanceof ApiError) return { error: e.message };
    throw e;
  }
  redirect(`/sc?property=${propertyId}&period=${id}`);
}

export const saveEntries = async (periodId: string, entries: { employeeId: string; workDays: number; kpiPct: number; note?: string }[]) => run(() => send(`/sc-periods/${periodId}/entries`, 'PATCH', { entries }));
export const recompute = async (periodId: string) => run(() => send(`/sc-periods/${periodId}/recompute`, 'POST'));
export const approve = async (periodId: string) => run(() => send(`/sc-periods/${periodId}/approve`, 'POST'));
export const createEmployee = async (propertyId: string, body: Record<string, unknown>) => run(() => send(`/properties/${propertyId}/employees`, 'POST', body));
export const updateEmployee = async (id: string, body: Record<string, unknown>) => run(() => send(`/employees/${id}`, 'PATCH', body));

/** Phase 138: tip điện tử của khách (thu hộ nhân viên) và trọng số bộ phận khi chia theo giờ công */
export const recordTip = async (propertyId: string, body: { source: string; method: string; amount: string; ref?: string; employeeId?: string }) => run(() => send(`/properties/${propertyId}/guest-tips`, 'POST', body));
export const voidTip = async (id: string, reason: string) => run(() => send(`/guest-tips/${id}/void`, 'POST', { reason }));
export const saveWeights = async (propertyId: string, weights: { department: string; weightBp: number }[]) => run(() => send(`/properties/${propertyId}/sc-dept-weights`, 'PUT', { weights }));
