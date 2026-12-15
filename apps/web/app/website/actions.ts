'use server';
import { api, ApiError } from '@/lib/server-api';

/** Xin đường vào trang quản trị website bằng tài khoản PMS: mã một lần, hết hạn sau 60 giây */
export async function openWebsiteAdmin(): Promise<{ url?: string; error?: string }> {
  try {
    const r = await api<{ url: string }>('/website/sso', { method: 'POST', body: '{}' });
    return { url: r.url };
  } catch (e) {
    if (e instanceof ApiError) return { error: Array.isArray(e.message) ? e.message.join(', ') : e.message };
    throw e;
  }
}
