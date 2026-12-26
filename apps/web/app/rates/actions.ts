'use server';
import { revalidatePath } from 'next/cache';
import type { RateQuote } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { dayOf, tag, vnd, withNotice } from '@/lib/notice';

type Result<T = unknown> = { error?: string; data?: T };
async function run<T>(fn: () => Promise<T>, paths: string[] = ['/rates']): Promise<Result<T>> {
  try {
    const data = await fn();
    for (const p of paths) revalidatePath(p);
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = <T>(path: string, method: string, body?: unknown) => api<T>(path, { method, body: JSON.stringify(body ?? {}) });

export const createPlan = async (propertyId: string, body: { code: string; name: string; mealPlan: string; refundable: boolean; description?: string }) => withNotice(run(() => send(`/properties/${propertyId}/rate-plans`, 'POST', body)), () => `Đã tạo gói giá ${body.code} · ${body.name}`);
export const updatePlan = async (id: string, body: Record<string, unknown>) => withNotice(run(() => send(`/rate-plans/${id}`, 'PATCH', body)), (d) => `Đã cập nhật gói giá${tag(d, body)}`);
export const addPrice = async (id: string, body: { roomTypeId: string; fromDate: string; toDate: string; price: string }) => withNotice(run(() => send(`/rate-plans/${id}/prices`, 'POST', body)), () => `Đã thêm giá ${vnd(body.price)}/đêm, ${dayOf(body.fromDate)} đến ${dayOf(body.toDate)}`);
export const deletePrice = async (priceId: string) => withNotice(run(() => send(`/rate-plan-prices/${priceId}`, 'DELETE')), () => 'Đã xoá một mức giá khỏi gói giá');
export const setPackages = async (id: string, packages: { department: string; name: string; adultAmount: string; childAmount?: string; perStay?: boolean; deliveryPropertyId?: string | null; entitlementQty?: number }[]) => withNotice(run(() => send(`/rate-plans/${id}/packages`, 'PUT', { packages })), () => `Đã lưu ${packages.length} dịch vụ kèm theo gói giá`);
export const setExchangeRate = async (body: { currency: string; date: string; rate: string }) => withNotice(run(() => send('/exchange-rates', 'PUT', body)), () => `Đã đặt tỷ giá ${body.currency} ngày ${dayOf(body.date)}: ${body.rate}`);
export const createService = async (propertyId: string, body: { code: string; name: string; price: string; department: string; forHousekeeping: boolean }) => withNotice(run(() => send(`/properties/${propertyId}/special-services`, 'POST', body)), () => `Đã thêm dịch vụ ${body.code} · ${body.name}, giá ${vnd(body.price)}`);
export const updateService = async (id: string, body: Record<string, unknown>) => withNotice(run(() => send(`/special-services/${id}`, 'PATCH', body)), (d) => `Đã cập nhật dịch vụ${tag(d, body)}`);
export const quote = async (propertyId: string, q: { ratePlanId: string; roomTypeId: string; checkIn: string; checkOut: string; promo?: string }) =>
  run(() => api<RateQuote>(`/properties/${propertyId}/rate-quote?${new URLSearchParams(Object.fromEntries(Object.entries(q).filter(([, v]) => v))).toString()}`), []);
export const createPromotion = async (propertyId: string, body: Record<string, unknown>) => withNotice(run(() => send(`/properties/${propertyId}/promotions`, 'POST', body)), (d) => `Đã tạo khuyến mãi${tag(d, body)}`);
export const updatePromotion = async (id: string, body: Record<string, unknown>) => withNotice(run(() => send(`/promotions/${id}`, 'PATCH', body)), (d) => `Đã cập nhật khuyến mãi${tag(d, body)}`);
export type RestrictionWarning = { code: string; date: string; message: string };
export const restrictionCheck = async (propertyId: string, q: { roomTypeId: string; checkIn: string; checkOut: string; rooms?: string }) =>
  run(() => api<{ warnings: RestrictionWarning[] }>(`/properties/${propertyId}/restriction-check?${new URLSearchParams(q).toString()}`), []);
export const setRestrictions = async (
  propertyId: string,
  body: { roomTypeIds: string[]; from: string; to: string; weekdays?: number[]; minStay?: number | null; maxStay?: number | null; cta?: boolean; ctd?: boolean; closed?: boolean; clear?: boolean },
) => withNotice(run(() => send<{ changed: number; days: number }>(`/properties/${propertyId}/restrictions`, 'PUT', body), ['/revenue']), () => `Đã ${body.clear ? 'bỏ giới hạn bán' : 'đặt giới hạn bán'} cho ${body.roomTypeIds.length} hạng phòng, ${dayOf(body.from)} đến ${dayOf(body.to)}`);
export const setDailyPrice = async (ratePlanId: string, body: { roomTypeId: string; from: string; to: string; price: string }) =>
  withNotice(run(() => send(`/rate-plans/${ratePlanId}/daily-prices`, 'PUT', body), ['/revenue', '/rates']), () => `Đã đặt giá ${vnd(body.price)}/đêm, ${dayOf(body.from)} đến ${dayOf(body.to)}`);
