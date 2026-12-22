'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { dayOf, deptVi, tag, withNotice } from '@/lib/notice';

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

export const addReadinessItem = async (pid: string, body: { title: string; dueDate?: string; owner?: string }) => withNotice(run(() => send(`${p(pid)}/readiness`, 'POST', body)), () => `Đã thêm việc chuẩn bị khai trương "${body.title}"${body.dueDate ? `, hạn ${dayOf(body.dueDate)}` : ''}`);
export const markReadinessDone = async (pid: string, id: string, evidenceNote: string) => withNotice(run(() => send(`${p(pid)}/readiness/${id}/done`, 'POST', { evidenceNote })), (d) => `Đã xong việc chuẩn bị khai trương${tag(d)}`);
export const markReadinessNa = async (pid: string, id: string, reason: string) => withNotice(run(() => send(`${p(pid)}/readiness/${id}/not-applicable`, 'POST', { reason })), (d) => [`Đã đánh dấu việc${tag(d)} không áp dụng`, `Lý do: ${reason}`]);
export const signReadiness = async (pid: string, id: string, note?: string) => withNotice(run(() => send(`${p(pid)}/readiness/${id}/sign-off`, 'POST', { note })), (d) => `Đã ký duyệt việc chuẩn bị khai trương${tag(d)}`);
export const saveRampStages = async (pid: string, stages: { fromDate: string; capPct: number; note?: string }[]) => withNotice(run(() => send(`${p(pid)}/ramp-up`, 'PUT', { stages })), () => `Đã lưu ${stages.length} giai đoạn mở bán dần`);
export const saveHiringPlan = async (pid: string, body: { department: string; needBy: string; targetHeadcount: number; note?: string }) => withNotice(run(() => send(`${p(pid)}/preopening-hiring`, 'POST', body)), () => `Đã lưu kế hoạch tuyển ${deptVi(body.department)}: ${body.targetHeadcount} người trước ${dayOf(body.needBy)}`);
export const removeHiringPlan = async (pid: string, id: string) => withNotice(run(() => send(`${p(pid)}/preopening-hiring/${id}`, 'DELETE')), () => 'Đã xoá một dòng kế hoạch tuyển dụng');
