'use server';
import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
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

export const updateProfile = async (id: string, body: Record<string, unknown>) => run(() => send(`/employees/${id}/profile`, 'PATCH', body));
export const createContract = async (id: string, body: Record<string, unknown>) => run(() => send(`/employees/${id}/contracts`, 'POST', body));
export const endContract = async (id: string, endDate: string) => run(() => send(`/contracts/${id}/end`, 'POST', { endDate }));
export const createShift = async (pid: string, body: Record<string, unknown>) => run(() => send(`/properties/${pid}/work-shifts`, 'POST', body));
export const updateShift = async (id: string, body: Record<string, unknown>) => run(() => send(`/work-shifts/${id}`, 'PATCH', body));
export const saveRoster = async (pid: string, cells: { employeeId: string; date: string; kind: 'SHIFT' | 'OFF' | null; shiftId?: string }[]) => run(() => send<{ saved: number; removed: number }>(`/properties/${pid}/roster`, 'PUT', { cells }));
export const copyWeek = async (pid: string, fromWeekStart: string, toWeekStart: string) => run(() => send<{ saved: number }>(`/properties/${pid}/roster/copy-week`, 'POST', { fromWeekStart, toWeekStart }));
export const setAttendance = async (pid: string, body: Record<string, unknown>) => run(() => send(`/properties/${pid}/attendance`, 'PUT', body));
export const saveAttendanceCode = async (code: string, body: Record<string, unknown>) => run(() => send(`/attendance-codes/${encodeURIComponent(code)}`, 'PUT', body));
export const requestLeave = async (body: Record<string, unknown>) => run(() => send('/leave-requests', 'POST', body));
export const myLeave = async (body: Record<string, unknown>) => run(() => send('/me/leave-requests', 'POST', body));
export const decideLeave = async (id: string, decision: 'APPROVE' | 'REJECT', note?: string) => run(() => send(`/leave-requests/${id}/decide`, 'POST', { decision, note }));
export const cancelLeave = async (id: string) => run(() => send(`/leave-requests/${id}/cancel`, 'POST'));
export const lockTimesheet = async (pid: string, month: string, lock: boolean) => run(() => send(`/properties/${pid}/timesheet/${lock ? 'lock' : 'unlock'}`, 'POST', { month }));
/** Chấm công: chuyển IP thật của máy nhân viên (do Caddy ghi) và vị trí (nếu điện thoại cho phép) để API kiểm tra điều kiện chấm công */
export const clock = async (action: 'IN' | 'OUT', loc?: { lat: number; lng: number; accuracy?: number }, checkpoint?: string) => {
  const h = await headers();
  const ip = (h.get('x-forwarded-for') ?? '').split(',')[0].trim() || h.get('x-real-ip') || '';
  return run(() => api<{ time: string; lateMinutes?: number; workedMinutes?: number; otRequestedMinutes?: number; nightRequestedMinutes?: number }>('/me/clock', { method: 'POST', body: JSON.stringify({ action, ...(loc ?? {}), ...(checkpoint ? { checkpoint } : {}) }), headers: ip ? { 'X-Forwarded-For': ip } : undefined }));
};
export const decideOt = async (id: string, otMinutes: number, nightMinutes: number, note?: string) => run(() => send(`/attendance/${id}/decide-ot`, 'POST', { otMinutes, nightMinutes, note }));
export const saveClockPolicy = async (pid: string, body: { enforce: boolean; allowedCidrs: string[]; lat?: number | null; lng?: number | null; radiusM?: number | null; allowedBssids?: string[]; requireCheckpoint?: boolean; maxAccuracyM?: number | null }) => run(() => send(`/properties/${pid}/clock-policy`, 'PUT', body));
export const grantComp = async (body: Record<string, unknown>) => run(() => send('/comp-leave', 'POST', body));
export const saveTraining = async (id: string | null, body: Record<string, unknown>) => run(() => send(id ? `/training/${id}` : '/training', id ? 'PUT' : 'POST', body));
export const deleteTraining = async (id: string) => run(() => send(`/training/${id}`, 'DELETE'));
export const certifySop = async (employeeId: string, body: Record<string, unknown>) => run(() => send(`/employees/${employeeId}/sop-certifications`, 'POST', body));
export const revokeSop = async (id: string, reason: string) => run(() => send(`/sop-certifications/${id}/revoke`, 'POST', { reason }));
