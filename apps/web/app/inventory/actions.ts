'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { deptVi, tag, vnd, withNotice } from '@/lib/notice';

type Result<T = unknown> = { error?: string; data?: T };
async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    const data = await fn();
    revalidatePath('/inventory', 'layout');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = <T>(path: string, method: string, body?: unknown) => api<T>(path, { method, body: JSON.stringify(body ?? {}) });

export const createItem = async (body: Record<string, unknown>) => withNotice(run(() => send<{ code: string }>('/stock-items', 'POST', body)), (d) => `Đã thêm vật tư${tag(d, body)}`);
export const updateItem = async (id: string, body: Record<string, unknown>) => withNotice(run(() => send(`/stock-items/${id}`, 'PATCH', body)), (d) => `Đã cập nhật vật tư${tag(d, body)}`);
export const createWarehouse = async (body: Record<string, unknown>) => withNotice(run(() => send<{ code: string }>('/warehouses', 'POST', body)), (d) => `Đã thêm kho${tag(d, body)}`);
export const createDoc = async (body: Record<string, unknown>) => withNotice(run(() => send<{ id: string; docNo: string }>('/stock-docs', 'POST', body)), (d) => `Đã ghi phiếu kho ${d?.docNo ?? ''}`);
/** Huỷ phiếu kho. Phiếu nhập có hoá đơn đã trả thì nói rõ tiền đã trả nay ở đâu và bút toán loại thuế (nếu có) đã đảo theo. */
export const cancelDoc = async (id: string, reason: string) =>
  withNotice(run(() => send<{ docNo: string; vatAdjustmentReversals?: string[]; paidVoucherNos?: string[] }>(`/stock-docs/${id}/cancel`, 'POST', { reason })), (d) => [
    `Đã huỷ phiếu kho, phiếu đảo ${d?.docNo ?? ''}`,
    [
      `Lý do: ${reason}`,
      d?.vatAdjustmentReversals?.length && `Bút toán loại thuế khỏi khấu trừ của hoá đơn đã đảo theo (${d.vatAdjustmentReversals.join(', ')})`,
      d?.paidVoucherNos?.length && `Hoá đơn của phiếu đã được trả bằng ${d.paidVoucherNos.join(', ')}: số tiền đó nay là tiền đã trả chưa gắn hoá đơn của nhà cung cấp, xem ở Kế toán, thẻ Công nợ`,
    ].filter(Boolean).join('. '),
  ]);
export const createRequest = async (body: Record<string, unknown>) => withNotice(run(() => send<{ requestNo: string }>('/purchase-requests', 'POST', body)), (d) => `Đã gửi đề nghị mua hàng ${d?.requestNo ?? ''}`);
export const decideRequest = async (id: string, decision: 'APPROVE' | 'REJECT', note?: string) => withNotice(run(() => send(`/purchase-requests/${id}/decide`, 'POST', { decision, note })), (d) => `Đã ${decision === 'APPROVE' ? 'duyệt' : 'từ chối'} đề nghị mua hàng${tag(d)}`);
export const cancelRequest = async (id: string) => withNotice(run(() => send(`/purchase-requests/${id}/cancel`, 'POST')), (d) => `Đã huỷ đề nghị mua hàng${tag(d)}`);
export const createOrder = async (body: Record<string, unknown>) => withNotice(run(() => send<{ orderNo: string }>('/purchase-orders', 'POST', body)), (d) => `Đã lập đơn mua hàng ${d?.orderNo ?? ''}`);
export const cancelOrder = async (id: string) => withNotice(run(() => send(`/purchase-orders/${id}/cancel`, 'POST')), (d) => `Đã huỷ đơn mua hàng${tag(d)}`);
export const receiveOrder = async (id: string, body: Record<string, unknown>) => withNotice(run(() => send<{ doc: { id: string; docNo: string } | null }>(`/purchase-orders/${id}/receive`, 'POST', body)), (d) => `Đã nhận hàng của đơn mua${d?.doc ? `, phiếu nhập kho ${d.doc.docNo}` : ''}`);
// Phase 113: ngân sách bộ phận, duyệt vượt
export const setBudget = async (body: Record<string, unknown>) => withNotice(run(() => send('/budgets', 'PUT', body)), () => `Đã lưu ngân sách bộ phận${body.department ? ` ${deptVi(body.department)}` : ''}${body.amount ? `: ${vnd(body.amount)}` : ''}`);
export const budgetOverride = async (id: string, decision: 'APPROVE' | 'REJECT', reason: string) => withNotice(run(() => send(`/purchase-requests/${id}/budget-override`, 'POST', { decision, reason })), (d) => [`Đã ${decision === 'APPROVE' ? 'duyệt' : 'từ chối'} vượt ngân sách cho đề nghị${tag(d)}`, `Lý do: ${reason}`]);
// Phase 115: báo giá, ngoại lệ một nguồn
export const addQuote = async (requestId: string, body: Record<string, unknown>) => withNotice(run(() => send(`/purchase-requests/${requestId}/quotes`, 'POST', body)), () => 'Đã thêm báo giá cho đề nghị mua hàng');
export const withdrawQuote = async (id: string) => withNotice(run(() => send(`/purchase-quotes/${id}/withdraw`, 'POST')), () => 'Đã rút báo giá');
export const requestSoleSource = async (body: Record<string, unknown>) => withNotice(run(() => send('/sole-source-exceptions', 'POST', body)), () => 'Đã gửi xin mua một nguồn, chờ duyệt');
export const decideSoleSource = async (id: string, decision: 'APPROVE' | 'REJECT', note?: string) => withNotice(run(() => send(`/sole-source-exceptions/${id}/decide`, 'POST', { decision, ...(note ? { note } : {}) })), () => `Đã ${decision === 'APPROVE' ? 'duyệt' : 'từ chối'} đề nghị mua một nguồn`);
