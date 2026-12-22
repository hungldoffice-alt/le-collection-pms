'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import { type Notice } from '@/lib/notice';

const err = (e: unknown) => {
  if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
  throw e;
};

export async function reviewMedia(pid: string, id: string, decision: 'APPROVE' | 'REJECT', reason?: string): Promise<{ error?: string; notice?: Notice }> {
  try {
    await api(`/properties/${pid}/media/${id}/review`, { method: 'POST', body: JSON.stringify({ decision, reason }) });
    revalidatePath('/media');
    return { notice: { text: `Đã ${decision === 'APPROVE' ? 'duyệt' : 'từ chối'} ảnh, video` } };
  } catch (e) {
    return err(e);
  }
}

export async function archiveMedia(pid: string, id: string): Promise<{ error?: string; notice?: Notice }> {
  try {
    await api(`/properties/${pid}/media/${id}/archive`, { method: 'POST' });
    revalidatePath('/media');
    return { notice: { text: 'Đã cất ảnh, video vào kho lưu trữ' } };
  } catch (e) {
    return err(e);
  }
}

export async function updateMedia(pid: string, id: string, body: { title?: string; altText?: string; sortOrder?: number; roomTypeId?: string | null }): Promise<{ error?: string; notice?: Notice }> {
  try {
    await api(`/properties/${pid}/media/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
    revalidatePath('/media');
    return { notice: { text: `Đã cập nhật thông tin ảnh, video${body.title ? ` "${body.title}"` : ''}` } };
  } catch (e) {
    return err(e);
  }
}
