'use server';
import { revalidatePath } from 'next/cache';
import type { Availability, FolioDetail } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';

type Result<T = unknown> = { error?: string; data?: T };
async function run<T>(fn: () => Promise<T>, paths: string[] = []): Promise<Result<T>> {
  try {
    const data = await fn();
    for (const p of ['/reservations', '/front-desk', '/tape-chart', ...paths]) revalidatePath(p);
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = <T>(path: string, method: string, body?: unknown) => api<T>(path, { method, body: JSON.stringify(body ?? {}) });

export const availability = async (propertyId: string, from: string, to: string) => {
  try {
    return { data: await api<Availability>(`/properties/${propertyId}/availability?from=${from}&to=${to}`) };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
};
export const createReservation = (body: Record<string, unknown>) => run(() => send<{ id: string; code: string }>('/reservations', 'POST', body));
export const updateReservation = (id: string, body: Record<string, unknown>) => run(() => send(`/reservations/${id}`, 'PATCH', body), [`/reservations/${id}`]);
export const checkIn = (id: string) => run(() => send(`/reservations/${id}/check-in`, 'POST'), [`/reservations/${id}`]);
export const checkOut = (id: string, payments: { folioId: string; method: string; amount: string; reference?: string }[] = []) => run(() => send(`/reservations/${id}/check-out`, 'POST', { payments }), [`/reservations/${id}`]);
export const undoCheckOut = (id: string) => run(() => send(`/reservations/${id}/undo-check-out`, 'POST'), [`/reservations/${id}`]);
export const addFolio = (id: string, label: string) => run(() => send(`/reservations/${id}/folios`, 'POST', { label }), [`/reservations/${id}`]);
export const voidLine = (lineId: string, resId: string, reason: string) => run(() => send(`/folio-lines/${lineId}/void`, 'POST', { reason }), [`/reservations/${resId}`]);
export const voidPayment = (folioId: string, paymentId: string, resId: string, reason: string) => run(() => send(`/folios/${folioId}/payments/${paymentId}/void`, 'POST', { reason }), [`/reservations/${resId}`]);
export const transferItems = (folioId: string, resId: string, body: { toFolioId: string; lineIds: string[]; paymentIds: string[]; reason?: string }) => run(() => send<{ moved: number; reposted: number }>(`/folios/${folioId}/transfer`, 'POST', body), [`/reservations/${resId}`]);
export const cancelReservation = (id: string, reason: string, feeAmount?: string) => run(() => send(`/reservations/${id}/cancel`, 'POST', { reason, feeAmount }), [`/reservations/${id}`]);
export const noShow = (id: string, reason?: string, feeAmount?: string) => run(() => send(`/reservations/${id}/no-show`, 'POST', { reason, feeAmount }), [`/reservations/${id}`]);
export type FeeQuote = { kind: 'CANCEL' | 'NO_SHOW'; amount: string; nights: number; free: boolean; policy: string };
export const cancelFee = (id: string, kind: 'CANCEL' | 'NO_SHOW') => run(() => api<FeeQuote>(`/reservations/${id}/cancel-fee?kind=${kind}`));
export const moveRoom = (id: string, body: { reservationRoomId: string; roomId: string; ratePerNight?: string; reason?: string }) => run(() => send<{ from: string; to: string; fromDate: string }>(`/reservations/${id}/move-room`, 'POST', body), [`/reservations/${id}`]);
export const changeDates = (id: string, checkIn: string, checkOut: string) => run(() => send<{ added: number; released: number }>(`/reservations/${id}/change-dates`, 'POST', { checkIn, checkOut }), [`/reservations/${id}`]);
export const setRate = (id: string, reservationRoomId: string, ratePerNight: string, reason: string) => run(() => send(`/reservations/${id}/rate`, 'POST', { reservationRoomId, ratePerNight, reason }), [`/reservations/${id}`]);
export const folioDetail = async (folioId: string) => {
  try {
    return { data: await api<FolioDetail>(`/folios/${folioId}`) };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
};
export const addCharge = (folioId: string, resId: string, body: { department: string; gross: string; description: string }) => run(() => send(`/folios/${folioId}/charges`, 'POST', body), [`/reservations/${resId}`]);
export const addPayment = (folioId: string, resId: string, body: { method: string; amount?: string; currency?: string; foreignAmount?: string; reference?: string; voucherCode?: string; isDeposit?: boolean }) => run(() => send(`/folios/${folioId}/payments`, 'POST', body), [`/reservations/${resId}`]);
export const addWaitlist = (body: Record<string, unknown>) => run(() => send<{ id: string; code: string }>('/reservations/waitlist', 'POST', body));
export const confirmWaitlist = (id: string) => run(() => send(`/reservations/${id}/confirm-waitlist`, 'POST', {}), [`/reservations/${id}`]);
export const reinstate = (id: string) => run(() => send(`/reservations/${id}/reinstate`, 'POST'), [`/reservations/${id}`]);
export const copyReservation = (id: string, checkIn: string, checkOut: string) => run(() => send<{ id: string; code: string }>(`/reservations/${id}/copy`, 'POST', { checkIn, checkOut }));
export const setExtraBed = (id: string, body: { reservationRoomId: string; extraBeds: number; extraBedRate?: string }) => run(() => send(`/reservations/${id}/extra-bed`, 'POST', body), [`/reservations/${id}`]);
export const addSharer = (id: string, body: { fullName: string; nationality?: string; roomId?: string; ownFolio?: boolean }) => run(() => send(`/reservations/${id}/sharers`, 'POST', body), [`/reservations/${id}`]);
export const breakShare = (id: string, occupantId: string) => run(() => send(`/reservations/${id}/sharers/${occupantId}/break`, 'POST'), [`/reservations/${id}`]);
