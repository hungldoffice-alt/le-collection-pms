import { test as base, expect, request, type APIRequestContext } from '@playwright/test';
import { ADMIN_PASSWORD, ADMIN_USER, API, P } from '../env';

export type Api = APIRequestContext;

/** Gọi API bằng tài khoản admin (dựng dữ liệu, kiểm kết quả ở tầng dữ liệu) */
export const test = base.extend<{}, { api: Api }>({
  api: [async ({}, use) => {
    const anon = await request.newContext({ baseURL: API.replace(/\/?$/, '/') });
    const r = await anon.post('auth/login', { data: { username: ADMIN_USER, password: ADMIN_PASSWORD } });
    const { accessToken } = await r.json();
    await anon.dispose();
    const ctx = await request.newContext({ baseURL: API.replace(/\/?$/, '/'), extraHTTPHeaders: { Authorization: `Bearer ${accessToken}` } });
    await use(ctx);
    await ctx.dispose();
  }, { scope: 'worker' }],
});
export { expect };

export async function json<T = any>(r: Awaited<ReturnType<Api['get']>>, status?: number): Promise<T> {
  if (status !== undefined && r.status() !== status) throw new Error(`${r.url()} → ${r.status()} (chờ ${status}): ${await r.text()}`);
  return r.json() as Promise<T>;
}

export async function businessDate(api: Api, pid = P): Promise<string> {
  const props = await json<{ id: string; businessDate: string }[]>(await api.get('properties'), 200);
  return props.find((p) => p.id === pid)!.businessDate.slice(0, 10);
}

export const addDays = (iso: string, n: number) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
export const dmy = (iso: string) => iso.split('-').reverse().join('/');

/** Phòng bán được của cơ sở, theo số phòng */
export async function rooms(api: Api, pid = P) {
  const c = await json<{ roomTypes: { isSellable: boolean; isActive: boolean; rooms: { id: string; number: string; hkStatus: string; isActive: boolean }[] }[] }>(await api.get(`properties/${pid}/config/rooms`), 200);
  return c.roomTypes.filter((t) => t.isSellable && t.isActive).flatMap((t) => t.rooms.filter((r) => r.isActive)).sort((a, b) => a.number.localeCompare(b.number));
}
