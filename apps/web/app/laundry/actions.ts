'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

type R = { error?: string; message?: string };
const run = async (path: string, method: string, body: unknown, ok?: (x: unknown) => string): Promise<R> => {
  try {
    const x = await api<unknown>(path, { method, body: JSON.stringify(body ?? {}) });
    revalidatePath('/laundry');
    return { message: ok ? ok(x) : undefined };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
};
export const createValetOrder = async (pid: string, body: unknown) => run(`/properties/${pid}/laundry/valet-orders`, 'POST', body, (x) => `Đã lập phiếu ${(x as { orderNo: string }).orderNo}`);
export const createB2bOrder = async (pid: string, body: unknown) => run(`/properties/${pid}/laundry/b2b-orders`, 'POST', body, (x) => `Đã lập phiếu ${(x as { orderNo: string }).orderNo}`);
export const createLaundryClient = async (pid: string, body: unknown) => run(`/properties/${pid}/laundry/clients`, 'POST', body, () => 'Đã thêm khách sỉ');
export const patchLaundryClient = async (id: string, body: unknown) => run(`/laundry/clients/${id}`, 'PATCH', body, () => 'Đã lưu');
export const processOrder = async (id: string, batchId?: string) => run(`/laundry/orders/${id}/process`, 'POST', { batchId: batchId || undefined });
export const readyOrder = async (id: string) => run(`/laundry/orders/${id}/ready`, 'POST', {});
export const deliverOrder = async (id: string, body: unknown) => run(`/laundry/orders/${id}/deliver`, 'POST', body, (x) => {
  const p = (x as { posted?: string }).posted;
  return p && p !== '0' ? `Đã giao, ghi ${Number(p).toLocaleString('vi-VN')} ₫ vào folio` : 'Đã giao';
});
export const cancelOrder = async (id: string, reason: string) => run(`/laundry/orders/${id}/cancel`, 'POST', { reason });
export const openClaim = async (id: string, body: unknown) => run(`/laundry/orders/${id}/claims`, 'POST', body, () => 'Đã mở khiếu nại');
export const decideClaim = async (id: string, body: unknown) => run(`/laundry/claims/${id}/decide`, 'POST', body);
export const settleClaim = async (id: string, settlementRef: string) => run(`/laundry/claims/${id}/settle`, 'POST', { settlementRef });
