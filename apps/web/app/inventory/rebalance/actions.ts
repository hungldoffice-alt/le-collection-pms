'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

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
  return run(() => post('/stock-transfer-proposals', body));
}
export async function accept(id: string) {
  return run(() => post(`/stock-transfer-proposals/${id}/accept`));
}
export async function decline(id: string, reason: string) {
  return run(() => post(`/stock-transfer-proposals/${id}/decline`, { reason }));
}
export async function cancel(id: string) {
  return run(() => post(`/stock-transfer-proposals/${id}/cancel`));
}
