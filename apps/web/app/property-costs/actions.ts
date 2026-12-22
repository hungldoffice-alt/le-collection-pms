'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { dayOf, monthOf, tag, vnd, withNotice } from '@/lib/notice';

async function run(fn: () => Promise<unknown>): Promise<{ error?: string }> {
  try {
    await fn();
    revalidatePath('/property-costs');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const post = (path: string, body: unknown) => api(path, { method: 'POST', body: JSON.stringify(body) });
export const addLease = async (pid: string, body: Record<string, unknown>) => withNotice(run(() => post(`/properties/${pid}/leases`, body)), () => `Đã thêm hợp đồng thuê${tag(body)}`);
export const addReading = async (pid: string, body: Record<string, unknown>) => withNotice(run(() => post(`/properties/${pid}/utility-readings`, body)), () => 'Đã ghi chỉ số điện, nước');
export const addInterCompany = async (body: Record<string, unknown>) => withNotice(run(() => post('/intercompany-charges', body)), () => `Đã ghi chi phí nội bộ ${vnd(body.amount)}`);
export const ackUtilityAlert = async (id: string, note: string) => withNotice(run(() => post(`/utility-alerts/${id}/ack`, { note })), () => ['Đã xử lý cảnh báo điện, nước', `Ghi chú: ${note}`]);
const patch = (path: string, body: unknown) => api(path, { method: 'PATCH', body: JSON.stringify(body) });
/** Phase 127: phụ lục hợp đồng (miễn tiền thuê, bậc tăng giá, % doanh thu), có lý do */
export const updateLeaseTerms = async (id: string, body: Record<string, unknown>) => withNotice(run(() => patch(`/leases/${id}/terms`, body)), () => 'Đã lưu phụ lục hợp đồng thuê');
/** Phase 127: ghi nhận đã hoàn tiền cọc khi trả mặt bằng */
export const refundLeaseDeposit = async (id: string, body: { refundedOn: string; amount: string }) => withNotice(run(() => post(`/leases/${id}/deposit-refund`, body)), () => `Đã ghi nhận lại tiền cọc thuê ${vnd(body.amount)} ngày ${dayOf(body.refundedOn)}`);
/** Phase 127: trích trước tiền thuê tháng đã kết thúc (Nợ 6427 / Có 335) */
export const accrueLeases = async (pid: string, month: string) => withNotice(run(() => post(`/properties/${pid}/lease-accruals`, { month })), () => `Đã trích trước tiền thuê tháng ${monthOf(month)}`);
