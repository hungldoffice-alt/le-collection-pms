'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

type Result<T = unknown> = { error?: string; data?: T };
async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    const data = await fn();
    revalidatePath('/hr', 'layout');
    revalidatePath('/me');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = <T>(path: string, method: string, body?: unknown) => api<T>(path, { method, body: JSON.stringify(body ?? {}) });

export const updateProfile = (id: string, body: Record<string, unknown>) => run(() => send(`/employees/${id}/profile`, 'PATCH', body));
export const createContract = (id: string, body: Record<string, unknown>) => run(() => send(`/employees/${id}/contracts`, 'POST', body));
export const endContract = (id: string, endDate: string) => run(() => send(`/contracts/${id}/end`, 'POST', { endDate }));
export const createShift = (pid: string, body: Record<string, unknown>) => run(() => send(`/properties/${pid}/work-shifts`, 'POST', body));
export const updateShift = (id: string, body: Record<string, unknown>) => run(() => send(`/work-shifts/${id}`, 'PATCH', body));
export const saveRoster = (pid: string, cells: { employeeId: string; date: string; kind: 'SHIFT' | 'OFF' | null; shiftId?: string }[]) => run(() => send<{ saved: number; removed: number }>(`/properties/${pid}/roster`, 'PUT', { cells }));
export const copyWeek = (pid: string, fromWeekStart: string, toWeekStart: string) => run(() => send<{ saved: number }>(`/properties/${pid}/roster/copy-week`, 'POST', { fromWeekStart, toWeekStart }));
export const setAttendance = (pid: string, body: Record<string, unknown>) => run(() => send(`/properties/${pid}/attendance`, 'PUT', body));
export const requestLeave = (body: Record<string, unknown>) => run(() => send('/leave-requests', 'POST', body));
export const myLeave = (body: Record<string, unknown>) => run(() => send('/me/leave-requests', 'POST', body));
export const decideLeave = (id: string, decision: 'APPROVE' | 'REJECT', note?: string) => run(() => send(`/leave-requests/${id}/decide`, 'POST', { decision, note }));
export const cancelLeave = (id: string) => run(() => send(`/leave-requests/${id}/cancel`, 'POST'));
export const lockTimesheet = (pid: string, month: string, lock: boolean) => run(() => send(`/properties/${pid}/timesheet/${lock ? 'lock' : 'unlock'}`, 'POST', { month }));
export const clock = (action: 'IN' | 'OUT') => run(() => send<{ time: string; lateMinutes?: number; workedMinutes?: number }>('/me/clock', 'POST', { action }));
export const grantComp = (body: Record<string, unknown>) => run(() => send('/comp-leave', 'POST', body));
export const saveTraining = (id: string | null, body: Record<string, unknown>) => run(() => send(id ? `/training/${id}` : '/training', id ? 'PUT' : 'POST', body));
export const deleteTraining = (id: string) => run(() => send(`/training/${id}`, 'DELETE'));
