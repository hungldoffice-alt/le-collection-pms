'use server';
import { revalidatePath } from 'next/cache';
import { headers } from 'next/headers';
import { api, ApiError } from '@/lib/server-api';
import type { RosterView } from '@/lib/api';
import { dayOf, monthOf, span, tag, withNotice } from '@/lib/notice';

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

export const updateProfile = async (id: string, body: Record<string, unknown>) => withNotice(run(() => send(`/employees/${id}/profile`, 'PATCH', body)), (d) => `Đã lưu hồ sơ nhân viên${tag(d, body)}`);
export const createContract = async (id: string, body: Record<string, unknown>) => withNotice(run(() => send(`/employees/${id}/contracts`, 'POST', body)), (d) => `Đã thêm hợp đồng lao động${tag(d, body)}`);
export const endContract = async (id: string, endDate: string) => withNotice(run(() => send(`/contracts/${id}/end`, 'POST', { endDate })), (d) => `Đã kết thúc hợp đồng lao động${tag(d)} từ ngày ${dayOf(endDate)}`);
export const createShift = async (pid: string, body: Record<string, unknown>) => withNotice(run(() => send(`/properties/${pid}/work-shifts`, 'POST', body)), (d) => `Đã thêm ca làm việc${tag(d, body)}`);
export const updateShift = async (id: string, body: Record<string, unknown>) => withNotice(run(() => send(`/work-shifts/${id}`, 'PATCH', body)), (d) => `Đã cập nhật ca làm việc${tag(d, body)}`);
export const saveRoster = async (pid: string, cells: { employeeId: string; date: string; kind: 'SHIFT' | 'OFF' | null; shiftId?: string }[]) => withNotice(run(() => send<{ saved: number; removed: number }>(`/properties/${pid}/roster`, 'PUT', { cells })), (d) => `Đã lưu lịch phân ca: ghi ${d?.saved ?? 0} ô, xoá ${d?.removed ?? 0} ô`);
/** Lịch ca của một tuần (chỉ đọc): dùng để chép lịch tuần trước vào các ô còn trống trước khi lưu */
export const weekRoster = async (pid: string, weekStart: string): Promise<Result<RosterView>> => {
  try {
    const to = new Date(Date.parse(`${weekStart}T00:00:00Z`) + 6 * 86400_000).toISOString().slice(0, 10);
    return { data: await api<RosterView>(`/properties/${pid}/roster?from=${weekStart}&to=${to}`) };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
};
export const setAttendance = async (pid: string, body: Record<string, unknown>) => withNotice(run(() => send(`/properties/${pid}/attendance`, 'PUT', body)), () => `Đã sửa chấm công ngày ${dayOf(body.date)}`);
export const requestLeave = async (body: Record<string, unknown>) => withNotice(run(() => send('/leave-requests', 'POST', body)), () => `Đã gửi đơn nghỉ phép${span(body)}`);
export const myLeave = async (body: Record<string, unknown>) => withNotice(run(() => send('/me/leave-requests', 'POST', body)), () => `Đã gửi đơn nghỉ phép của bạn${span(body)}, chờ duyệt`);
export const decideLeave = async (id: string, decision: 'APPROVE' | 'REJECT', note?: string) => withNotice(run(() => send(`/leave-requests/${id}/decide`, 'POST', { decision, note })), (d) => `Đã ${decision === 'APPROVE' ? 'duyệt' : 'từ chối'} đơn nghỉ phép${span(d)}`);
export const cancelLeave = async (id: string) => withNotice(run(() => send(`/leave-requests/${id}/cancel`, 'POST')), (d) => `Đã huỷ đơn nghỉ phép${span(d)}`);
export const lockTimesheet = async (pid: string, month: string, lock: boolean) => withNotice(run(() => send(`/properties/${pid}/timesheet/${lock ? 'lock' : 'unlock'}`, 'POST', { month })), () => `Đã ${lock ? 'khoá' : 'mở khoá'} bảng công tháng ${monthOf(month)}`);
/** Chấm công: chuyển IP thật của máy nhân viên (do Caddy ghi) và vị trí (nếu điện thoại cho phép) để API kiểm tra điều kiện chấm công */
export const clock = async (action: 'IN' | 'OUT', loc?: { lat: number; lng: number; accuracy?: number }, checkpoint?: string) => {
  const h = await headers();
  const ip = (h.get('x-forwarded-for') ?? '').split(',')[0].trim() || h.get('x-real-ip') || '';
  return withNotice(run(() => api<{ time: string; lateMinutes?: number; workedMinutes?: number; otRequestedMinutes?: number; nightRequestedMinutes?: number }>('/me/clock', { method: 'POST', body: JSON.stringify({ action, ...(loc ?? {}), ...(checkpoint ? { checkpoint } : {}) }), headers: ip ? { 'X-Forwarded-For': ip } : undefined })), (d) => `Đã chấm công ${action === 'IN' ? 'vào' : 'ra'} lúc ${d?.time ?? ''}`);
};
export const decideOt = async (id: string, otMinutes: number, nightMinutes: number, note?: string) => withNotice(run(() => send(`/attendance/${id}/decide-ot`, 'POST', { otMinutes, nightMinutes, note })), () => `Đã duyệt ${otMinutes} phút tăng ca, ${nightMinutes} phút ca đêm`);
export const saveClockPolicy = async (pid: string, body: { enforce: boolean; allowedCidrs: string[]; lat?: number | null; lng?: number | null; radiusM?: number | null; allowedBssids?: string[]; requireCheckpoint?: boolean; maxAccuracyM?: number | null }) => withNotice(run(() => send(`/properties/${pid}/clock-policy`, 'PUT', body)), () => `Đã lưu điều kiện chấm công: ${body.enforce ? 'bắt buộc đúng mạng, vị trí' : 'không bắt buộc'}`);
export const grantComp = async (body: Record<string, unknown>) => withNotice(run(() => send('/comp-leave', 'POST', body)), (d) => `Đã cấp nghỉ bù${tag(d, body)}`);
export const saveTraining = async (id: string | null, body: Record<string, unknown>) => withNotice(run(() => send(id ? `/training/${id}` : '/training', id ? 'PUT' : 'POST', body)), (d) => `Đã lưu khoá đào tạo${tag(d, body)}`);
export const deleteTraining = async (id: string) => withNotice(run(() => send(`/training/${id}`, 'DELETE')), () => 'Đã xoá khoá đào tạo');
export const certifySop = async (employeeId: string, body: Record<string, unknown>) => withNotice(run(() => send(`/employees/${employeeId}/sop-certifications`, 'POST', body)), (d) => `Đã cấp chứng nhận quy trình cho nhân viên${tag(d, body)}`);
export const revokeSop = async (id: string, reason: string) => withNotice(run(() => send(`/sop-certifications/${id}/revoke`, 'POST', { reason })), () => ['Đã thu hồi chứng nhận quy trình', `Lý do: ${reason}`]);
