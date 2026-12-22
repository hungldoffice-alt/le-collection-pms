'use server';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { api, ApiError } from '@/lib/server-api';
import { methodVi, tag, vnd, withNotice } from '@/lib/notice';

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

export const saveEntries = async (periodId: string, entries: { employeeId: string; workDays: number; kpiPct: number; note?: string }[]) => withNotice(run(() => send(`/sc-periods/${periodId}/entries`, 'PATCH', { entries })), () => `Đã lưu ngày công, KPI của ${entries.length} nhân viên trong kỳ chia phí phục vụ`);
export const recompute = async (periodId: string) => withNotice(run(() => send(`/sc-periods/${periodId}/recompute`, 'POST')), (d) => `Đã tính lại kỳ chia phí phục vụ${tag(d)}`);
export const approve = async (periodId: string) => withNotice(run(() => send(`/sc-periods/${periodId}/approve`, 'POST')), (d) => `Đã duyệt kỳ chia phí phục vụ${tag(d)}`);
export const createEmployee = async (propertyId: string, body: Record<string, unknown>) => withNotice(run(() => send(`/properties/${propertyId}/employees`, 'POST', body)), (d) => `Đã thêm nhân viên${tag(d, body)}`);
export const updateEmployee = async (id: string, body: Record<string, unknown>) => withNotice(run(() => send(`/employees/${id}`, 'PATCH', body)), (d) => `Đã cập nhật nhân viên${tag(d, body)}`);

/** Phase 138: tip điện tử của khách (thu hộ nhân viên) và trọng số bộ phận khi chia theo giờ công */
export const recordTip = async (propertyId: string, body: { source: string; method: string; amount: string; ref?: string; employeeId?: string }) => withNotice(run(() => send(`/properties/${propertyId}/guest-tips`, 'POST', body)), () => `Đã ghi tiền tip ${vnd(body.amount)}, ${methodVi(body.method)}`);
export const voidTip = async (id: string, reason: string) => withNotice(run(() => send(`/guest-tips/${id}/void`, 'POST', { reason })), () => ['Đã huỷ khoản tip', `Lý do: ${reason}`]);
export const saveWeights = async (propertyId: string, weights: { department: string; weightBp: number }[]) => withNotice(run(() => send(`/properties/${propertyId}/sc-dept-weights`, 'PUT', { weights })), () => `Đã lưu trọng số chia phí phục vụ của ${weights.length} bộ phận`);
