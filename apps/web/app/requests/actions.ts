'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { withNotice } from '@/lib/notice';

async function run(fn: () => Promise<unknown>): Promise<{ error?: string }> {
  try {
    await fn();
  } catch (e) {
    if (e instanceof ApiError) return { error: e.message };
    throw e;
  }
  revalidatePath('/requests');
  return {};
}

export async function setRequestStatus(id: string, status: 'ACKNOWLEDGED' | 'DONE' | 'CANCELLED', note?: string, what?: string) {
  return withNotice(run(() => api(`/guest-requests/${id}/status`, { method: 'POST', body: JSON.stringify({ status, note: note?.trim() || undefined }) })), () => `${what || 'Yêu cầu của khách'}: ${status === 'DONE' ? 'đã làm xong' : status === 'CANCELLED' ? 'đã huỷ' : 'đã nhận, đang làm'}`);
}

export async function handleFeedback(id: string, note: string) {
  return withNotice(run(() => api(`/stay-feedback/${id}/handle`, { method: 'POST', body: JSON.stringify({ note }) })), () => ['Đã xử lý đánh giá của khách đang ở', `Ghi chú: ${note}`]);
}

export async function rotateQr(roomId: string, room?: string) {
  return withNotice(run(() => api(`/rooms/${roomId}/qr/rotate`, { method: 'POST' })), () => [`Đã đổi mã QR của phòng${room ? ` ${room}` : ''}, mã cũ hết dùng được`, 'In và dán lại mã mới trong phòng.']);
}

/** Vé 2 phút để mở WebSocket; token đăng nhập vẫn ở cookie httpOnly */
export async function socketTicket(): Promise<string | null> {
  try {
    return (await api<{ ticket: string }>('/auth/socket-ticket', { method: 'POST' })).ticket;
  } catch {
    return null;
  }
}
