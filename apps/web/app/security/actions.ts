'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { type Notice } from '@/lib/notice';
import { noticeDetail } from '@lc/shared';

export async function ackAlert(id: string, note: string): Promise<{ error?: string; notice?: Notice }> {
  try {
    await api(`/security/alerts/${id}/ack`, { method: 'POST', body: JSON.stringify({ note: note.trim() || undefined }) });
    revalidatePath('/security');
    return { notice: { text: 'Đã ghi nhận cảnh báo bảo mật' } };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}

export type PanScan = { scannedAt: string; scanned: string[]; findings: { table: string; column: string; id: string; last4: string }[]; clean: boolean };
export async function runPanScan(): Promise<{ error?: string; data?: PanScan }> {
  try {
    return { data: await api<PanScan>('/security/pan-scan') };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}

export async function setNetwork(propertyId: string, cidrs: string[], reason: string): Promise<{ error?: string; notice?: Notice }> {
  try {
    await api(`/config/properties/${propertyId}/network`, { method: 'PUT', body: JSON.stringify({ allowedIpCidrs: cidrs, reason }) });
    revalidatePath('/security');
    return { notice: { text: `Đã lưu ${cidrs.length} dải mạng được phép thu chi`, detail: noticeDetail(`Lý do: ${reason}`) } };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}

export type RefundAlert = { id: string; name: string; singleLimit: string | null; shiftLimit: string | null };
export async function setRefundAlert(propertyId: string, singleLimit: string | null, shiftLimit: string | null, reason: string): Promise<{ error?: string; notice?: Notice }> {
  try {
    await api(`/config/properties/${propertyId}/refund-alert`, { method: 'PUT', body: JSON.stringify({ singleLimit, shiftLimit, reason }) });
    revalidatePath('/security');
    return { notice: { text: singleLimit || shiftLimit ? 'Đã lưu mức cảnh báo hoàn tiền' : 'Đã tắt cảnh báo hoàn tiền của cơ sở', detail: noticeDetail(`Lý do: ${reason}`) } };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}

/** Phase 76: khoá khẩn cấp (chỉ ADMIN) */
export type Lockdown = { id: string; reason: string; startedBy: string; startedAt: string; endedAt: string | null; endedBy: string | null; endNote: string | null };
export async function startLockdown(reason: string): Promise<{ error?: string; notice?: Notice; data?: { usersLoggedOut: number; sessionsRevoked: number } }> {
  try {
    const data = await api<{ usersLoggedOut: number; sessionsRevoked: number }>('/security/lockdown', { method: 'POST', body: JSON.stringify({ reason }) });
    revalidatePath('/security');
    return { data, notice: { text: `Đã khoá khẩn cấp hệ thống, đăng xuất ${data.usersLoggedOut} tài khoản`, detail: noticeDetail(`Lý do: ${reason}`) } };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
export async function endLockdown(note: string): Promise<{ error?: string; notice?: Notice }> {
  try {
    await api('/security/lockdown/end', { method: 'POST', body: JSON.stringify({ note }) });
    revalidatePath('/security');
    return { notice: { text: 'Đã mở khoá hệ thống, mọi người đăng nhập lại được' } };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
