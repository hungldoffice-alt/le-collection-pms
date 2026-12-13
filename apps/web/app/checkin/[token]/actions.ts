'use server';
import { API_URL } from '@/lib/api';

const TOKEN = /^[A-Za-z0-9_-]{32}$/;

/** Khách gửi thông tin nhận phòng trước (không cần đăng nhập; liên kết riêng của đặt phòng) */
export async function submitPrearrival(token: string, body: Record<string, unknown>): Promise<{ error?: string; ok?: boolean }> {
  if (!TOKEN.test(token)) return { error: 'Liên kết không hợp lệ' };
  const r = await fetch(`${API_URL}/prearrival/${token}`, { method: 'POST', cache: 'no-store', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) return { error: Array.isArray(j?.message) ? j.message.join('; ') : (j?.message ?? `Lỗi ${r.status}`) };
  return { ok: true };
}
