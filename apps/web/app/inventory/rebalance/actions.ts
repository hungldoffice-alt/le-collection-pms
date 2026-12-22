'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { withNotice } from '@/lib/notice';

async function run(fn: () => Promise<unknown>): Promise<{ error?: string }> {
  try {
    await fn();
    revalidatePath('/inventory/rebalance');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const post = (path: string, body: unknown = {}) => api(path, { method: 'POST', body: JSON.stringify(body) });

/** Phase 139: đề xuất nhận hàng từ cơ sở cùng cụm; cơ sở cho xác nhận (lập phiếu chuyển kho), từ chối; cơ sở nhận huỷ */
export async function propose(body: { toPropertyId: string; toWarehouseId: string; fromWarehouseId: string; itemId: string; qty: string; reason: string }) {
  return withNotice(run(() => post('/stock-transfer-proposals', body)), () => [`Đã gửi đề xuất nhận ${body.qty} đơn vị hàng từ cơ sở cùng cụm`, `Lý do: ${body.reason}`]);
}
export async function accept(id: string) {
  return withNotice(run(() => post(`/stock-transfer-proposals/${id}/accept`)), () => 'Đã nhận đề xuất, lập phiếu chuyển kho');
}
export async function decline(id: string, reason: string) {
  return withNotice(run(() => post(`/stock-transfer-proposals/${id}/decline`, { reason })), () => ['Đã từ chối đề xuất chuyển hàng', `Lý do: ${reason}`]);
}
export async function cancel(id: string) {
  return withNotice(run(() => post(`/stock-transfer-proposals/${id}/cancel`)), () => 'Đã huỷ đề xuất chuyển hàng');
}
