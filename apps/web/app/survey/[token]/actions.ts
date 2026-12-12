'use server';
import { API_URL } from '@/lib/api';

export async function submitSurvey(token: string, input: { rating: number; recommend?: number; comment?: string }): Promise<{ error?: string; needsAttention?: boolean; reviewLinks?: { name: string; url: string }[] }> {
  if (!/^[a-f0-9]{24}$/.test(token)) return { error: 'Liên kết không hợp lệ' };
  const r = await fetch(`${API_URL}/survey/${token}`, { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return { error: Array.isArray(j?.message) ? j.message.join('; ') : (j?.message ?? `Lỗi ${r.status}`) };
  const links = Array.isArray(j.reviewLinks) ? (j.reviewLinks as { name: string; url: string }[]).filter((l) => typeof l?.url === 'string' && l.url.startsWith('https://')) : [];
  return { needsAttention: !!j.needsAttention, reviewLinks: links };
}
