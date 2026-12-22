'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { monthOf, vnd, withNotice } from '@/lib/notice';

async function run<T>(fn: () => Promise<T>): Promise<{ error?: string; data?: T }> {
  try {
    const data = await fn();
    revalidatePath('/admin/finops');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const post = <T,>(path: string, body: unknown) => api<T>(path, { method: 'POST', body: JSON.stringify(body) });

/** Phase 144: chi phí hạ tầng tháng, chốt số theo cơ sở, chạy nén ảnh / chuyển kho lạnh */
export const addCost = async (body: { month: string; category: string; vendor: string; amount: string; note?: string }) => withNotice(run(() => post('/finops/costs', body)), () => `Đã ghi chi phí hạ tầng tháng ${monthOf(body.month)}: ${vnd(body.amount)}, ${body.vendor}`);
export const voidCost = async (id: string, reason: string) => withNotice(run(() => post(`/finops/costs/${id}/void`, { reason })), () => ['Đã huỷ khoản chi phí hạ tầng', `Lý do: ${reason}`]);
export const snapshotMonth = async (month: string) => withNotice(run(() => post(`/finops/snapshots/${month}`, {})), () => `Đã chốt chi phí hạ tầng tháng ${monthOf(month)} theo cơ sở`);
export const runTier = async () => withNotice(run(() => post<{ compressed: number; savedBytes: string; movedCold: number; errors: number; note: string | null }>('/finops/storage-tier/run', {})), (d) => `Đã nén ${d?.compressed ?? 0} ảnh, chuyển ${d?.movedCold ?? 0} tệp sang kho lạnh${d?.errors ? `, ${d.errors} tệp lỗi` : ''}`);
