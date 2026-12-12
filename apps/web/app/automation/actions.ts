'use server';
import { revalidatePath } from 'next/cache';
import { api, ApiError } from '@/lib/server-api';
import type { RuleDraft } from './types';

const msg = (e: ApiError) => (Array.isArray(e.message) ? e.message.join('; ') : e.message);

export async function saveRule(pid: string, d: RuleDraft): Promise<{ error?: string; ok?: { code: string; version: number } }> {
  try {
    const ok = await api<{ code: string; version: number }>(`/properties/${pid}/automation-rules`, { method: 'POST', body: JSON.stringify(d) });
    revalidatePath('/automation');
    return { ok };
  } catch (e) {
    if (e instanceof ApiError) return { error: msg(e) };
    throw e;
  }
}

export async function previewRule(pid: string, d: RuleDraft, reservationCode: string): Promise<{ error?: string; data?: { errors: string[]; matched: boolean; facts: Record<string, unknown> | null; description: string | null } }> {
  try {
    return { data: await api(`/properties/${pid}/automation-rules/preview`, { method: 'POST', body: JSON.stringify({ ...d, reservationCode }) }) };
  } catch (e) {
    if (e instanceof ApiError) return { error: msg(e) };
    throw e;
  }
}

export async function deactivateRule(id: string): Promise<{ error?: string }> {
  try {
    await api(`/automation-rules/${id}/deactivate`, { method: 'POST' });
  } catch (e) {
    if (e instanceof ApiError) return { error: msg(e) };
    throw e;
  }
  revalidatePath('/automation');
  return {};
}
