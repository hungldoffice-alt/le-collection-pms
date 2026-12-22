'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { dayOf, withNotice } from '@/lib/notice';

type R = { error?: string };
const call = async (path: string, method: string, body?: unknown): Promise<R> => {
  try {
    await api(path, { method, body: body === undefined ? undefined : JSON.stringify(body) });
    revalidatePath('/maintenance');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
};

export const openWorkOrder = async (pid: string, body: { assetId?: string; kind: string; title: string; description?: string }) => withNotice(call(`/properties/${pid}/work-orders`, 'POST', body), () => `Đã mở phiếu sửa chữa "${body.title}"`);
export const startWorkOrder = async (pid: string, id: string) => withNotice(call(`/properties/${pid}/work-orders/${id}/start`, 'POST'), () => 'Đã bắt đầu làm phiếu sửa chữa');
export const completeWorkOrder = async (pid: string, id: string, resultNote: string, serviced?: boolean) => withNotice(call(`/properties/${pid}/work-orders/${id}/complete`, 'POST', { resultNote, serviced }), () => ['Đã xong phiếu sửa chữa', `Kết quả: ${resultNote}`]);
export const cancelWorkOrder = async (pid: string, id: string, resultNote: string) => withNotice(call(`/properties/${pid}/work-orders/${id}/cancel`, 'POST', { resultNote }), () => ['Đã huỷ phiếu sửa chữa', `Lý do: ${resultNote}`]);
export const scanHealth = async (pid: string) => withNotice(call(`/properties/${pid}/equipment-health/scan`, 'POST'), () => 'Đã quét tình trạng thiết bị, phiếu kiểm tra (nếu có) hiện trong danh sách');
export const setEquipment = async (assetId: string, body: { isCritical: boolean; equipmentType?: string | null; serviceIntervalDays?: number; lastServicedAt?: string | null }) => withNotice(call(`/assets/${assetId}`, 'PATCH', body), () => `Đã ${body.isCritical ? 'đưa thiết bị vào danh sách theo dõi' : 'bỏ theo dõi thiết bị'}${body.serviceIntervalDays ? `, bảo dưỡng mỗi ${body.serviceIntervalDays} ngày` : ''}`);

// Phase 107: phụ tùng thiết yếu, bảo hành
export const assetCoverage = async (pid: string, assetId: string) => {
  try {
    return { data: await api<import('./types').Coverage>(`/properties/${pid}/assets/${assetId}/coverage`) };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
};
export const setAssetSpares = async (pid: string, assetId: string, items: { itemId: string; minSpareQty: number; note?: string }[]) => {
  const r = await withNotice(call(`/properties/${pid}/assets/${assetId}/spare-parts`, 'PUT', { items }), () => `Đã lưu ${items.length} phụ tùng dự phòng của thiết bị`);
  revalidatePath('/maintenance/spares');
  return r;
};
export const setAssetWarranty = async (pid: string, assetId: string, body: { warrantySupplierId: string | null; warrantySlaHours: number | null; warrantyContact: string | null; warrantyExpiresAt?: string | null }) => {
  const r = await withNotice(call(`/properties/${pid}/assets/${assetId}/warranty`, 'PUT', body), () => `Đã lưu bảo hành thiết bị${body.warrantyExpiresAt ? `, hết hạn ${dayOf(body.warrantyExpiresAt)}` : ''}`);
  revalidatePath('/maintenance/spares');
  return r;
};
