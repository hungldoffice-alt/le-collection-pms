'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { withNotice } from '@/lib/notice';

async function run<T>(fn: () => Promise<T>): Promise<{ error?: string; data?: T }> {
  try {
    const data = await fn();
    revalidatePath('/package-entitlements');
    return { data };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
const post = <T,>(path: string, body: unknown) => api<T>(path, { method: 'POST', body: JSON.stringify(body) });

/** Phase 143: cơ sở phục vụ ghi đã dùng một lượt gói liên cơ sở (chuyển doanh thu phần đó sang cơ sở phục vụ) */
export const redeemEntitlement = async (id: string, reference: string) => withNotice(run(() => post<{ voucherNo: string }>(`/package-entitlements/${id}/redeem`, { reference })), (d) => [`Đã ghi khách dùng một lượt dịch vụ của gói, chứng từ ${d?.voucherNo ?? ''}`, `Tham chiếu ${reference}`]);
export const voidEntitlement = async (id: string, reason: string) => withNotice(run(() => post(`/package-entitlements/${id}/void`, { reason })), () => ['Đã huỷ lượt dịch vụ của gói', `Lý do: ${reason}`]);
