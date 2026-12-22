'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { withNotice } from '@/lib/notice';

type R = { error?: string };
const put = async (path: string, body: unknown): Promise<R> => {
  try {
    await api(path, { method: 'PUT', body: JSON.stringify(body) });
    revalidatePath('/marketing/meta-search');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
};
export const saveMetaSetting = async (body: { propertyId: string; channel: string; costModel: string; commissionBp?: number; isActive?: boolean }) => withNotice(put('/marketing/meta-search/settings', body), () => `Đã lưu cài đặt kênh so giá ${body.channel}`);
export const saveMetaCosts = async (body: { propertyId: string; channel: string; rows: { date: string; clicks: number; impressions?: number; cost: string }[]; source: 'MANUAL' | 'CSV' }) => withNotice(put('/marketing/meta-search/costs', body), () => `Đã lưu chi phí kênh so giá ${body.channel}: ${body.rows.length} ngày`);
