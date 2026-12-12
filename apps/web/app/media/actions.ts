'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';

const err = (e: unknown) => {
  if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
  throw e;
};

export async function reviewMedia(pid: string, id: string, decision: 'APPROVE' | 'REJECT', reason?: string): Promise<{ error?: string }> {
  try {
    await api(`/properties/${pid}/media/${id}/review`, { method: 'POST', body: JSON.stringify({ decision, reason }) });
    revalidatePath('/media');
    return {};
  } catch (e) {
    return err(e);
  }
}

export async function archiveMedia(pid: string, id: string): Promise<{ error?: string }> {
  try {
    await api(`/properties/${pid}/media/${id}/archive`, { method: 'POST' });
    revalidatePath('/media');
    return {};
  } catch (e) {
    return err(e);
  }
}

export async function updateMedia(pid: string, id: string, body: { title?: string; altText?: string; sortOrder?: number; roomTypeId?: string | null }): Promise<{ error?: string }> {
  try {
    await api(`/properties/${pid}/media/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
    revalidatePath('/media');
    return {};
  } catch (e) {
    return err(e);
  }
}
