'use server';
import { revalidatePath } from 'next/cache';
import type { PayrollConfig } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { dayOf, monthOf, tag, vnd, withNotice } from '@/lib/notice';

type Result<T = unknown> = { error?: string; data?: T };
async function run<T>(fn: () => Promise<T>): Promise<Result<T>> {
  try {
    const data = await fn();
    revalidatePath('/payroll');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const send = <T>(path: string, method: string, body?: unknown) => api<T>(path, { method, body: JSON.stringify(body ?? {}) });

export const computePayroll = async (pid: string, month: string) => withNotice(run(() => send<{ lineCount: number; skipped: { code: string; fullName: string; reason: string }[] }>(`/properties/${pid}/payroll`, 'POST', { month })), (d) => `Đã tính lương tháng ${monthOf(month)}: ${d?.lineCount ?? 0} phiếu${d?.skipped?.length ? `, bỏ qua ${d.skipped.length} người` : ''}`);
export const setPayrollLine = async (id: string, bonus: string, note: string, advance?: string, adjustment?: string) => withNotice(run(() => send(`/payroll-lines/${id}`, 'PATCH', { bonus, note, ...(advance !== undefined ? { advance } : {}), ...(adjustment !== undefined ? { adjustment } : {}) })), (d) => `Đã lưu phiếu lương${tag(d)}: thưởng ${vnd(bonus || '0')}${advance ? `, tạm ứng ${vnd(advance)}` : ''}${adjustment ? `, điều chỉnh ${vnd(adjustment)}` : ''}`);
export const approvePayroll = async (id: string) => withNotice(run(() => send<{ voucherNo: string | null }>(`/payroll/${id}/approve`, 'POST')), (d) => `Đã duyệt bảng lương${d?.voucherNo ? `, chứng từ ${d.voucherNo}` : ''}`);
export const payPayroll = async (id: string, method: 'BANK' | 'CASH', date: string) => withNotice(run(() => send<{ payVoucherNo: string | null }>(`/payroll/${id}/pay`, 'POST', { method, date })), (d) => `Đã chi lương ${method === 'BANK' ? 'qua ngân hàng' : 'bằng tiền mặt'} ngày ${dayOf(date)}${d?.payVoucherNo ? `, chứng từ ${d.payVoucherNo}` : ''}`);
export const cancelPayroll = async (id: string, reason: string) => withNotice(run(() => send<{ reversalVoucherNo: string | null }>(`/payroll/${id}/cancel`, 'POST', { reason })), (d) => [`Đã huỷ bảng lương${d?.reversalVoucherNo ? `, bút toán đảo ${d.reversalVoucherNo}` : ''}`, `Lý do: ${reason}`]);
export const saveSettings = async (config: Partial<PayrollConfig>) => withNotice(run(() => send('/payroll-settings', 'PUT', { config })), () => 'Đã lưu tham số tính lương');
