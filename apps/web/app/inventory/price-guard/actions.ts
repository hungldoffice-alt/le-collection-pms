'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { dayOf, vnd, withNotice } from '@/lib/notice';

const msg = (e: unknown) => {
  if (e instanceof ApiError) return Array.isArray(e.message) ? e.message.join(', ') : e.message;
  throw e;
};
async function run(fn: () => Promise<unknown>): Promise<{ error?: string }> {
  try {
    await fn();
    revalidatePath('/inventory/price-guard');
    return {};
  } catch (e) {
    return { error: msg(e) };
  }
}

/** Phase 135: duyệt / từ chối dòng giữ giá; giá trần theo hợp đồng; thử giá trước khi lập đơn */
export async function decideHold(id: string, decision: 'APPROVE' | 'REJECT', note: string) {
  return withNotice(run(() => api(`/price-holds/${id}/decide`, { method: 'POST', body: JSON.stringify({ decision, note }) })), () => [`Đã ${decision === 'APPROVE' ? 'duyệt' : 'từ chối'} giá mua đang bị giữ`, `Ghi chú: ${note}`]);
}
export async function addCeiling(body: { supplierId: string; itemId: string; maxUnitPrice: string; validFrom: string; validTo?: string; contractRef: string }) {
  return withNotice(run(() => api('/price-ceilings', { method: 'POST', body: JSON.stringify(body) })), () => `Đã đặt giá trần ${vnd(body.maxUnitPrice)} theo hợp đồng ${body.contractRef}, từ ${dayOf(body.validFrom)}`);
}
export async function voidCeiling(id: string) {
  return withNotice(run(() => api(`/price-ceilings/${id}/void`, { method: 'POST', body: '{}' })), () => 'Đã bỏ giá trần');
}
export type PriceCheck = { held: boolean; reasons: string[]; reasonLabels: string[]; avg: string | null; avgScope: 'PROPERTY' | 'CHAIN' | null; avgLines: number; varianceBp: number | null; ceiling: { maxUnitPrice: string; contractRef: string } | null; config: { enabled: boolean; spikeBp: number; windowDays: number } };
export async function checkPrice(q: { propertyId: string; supplierId: string; itemId: string; unitPrice: string }): Promise<{ error?: string; result?: PriceCheck }> {
  try {
    return { result: await api<PriceCheck>(`/price-check?${new URLSearchParams(q)}`) };
  } catch (e) {
    return { error: msg(e) };
  }
}
