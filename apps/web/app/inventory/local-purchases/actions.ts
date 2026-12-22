'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { type Notice } from '@/lib/notice';
import { noticeDetail } from '@lc/shared';

const msg = (e: ApiError) => (Array.isArray(e.message) ? e.message.join(', ') : e.message);

export interface LocalPurchaseInput {
  warehouseId: string; purchaseDate?: string; category: string; sellerName: string; sellerAddress: string; sellerIdNumber: string; sellerPhone?: string;
  purchasePlace: string; buyerName: string; payMethod: 'CASH' | 'BANK'; bankRef?: string; photoId: string; note?: string; acknowledgeCashNotDeductible?: boolean;
  lines: { itemId: string; qty: string; unitPrice: string; expiryDate?: string }[];
}

/** Phase 122: ghi mua không hoá đơn (tạo phiếu nhập kho cùng lúc). needAck = trả tiền mặt từ ngưỡng, cần xác nhận không được trừ thuế. */
export async function createLocalPurchase(pid: string, body: LocalPurchaseInput): Promise<{ error?: string; notice?: Notice; needAck?: boolean; ok?: { purchaseNo: string; docNo: string; paymentRef: string } }> {
  try {
    const r = await api<{ purchaseNo: string; docNo: string; paymentRef: string }>(`/properties/${pid}/local-purchases`, { method: 'POST', body: JSON.stringify(body) });
    revalidatePath('/inventory/local-purchases');
    revalidatePath('/inventory');
    return { ok: r, notice: { text: `Đã ghi mua hàng ${r.purchaseNo} của ${body.sellerName}, nhập kho ${r.docNo}`, detail: noticeDetail(`Chứng từ trả tiền ${r.paymentRef}`) } };
  } catch (e) {
    if (e instanceof ApiError) return { error: msg(e), needAck: e.status === 409 && /được trừ khi tính thuế/.test(msg(e)) };
    throw e;
  }
}

export async function voidLocalPurchase(id: string, reason: string): Promise<{ error?: string; notice?: Notice }> {
  try {
    await api(`/local-purchases/${id}/void`, { method: 'POST', body: JSON.stringify({ reason }) });
  } catch (e) {
    if (e instanceof ApiError) return { error: msg(e) };
    throw e;
  }
  revalidatePath('/inventory/local-purchases');
  return { notice: { text: 'Đã huỷ lần mua hàng không hoá đơn', detail: noticeDetail(`Lý do: ${reason}`) } };
}
