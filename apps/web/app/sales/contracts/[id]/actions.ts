'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { withNotice } from '@/lib/notice';

type R = { error?: string };
const call = async (id: string, path: string, method: string, body: unknown): Promise<R> => {
  try {
    await api(path, { method, body: JSON.stringify(body) });
    revalidatePath(`/sales/contracts/${id}`);
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
};
export const saveTerms = async (id: string, body: { focPerPaid: number | null; focMaxPerGroup: number | null; tiers: { minRoomNights: number; rebateBp: number }[] }) => withNotice(call(id, `/contracts/${id}/wholesale-terms`, 'PUT', body), () => `Đã lưu điều khoản bán sỉ của hợp đồng: ${body.focPerPaid ? `${body.focPerPaid} phòng trả tiền được 1 phòng miễn phí` : 'không có phòng miễn phí'}, ${body.tiers.length} bậc thưởng`);
export const accrueRebate = async (id: string, period: string) => withNotice(call(id, `/contracts/${id}/rebate-accruals`, 'POST', { period }), () => `Đã trích thưởng sản lượng kỳ ${period} và ghi sổ`);
