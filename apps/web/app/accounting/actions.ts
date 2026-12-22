'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { dayOf, monthOf, tag, vnd, withNotice } from '@/lib/notice';

type Result<T = unknown> = { error?: string; data?: T };
async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    const data = await fn();
    revalidatePath('/accounting');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = <T>(path: string, method: string, body?: unknown) => api<T>(path, { method, body: JSON.stringify(body ?? {}) });

export const createEntry = async (body: Record<string, unknown>) => withNotice(run(() => send<{ voucherNo: string }>('/accounting/entries', 'POST', body)), (d) => `Đã ghi sổ chứng từ ${d?.voucherNo ?? ''}`);
export const reverseEntry = async (id: string, postingDate: string, reason: string) => withNotice(run(() => send<{ voucherNo: string }>(`/accounting/entries/${id}/reverse`, 'POST', { postingDate, reason })), (d) => [`Đã đảo chứng từ, bút toán đảo ${d?.voucherNo ?? ''} ngày ${dayOf(postingDate)}`, `Lý do: ${reason}`]);
export const closePeriod = async (month: string) => withNotice(run(() => send(`/accounting/periods/${month}/close`, 'POST')), () => `Đã khoá sổ kế toán tháng ${monthOf(month)}`);
export const reopenPeriod = async (month: string, reason: string) => withNotice(run(() => send(`/accounting/periods/${month}/reopen`, 'POST', { reason })), () => [`Đã mở lại sổ kế toán tháng ${monthOf(month)}`, `Lý do: ${reason}`]);
export const createAccount = async (body: Record<string, unknown>) => withNotice(run(() => send('/accounting/accounts', 'POST', body)), (d) => `Đã thêm tài khoản kế toán${tag(d, body)}`);
export const createSupplier = async (body: Record<string, unknown>) => withNotice(run(() => send<{ code: string }>('/accounting/suppliers', 'POST', body)), (d) => `Đã thêm nhà cung cấp${tag(d, body)}`);
export const updateSupplier = async (id: string, body: Record<string, unknown>) => withNotice(run(() => send(`/accounting/suppliers/${id}`, 'PATCH', body)), (d) => `Đã cập nhật nhà cung cấp${tag(d, body)}`);
export const createPurchaseInvoice = async (body: Record<string, unknown>) => withNotice(run(() => send<{ total: string }>('/accounting/purchase-invoices', 'POST', body)), (d) => `Đã ghi hoá đơn đầu vào${tag(body)}, tổng ${vnd(d?.total)}`);
export const cancelPurchaseInvoice = async (id: string, postingDate: string, reason: string) => withNotice(run(() => send(`/accounting/purchase-invoices/${id}/cancel`, 'POST', { postingDate, reason })), (d) => [`Đã huỷ hoá đơn đầu vào${tag(d)}`, `Lý do: ${reason}`]);
export const attachNonCashRef = async (id: string, ref: string, paidAt: string) => withNotice(run(() => send(`/accounting/purchase-invoices/${id}/non-cash-ref`, 'POST', { ref, paidAt })), () => `Đã gắn chứng từ chuyển khoản ${ref} cho hoá đơn đầu vào, trả ngày ${dayOf(paidAt)}`);
export const settle = async (body: Record<string, unknown>) => withNotice(run(() => send<{ voucherNo: string }>('/accounting/settlements', 'POST', body)), (d) => `Đã ghi thanh toán công nợ, chứng từ ${d?.voucherNo ?? ''}`);
export const fileVat = async (period: string) => withNotice(run(() => send<{ payable: string; carryForward: string }>(`/accounting/vat-returns/${period}/file`, 'POST')), (d) => `Đã chốt tờ khai GTGT kỳ ${period}: phải nộp ${vnd(d?.payable)}, chuyển kỳ sau ${vnd(d?.carryForward)}`);
export const revokeVat = async (period: string, reason: string) => withNotice(run(() => send(`/accounting/vat-returns/${period}/revoke`, 'POST', { reason })), () => [`Đã mở lại tờ khai GTGT kỳ ${period}`, `Lý do: ${reason}`]);
export const approveVariance = async (id: string, reason: string) => withNotice(run(() => send(`/accounting/purchase-invoices/${id}/approve-variance`, 'POST', { reason })), (d) => [`Đã duyệt chênh lệch hoá đơn đầu vào${tag(d)}`, `Lý do: ${reason}`]);
export const settleCard = async (paymentId: string, body: { netSettled: string; settledOn: string; bankRef?: string }) => withNotice(run(() => send<{ voucherNo: string | null; mdrFee: string }>(`/payments/${paymentId}/card-settlement`, 'POST', body)), (d) => `Đã đối soát tiền thẻ về ${vnd(body.netSettled)} ngày ${dayOf(body.settledOn)}, phí thẻ ${vnd(d?.mdrFee)}${d?.voucherNo ? `, chứng từ ${d.voucherNo}` : ''}`);
export const setAgentFct = async (agentId: string, body: { isForeign: boolean; fctVatBp?: number; fctCitBp?: number; fctGrossUp?: boolean }) => withNotice(run(() => send(`/sales-agents/${agentId}/fct`, 'PUT', body)), (d) => `Đã lưu thuế nhà thầu của đối tác${tag(d)}: ${body.isForeign ? 'đối tác nước ngoài' : 'đối tác trong nước'}`);
export const createFctInvoice = async (body: { propertyId: string; agentId: string; invoiceNo: string; invoiceDate: string; commission: string }) => withNotice(run(() => send(`/fct/invoices`, 'POST', body)), () => `Đã ghi hoá đơn hoa hồng ${body.invoiceNo}: ${vnd(body.commission)}`);
export const importStatement = async (body: { bankAccount: string; lines: { transactionRef: string; valueDate: string; amount: string; description: string }[] }) => withNotice(run(() => send<{ imported: number; duplicates: number; matched: number; unmatched: number }>('/bank-recon/import', 'POST', body)), (d) => `Đã nhập ${d?.imported ?? 0} dòng sao kê ${body.bankAccount}: khớp ${d?.matched ?? 0}, trùng ${d?.duplicates ?? 0}, còn treo ${d?.unmatched ?? 0}`);
export const autoMatchBank = async (bankAccount: string) => withNotice(run(() => send<{ matched: number }>('/bank-recon/auto-match', 'POST', { bankAccount })), (d) => `Đã khớp tự động ${d?.matched ?? 0} dòng sao kê ${bankAccount}`);
export const matchStatementLine = async (id: string, glLineId: string) => withNotice(run(() => send(`/bank-statement-lines/${id}/match`, 'POST', { glLineId })), () => 'Đã khớp dòng sao kê với bút toán');
export const ignoreStatementLine = async (id: string, reason: string) => withNotice(run(() => send(`/bank-statement-lines/${id}/ignore`, 'POST', { reason })), () => ['Đã bỏ qua dòng sao kê', `Lý do: ${reason}`]);
export const unmatchStatementLine = async (id: string, reason: string) => withNotice(run(() => send(`/bank-statement-lines/${id}/unmatch`, 'POST', { reason })), () => ['Đã bỏ khớp dòng sao kê', `Lý do: ${reason}`]);
export const setCashReserve = async (propertyId: string, amount: string | null) => withNotice(run(() => send(`/properties/${propertyId}/cash-reserve`, 'PUT', { amount })), () => `Đã ${amount ? `đặt mức tiền dự trữ tối thiểu ${vnd(amount)}` : 'bỏ mức tiền dự trữ tối thiểu'}`);
