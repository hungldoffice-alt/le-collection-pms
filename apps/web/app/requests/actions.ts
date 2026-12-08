'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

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

export async function setRequestStatus(id: string, status: 'ACKNOWLEDGED' | 'DONE' | 'CANCELLED', note?: string) {
  return run(() => api(`/guest-requests/${id}/status`, { method: 'POST', body: JSON.stringify({ status, note: note?.trim() || undefined }) }));
}

export async function handleFeedback(id: string, note: string) {
  return run(() => api(`/stay-feedback/${id}/handle`, { method: 'POST', body: JSON.stringify({ note }) }));
}

export async function rotateQr(roomId: string) {
  return run(() => api(`/rooms/${roomId}/qr/rotate`, { method: 'POST' }));
}

/** Vé 2 phút để mở WebSocket; token đăng nhập vẫn ở cookie httpOnly */
export async function socketTicket(): Promise<string | null> {
  try {
    return (await api<{ ticket: string }>('/auth/socket-ticket', { method: 'POST' })).ticket;
  } catch {
    return null;
  }
}
