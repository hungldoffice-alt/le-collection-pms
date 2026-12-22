'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { dayOf, tag, withNotice } from '@/lib/notice';

const msg = (e: unknown) => {
  if (e instanceof ApiError) return Array.isArray(e.message) ? e.message.join(', ') : e.message;
  throw e;
};
async function run<T>(fn: () => Promise<T>): Promise<{ error?: string; data?: T }> {
  try {
    const data = await fn();
    revalidatePath('/maintenance/environment');
    return { data };
  } catch (e) {
    return { error: msg(e) };
  }
}
const post = <T,>(path: string, body: unknown, method = 'POST') => api<T>(path, { method, body: JSON.stringify(body) });

/** Phase 137: trạm xử lý nước thải, nhật ký vận hành ngày, sự cố vượt chuẩn, chứng từ chất thải nguy hại */
export async function savePlant(propertyId: string, id: string | null, body: Record<string, unknown>) {
  return withNotice(run(() => (id ? post(`/wastewater-plants/${id}`, body, 'PUT') : post(`/properties/${propertyId}/wastewater-plants`, body))), (d) => `Đã lưu trạm xử lý nước thải${tag(d, body)}`);
}
export async function recordLog(plantId: string, body: Record<string, unknown>) {
  return withNotice(run(() => post<{ id: string; exceeded: { parameter: string }[]; workOrderId: string | null }>(`/wastewater-plants/${plantId}/logs`, body)), (d) => `Đã ghi nhật ký nước thải${d?.exceeded?.length ? `, vượt chuẩn ${d.exceeded.length} chỉ tiêu` : ', các chỉ tiêu đạt'}${d?.workOrderId ? ', đã mở phiếu sửa chữa' : ''}`);
}
export async function resolveExceedance(id: string, correctiveAction: string) {
  return withNotice(run(() => post(`/env-exceedances/${id}/resolve`, { correctiveAction })), () => ['Đã xử lý xong lần vượt chuẩn nước thải', `Khắc phục: ${correctiveAction}`]);
}
export async function createManifest(propertyId: string, body: Record<string, unknown>) {
  return withNotice(run(() => post(`/properties/${propertyId}/hazardous-waste`, body)), (d) => `Đã ghi chất thải nguy hại${tag(d, body)}`);
}
export async function transferManifest(id: string, body: { transferDate: string; collectorName: string; collectorLicenseNo: string; manifestNo: string }) {
  return withNotice(run(() => post(`/hazardous-waste/${id}/transfer`, body)), () => `Đã bàn giao chất thải nguy hại cho ${body.collectorName}, chứng từ ${body.manifestNo}`);
}
export async function returnedManifest(id: string, returnedCopyAt: string) {
  return withNotice(run(() => post(`/hazardous-waste/${id}/returned`, { returnedCopyAt })), () => `Đã nhận lại liên chứng từ chất thải ngày ${dayOf(returnedCopyAt)}`);
}
export async function voidManifest(id: string, reason: string) {
  return withNotice(run(() => post(`/hazardous-waste/${id}/void`, { reason })), () => ['Đã huỷ chứng từ chất thải', `Lý do: ${reason}`]);
}
