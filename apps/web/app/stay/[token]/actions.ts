'use server';
import { isConciergeToken } from '@lc/shared';
import { API_URL } from '@/lib/api';

/** Gọi API công khai của QR concierge từ server (không gắn token nhân viên, không phụ thuộc CORS). */
async function post<T>(path: string, body: unknown): Promise<{ data?: T; error?: string }> {
  const r = await fetch(API_URL + path, { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return { error: Array.isArray(j?.message) ? j.message.join('; ') : (j?.message ?? `Lỗi ${r.status}`) };
  return { data: j as T };
}

export async function sendRequest(token: string, input: { preset: string; message?: string; preferredTime?: string; language: 'vi' | 'en' }) {
  if (!isConciergeToken(token)) return { error: 'QR không hợp lệ' };
  return post<{ id: string; status: string; createdAt: string; duplicate?: boolean }>(`/concierge/${token}/requests`, input);
}

export async function sendFeedback(token: string, input: { rating: number; comment?: string }) {
  if (!isConciergeToken(token)) return { error: 'QR không hợp lệ' };
  return post<{ rating: number }>(`/concierge/${token}/feedback`, input);
}
