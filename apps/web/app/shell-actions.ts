'use server';
import { cookies } from 'next/headers';
import type { InboxItem, ReservationList } from '@/lib/api';
import { PROPERTY_COOKIE } from '@/lib/property-pages';
import { api } from '@/lib/server-api';

/**
 * Ghi nhớ cơ sở làm việc (chọn ở thanh trên, hoặc chủ động mở trang của một cơ sở); chuỗi rỗng = toàn chuỗi.
 * Chỉ ghi nhớ cơ sở mà máy chủ xác nhận tài khoản này được vào: GET /properties đã lọc theo tài khoản. Cơ sở lạ thì giữ nguyên lựa chọn cũ.
 */
export async function setPropertyAction(id: string) {
  if (!id) return void (await cookies()).delete(PROPERTY_COOKIE);
  if (!/^[A-Z0-9_]{2,40}$/.test(id)) return;
  const mine = await api<{ id: string }[]>('/properties').catch(() => null);
  if (!mine?.some((p) => p.id === id)) return;
  (await cookies()).set(PROPERTY_COOKIE, id, { path: '/', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' });
}

/** Việc cần làm của tài khoản ở các cơ sở đang xem (chỉ đếm việc thuộc vai trò của mình) */
export async function inboxAction(propertyIds: string[]): Promise<(InboxItem & { propertyId: string })[]> {
  const ids = propertyIds.filter((id) => /^[A-Z0-9_]{2,40}$/.test(id)).slice(0, 10);
  const all = await Promise.all(
    ids.map((pid) =>
      api<{ items: InboxItem[] }>(`/properties/${pid}/inbox`).then(
        (r) => r.items.map((i) => ({ ...i, propertyId: pid })),
        () => [],
      ),
    ),
  );
  return all.flat();
}

export interface SearchHit {
  kind: 'reservation' | 'guest';
  id: string;
  title: string;
  subtitle: string;
  href: string;
  /** Đặt phòng: để hiện trạng thái, ngày ở, phòng, cơ sở và nút thao tác ngay trên kết quả */
  code?: string;
  guest?: string;
  status?: string;
  checkIn?: string;
  checkOut?: string;
  rooms?: string[];
  balance?: string;
  propertyId?: string;
  vip?: string | null;
}

const PID = /^[A-Z0-9_]{2,40}$/;

/**
 * Tìm nhanh (Ctrl+K): đặt phòng (mã, mã OTA, tên khách, số phòng) và hồ sơ khách.
 * Đang chọn một cơ sở thì tìm trong cơ sở đó; xem toàn chuỗi thì tìm ở mọi cơ sở được giao (tối đa 8).
 * Không có quyền ở cơ sở nào thì bỏ qua phần đó.
 */
export async function searchAction(q: string, propertyIds: string[]): Promise<SearchHit[]> {
  const term = q.trim().slice(0, 60);
  if (term.length < 2) return [];
  const qs = encodeURIComponent(term);
  const ids = propertyIds.filter((id) => PID.test(id)).slice(0, 8);
  const per = ids.length > 1 ? 4 : 8;
  const [res, guests] = await Promise.all([
    Promise.all(
      ids.map((pid) =>
        api<ReservationList>(`/properties/${pid}/reservations?q=${qs}&size=${per}`).then((r) => r.rows.map((x) => ({ ...x, pid })), () => []),
      ),
    ).then((x) => x.flat()),
    api<{ rows: { id: string; fullName: string; nationality: string | null; stays: number; vip: string | null }[] }>(`/guests?q=${qs}`).then((r) => r.rows.slice(0, 6), () => []),
  ]);
  // Đang ở và sắp đến lên trước, rồi mới tới đã đi, huỷ
  const rank: Record<string, number> = { CHECKED_IN: 0, CONFIRMED: 1, TENTATIVE: 2, WAITLIST: 3, CHECKED_OUT: 4, NO_SHOW: 5, CANCELLED: 6 };
  res.sort((a, b) => (rank[a.status] ?? 9) - (rank[b.status] ?? 9) || a.checkIn.localeCompare(b.checkIn));
  return [
    ...res.slice(0, 12).map((r) => ({
      kind: 'reservation' as const,
      id: r.id,
      title: `${r.code} · ${r.guest}`,
      subtitle: `${r.checkIn} → ${r.checkOut}${r.rooms.length ? `, phòng ${r.rooms.map((x) => x.number).join(', ')}` : ''}`,
      href: `/reservations/${r.id}`,
      code: r.code,
      guest: r.guest,
      status: r.status,
      checkIn: r.checkIn,
      checkOut: r.checkOut,
      rooms: r.rooms.map((x) => x.number),
      balance: r.balance,
      propertyId: r.pid,
    })),
    ...guests.map((g) => ({
      kind: 'guest' as const,
      id: g.id,
      title: g.fullName,
      subtitle: [g.nationality, `${g.stays} lần lưu trú`].filter(Boolean).join(', '),
      href: `/guests/${g.id}`,
      vip: g.vip,
    })),
  ];
}

/** Đánh dấu đã xem "Có gì mới" tới mục này (lưu theo tài khoản trên máy chủ, đổi máy không hiện lại) */
export async function markReleaseSeenAction(id: string) {
  if (!/^[\w.-]{1,40}$/.test(id)) return;
  await api('/auth/me/release', { method: 'POST', body: JSON.stringify({ id }) }).catch(() => null);
}

export type MaintenanceBannerState = { phase: 'COUNTDOWN' | 'ACTIVE'; id: string; startsAt: string; endsAt: string; message: string; urgent: boolean } | null;

/** Phase 145: băng bảo trì trên mọi trang (đếm ngược 30 phút trước, đang bảo trì thì chỉ xem). Lỗi mạng = không hiện băng. */
export async function maintenanceStatusAction(): Promise<MaintenanceBannerState> {
  const s = await api<{ banner: (Exclude<MaintenanceBannerState, null> & Record<string, unknown>) | null }>('/system/maintenance/status').catch(() => null);
  const b = s?.banner;
  return b ? { phase: b.phase, id: b.id, startsAt: String(b.startsAt), endsAt: String(b.endsAt), message: b.message, urgent: !!b.urgent } : null;
}
