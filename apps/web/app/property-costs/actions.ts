'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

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
export const addLease = async (pid: string, body: Record<string, unknown>) => run(() => post(`/properties/${pid}/leases`, body));
export const addReading = async (pid: string, body: Record<string, unknown>) => run(() => post(`/properties/${pid}/utility-readings`, body));
export const addInterCompany = async (body: Record<string, unknown>) => run(() => post('/intercompany-charges', body));
export const ackUtilityAlert = async (id: string, note: string) => run(() => post(`/utility-alerts/${id}/ack`, { note }));
const patch = (path: string, body: unknown) => api(path, { method: 'PATCH', body: JSON.stringify(body) });
/** Phase 127: phụ lục hợp đồng (miễn tiền thuê, bậc tăng giá, % doanh thu), có lý do */
export const updateLeaseTerms = async (id: string, body: Record<string, unknown>) => run(() => patch(`/leases/${id}/terms`, body));
/** Phase 127: ghi nhận đã hoàn tiền cọc khi trả mặt bằng */
export const refundLeaseDeposit = async (id: string, body: { refundedOn: string; amount: string }) => run(() => post(`/leases/${id}/deposit-refund`, body));
/** Phase 127: trích trước tiền thuê tháng đã kết thúc (Nợ 6427 / Có 335) */
export const accrueLeases = async (pid: string, month: string) => run(() => post(`/properties/${pid}/lease-accruals`, { month }));
