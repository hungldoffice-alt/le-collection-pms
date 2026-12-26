'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { vnd, withNotice } from '@/lib/notice';
import { periodText } from '../../../allotment-labels';
import type { Settlement } from './types';

async function call<T>(id: string, path: string, body: unknown): Promise<{ error?: string; data?: T }> {
  try {
    const data = await api<T>(path, { method: 'POST', body: JSON.stringify(body) });
    revalidatePath(`/sales/contracts/${id}/allotment`);
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
export const settlePeriod = async (id: string, body: { period: string; expectedAmount: string; note?: string }) =>
  withNotice(call<Settlement>(id, `/contracts/${id}/allotment-settlements`, body), (d) => [`Đã chốt quỹ phòng ${periodText(body.period)}: ${vnd(d?.amount)}`, d?.arInvoiceNo ? `Hoá đơn công nợ ${d.arInvoiceNo}` : 'Đối tác dùng đủ, không phát sinh công nợ']);
export const voidSettlement = async (id: string, settlementId: string, period: string, reason: string) =>
  withNotice(call<Settlement>(id, `/contracts/${id}/allotment-settlements/${settlementId}/void`, { reason }), (d) => [`Đã huỷ biên bản chốt quỹ phòng ${periodText(period)}`, d?.arInvoiceNo ? `Đã đảo hoá đơn công nợ ${d.arInvoiceNo}` : undefined]);
