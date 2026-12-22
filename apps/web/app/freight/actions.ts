'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { dayOf, tag, timeOf, vnd, withNotice } from '@/lib/notice';

type R = { error?: string; data?: unknown };
async function run(fn: () => Promise<unknown>): Promise<R> {
  try {
    const data = await fn();
    revalidatePath('/freight');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = (method: string, path: string, body?: unknown) => api(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
const post = (path: string, body?: unknown) => send('POST', path, body);

export const createShipment = async (body: Record<string, unknown>) => withNotice(run(() => post('/freight/shipments', body)), (d) => `Đã tạo chuyến hàng${tag(d, body)}`);
export const updateShipment = async (id: string, body: Record<string, unknown>) => withNotice(run(() => send('PUT', `/freight/shipments/${id}`, body)), (d) => `Đã cập nhật chuyến hàng${tag(d, body)}`);
export const addOrder = async (id: string, orderId: string) => withNotice(run(() => post(`/freight/shipments/${id}/orders`, { orderId })), (d) => `Đã thêm đơn mua vào chuyến hàng${tag(d)}`);
export const updateLine = async (lineId: string, body: { loadedQty?: string; weightKg?: string | null; packages?: number | null }) => withNotice(run(() => send('PUT', `/freight/lines/${lineId}`, body)), () => `Đã cập nhật dòng hàng${body.loadedQty ? `, số lượng lên xe ${body.loadedQty}` : ''}${body.weightKg ? `, ${body.weightKg} kg` : ''}`);
export const removeLine = async (lineId: string) => withNotice(run(() => send('DELETE', `/freight/lines/${lineId}`)), () => 'Đã bỏ dòng hàng khỏi chuyến');
export const departShipment = async (id: string, body: { departedOn: string; etaAt?: string | null }) => withNotice(run(() => post(`/freight/shipments/${id}/depart`, body)), (d) => `Chuyến hàng${tag(d)} đã khởi hành ngày ${dayOf(body.departedOn)}`);
export const reviseEta = async (id: string, etaAt: string, reason: string) => withNotice(run(() => post(`/freight/shipments/${id}/eta`, { etaAt, reason })), (d) => [`Đã đổi giờ dự kiến đến của chuyến hàng${tag(d)}: ${timeOf(etaAt)}`, `Lý do: ${reason}`]);
export const arriveShipment = async (id: string) => withNotice(run(() => post(`/freight/shipments/${id}/arrive`, {})), (d) => `Chuyến hàng${tag(d)} đã đến nơi`);
export const cancelShipment = async (id: string, reason: string) => withNotice(run(() => post(`/freight/shipments/${id}/cancel`, { reason })), (d) => [`Đã huỷ chuyến hàng${tag(d)}`, `Lý do: ${reason}`]);
export const unloadShipment = async (id: string, body: Record<string, unknown>) => withNotice(run(() => post(`/freight/shipments/${id}/unload`, body)), (d) => `Đã ghi dỡ hàng chuyến${tag(d)}`);
export const settleClaim = async (id: string, body: { kind: string; amount: string; reason?: string }) => withNotice(run(() => post(`/freight/claims/${id}/settle`, body)), () => `Đã xử lý bồi thường hàng thiếu, hỏng: ${vnd(body.amount)}`);
export const createPackagingType = async (body: { code: string; name: string; kind: string; supplierId: string; depositPerUnit: string }) => withNotice(run(() => post('/freight/packaging/types', body)), () => `Đã thêm loại vỏ, bao bì ${body.code} · ${body.name}, tiền cọc ${vnd(body.depositPerUnit)}/cái`);
export const togglePackagingType = async (id: string, isActive: boolean) => withNotice(run(() => send('PUT', `/freight/packaging/types/${id}`, { isActive })), (d) => `Đã ${isActive ? 'dùng lại' : 'ngừng dùng'} loại vỏ, bao bì${tag(d)}`);
export const receivePackaging = async (pid: string, body: { typeId: string; qty: number; moveDate?: string; ref?: string; note?: string }) => withNotice(run(() => post(`/properties/${pid}/packaging/receive`, body)), () => `Đã ghi nhận ${body.qty} vỏ, bao bì${body.ref ? `, chứng từ ${body.ref}` : ''}`);
export const returnPackaging = async (pid: string, body: { typeId: string; qty: number; dispatchedOn?: string; carrierName?: string; waybill?: string; note?: string }) => withNotice(run(() => post(`/properties/${pid}/packaging/returns`, body)), () => `Đã ghi trả ${body.qty} vỏ, bao bì cho nhà cung cấp${body.waybill ? `, vận đơn ${body.waybill}` : ''}`);
export const settlePackagingReturn = async (id: string, body: { creditedQty: number; rejectedQty: number; kind: 'OFFSET' | 'BANK'; note?: string }) => withNotice(run(() => post(`/freight/packaging/returns/${id}/settle`, body)), () => [`Đã đối chiếu vỏ trả: nhà cung cấp nhận ${body.creditedQty}, từ chối ${body.rejectedQty}`, body.kind === 'OFFSET' ? 'Tiền cọc cấn trừ công nợ.' : 'Tiền cọc hoàn qua ngân hàng.']);
export const losePackaging = async (pid: string, body: { typeId: string; qty: number; reason: string }) => withNotice(run(() => post(`/properties/${pid}/packaging/loss`, body)), () => [`Đã ghi mất, hỏng ${body.qty} vỏ, bao bì`, `Lý do: ${body.reason}`]);
