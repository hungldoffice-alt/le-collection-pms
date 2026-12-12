'use server';
import { API_URL } from '@/lib/api';

const TOKEN = /^[A-Za-z0-9_-]{32}$/;

/** Khách nhận / từ chối lời mời nâng hạng (không cần đăng nhập) */
export async function answerUpgrade(token: string, accept: boolean): Promise<{ error?: string; room?: string }> {
  if (!TOKEN.test(token)) return { error: 'Liên kết không hợp lệ' };
  const r = await fetch(`${API_URL}/upgrade/${token}/${accept ? 'accept' : 'decline'}`, { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: '{}' });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return { error: Array.isArray(j?.message) ? j.message.join('; ') : (j?.message ?? `Lỗi ${r.status}`) };
  return { room: typeof j.room === 'string' ? j.room : undefined };
}
