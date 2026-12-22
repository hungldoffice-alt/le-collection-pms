'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { withNotice } from '@/lib/notice';

async function run(fn: () => Promise<unknown>): Promise<{ error?: string }> {
  try {
    await fn();
    revalidatePath('/admin/integrations/health');
    return {};
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}

/** Phase 132: chạy lại hàng đợi của một kết nối (hoá đơn điện tử, webhook), có giới hạn số việc mỗi lần */
export async function resyncConnector(connector: string) {
  return withNotice(run(() => api(`/integrations/${encodeURIComponent(connector)}/resync`, { method: 'POST', body: '{}' })), () => `Đã chạy lại hàng đợi của kết nối ${connector}`);
}
export async function checkIntegrations() {
  return withNotice(run(() => api('/integrations/health/check', { method: 'POST', body: '{}' })), () => 'Đã kiểm tra lại tình trạng mọi kết nối');
}
