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
    revalidatePath('/sales/affiliates');
    return { data };
  } catch (e) {
    return { error: msg(e) };
  }
}

/** Phase 134: cộng tác viên giới thiệu, đối chiếu hoa hồng, chi kèm khấu trừ TNCN */
export type AffiliateInput = { code?: string; name?: string; kind?: string; propertyId?: string | null; commissionBp?: number; taxCode?: string | null; isResident?: boolean; isEmployee?: boolean; contact?: string | null; isActive?: boolean };
export async function createAffiliate(body: AffiliateInput) {
  return run(() => api('/affiliates', { method: 'POST', body: JSON.stringify(body) }));
}
export async function updateAffiliate(id: string, body: AffiliateInput) {
  return run(() => api(`/affiliates/${id}`, { method: 'PATCH', body: JSON.stringify(body) }));
}
export async function evaluateCommissions(propertyId: string) {
  return run(() => api<{ eligible: number; voided: number; waiting: number }>(`/properties/${propertyId}/affiliate-commissions/evaluate`, { method: 'POST', body: '{}' }));
}
export async function voidCommission(id: string, reason: string) {
  return run(() => api(`/affiliate-commissions/${id}/void`, { method: 'POST', body: JSON.stringify({ reason }) }));
}
export type PayoutPreview = { count: number; gross: string; rateBp: number; withheld: string; net: string; reason: string; reasonLabel: string; thresholdVnd: string; paidOn: string; splitWarning: boolean };
export async function previewPayout(propertyId: string, affiliateId: string, commissionIds: string[]) {
  try {
    return { data: await api<PayoutPreview>(`/properties/${propertyId}/affiliates/${affiliateId}/payout-preview`, { method: 'POST', body: JSON.stringify({ commissionIds, paidRef: 'XEM-TRUOC' }) }) };
  } catch (e) {
    return { error: msg(e) };
  }
}
export async function payout(propertyId: string, affiliateId: string, commissionIds: string[], paidRef: string) {
  return run(() => api(`/properties/${propertyId}/affiliates/${affiliateId}/payouts`, { method: 'POST', body: JSON.stringify({ commissionIds, paidRef }) }));
}
