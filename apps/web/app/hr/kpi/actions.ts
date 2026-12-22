'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { monthOf, withNotice } from '@/lib/notice';

type R = { error?: string; data?: unknown };
async function run(fn: () => Promise<unknown>): Promise<R> {
  try {
    const data = await fn();
    revalidatePath('/hr/kpi');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
export const freezeKpi = async (pid: string, month: string) => withNotice(run(() => api(`/properties/${pid}/kpi/freeze`, { method: 'POST', body: JSON.stringify({ month }) })), () => `Đã chốt bảng điểm KPI tháng ${monthOf(month)}`);
export const voidKpi = async (id: string, reason: string) => withNotice(run(() => api(`/kpi-scorecards/${id}/void`, { method: 'POST', body: JSON.stringify({ reason }) })), () => ['Đã huỷ bảng điểm KPI', `Lý do: ${reason}`]);
