'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { after, tag, withNotice } from '@/lib/notice';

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
export const createValetOrder = async (pid: string, body: unknown) => withNotice(run(`/properties/${pid}/laundry/valet-orders`, 'POST', body, (x) => `Đã lập phiếu ${(x as { orderNo: string }).orderNo}`), (_, r) => `Đã lập phiếu giặt cho khách${after(r.message, 'Đã lập phiếu')}`);
export const createB2bOrder = async (pid: string, body: unknown) => withNotice(run(`/properties/${pid}/laundry/b2b-orders`, 'POST', body, (x) => `Đã lập phiếu ${(x as { orderNo: string }).orderNo}`), (_, r) => `Đã lập phiếu giặt khách sỉ${after(r.message, 'Đã lập phiếu')}`);
export const createLaundryClient = async (pid: string, body: unknown) => withNotice(run(`/properties/${pid}/laundry/clients`, 'POST', body, () => 'Đã thêm khách sỉ'), () => `Đã thêm khách giặt sỉ${tag(body)}`);
export const patchLaundryClient = async (id: string, body: unknown) => withNotice(run(`/laundry/clients/${id}`, 'PATCH', body, () => 'Đã lưu'), () => `Đã cập nhật khách giặt sỉ${tag(body)}`);
export const processOrder = async (id: string, batchId?: string) => withNotice(run(`/laundry/orders/${id}/process`, 'POST', { batchId: batchId || undefined }), () => 'Phiếu giặt đã vào xử lý');
export const readyOrder = async (id: string) => withNotice(run(`/laundry/orders/${id}/ready`, 'POST', {}), () => 'Phiếu giặt đã xong, chờ giao');
export const deliverOrder = async (id: string, body: unknown) => withNotice(run(`/laundry/orders/${id}/deliver`, 'POST', body, (x) => {
  const p = (x as { posted?: string }).posted;
  return p && p !== '0' ? `Đã giao, ghi ${Number(p).toLocaleString('vi-VN')} ₫ vào folio` : 'Đã giao';
}), (_, r) => `Đã giao đồ giặt${after(r.message, 'Đã giao')}`);
export const cancelOrder = async (id: string, reason: string) => withNotice(run(`/laundry/orders/${id}/cancel`, 'POST', { reason }), () => ['Đã huỷ phiếu giặt', `Lý do: ${reason}`]);
export const openClaim = async (id: string, body: unknown) => withNotice(run(`/laundry/orders/${id}/claims`, 'POST', body, () => 'Đã mở khiếu nại'), () => 'Đã mở khiếu nại cho phiếu giặt');
export const decideClaim = async (id: string, body: unknown) => withNotice(run(`/laundry/claims/${id}/decide`, 'POST', body), () => 'Đã quyết định khiếu nại đồ giặt');
export const settleClaim = async (id: string, settlementRef: string) => withNotice(run(`/laundry/claims/${id}/settle`, 'POST', { settlementRef }), () => `Đã bồi thường khiếu nại đồ giặt, chứng từ ${settlementRef}`);
