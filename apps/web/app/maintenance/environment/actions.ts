'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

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
  return run(() => (id ? post(`/wastewater-plants/${id}`, body, 'PUT') : post(`/properties/${propertyId}/wastewater-plants`, body)));
}
export async function recordLog(plantId: string, body: Record<string, unknown>) {
  return run(() => post<{ id: string; exceeded: { parameter: string }[]; workOrderId: string | null }>(`/wastewater-plants/${plantId}/logs`, body));
}
export async function resolveExceedance(id: string, correctiveAction: string) {
  return run(() => post(`/env-exceedances/${id}/resolve`, { correctiveAction }));
}
export async function createManifest(propertyId: string, body: Record<string, unknown>) {
  return run(() => post(`/properties/${propertyId}/hazardous-waste`, body));
}
export async function transferManifest(id: string, body: { transferDate: string; collectorName: string; collectorLicenseNo: string; manifestNo: string }) {
  return run(() => post(`/hazardous-waste/${id}/transfer`, body));
}
export async function returnedManifest(id: string, returnedCopyAt: string) {
  return run(() => post(`/hazardous-waste/${id}/returned`, { returnedCopyAt }));
}
export async function voidManifest(id: string, reason: string) {
  return run(() => post(`/hazardous-waste/${id}/void`, { reason }));
}
