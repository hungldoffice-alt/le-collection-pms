'use server';
import { cookies } from 'next/headers';
import type { InboxItem, ReservationList } from '@/lib/api';
import { PROPERTY_COOKIE } from '@/lib/property-pages';
import { api } from '@/lib/server-api';

/** Chọn cơ sở làm việc ở thanh trên; chuỗi rỗng = toàn chuỗi */
export async function setPropertyAction(id: string) {
  if (id && /^[A-Z0-9_]{2,40}$/.test(id)) cookies().set(PROPERTY_COOKIE, id, { path: '/', maxAge: 60 * 60 * 24 * 365, sameSite: 'lax' });
  else cookies().delete(PROPERTY_COOKIE);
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
}

/** Tìm nhanh (Ctrl+K): đặt phòng của cơ sở đang chọn và hồ sơ khách. Không có quyền thì bỏ qua phần đó. */
export async function searchAction(q: string, propertyId: string | null): Promise<SearchHit[]> {
  const term = q.trim().slice(0, 60);
  if (term.length < 2) return [];
  const qs = encodeURIComponent(term);
  const [res, guests] = await Promise.all([
    propertyId && /^[A-Z0-9_]{2,40}$/.test(propertyId)
      ? api<ReservationList>(`/properties/${propertyId}/reservations?q=${qs}&size=6`).then((r) => r.rows, () => [])
      : Promise.resolve([]),
    api<{ rows: { id: string; fullName: string; nationality: string | null; stays: number; vip: string | null }[] }>(`/guests?q=${qs}`).then((r) => r.rows.slice(0, 6), () => []),
  ]);
  return [
    ...res.map((r) => ({
      kind: 'reservation' as const,
      id: r.id,
      title: `${r.code} · ${r.guest}`,
      subtitle: `${r.checkIn} → ${r.checkOut}${r.rooms.length ? `, phòng ${r.rooms.map((x) => x.number).join(', ')}` : ''}`,
      href: `/reservations/${r.id}`,
    })),
    ...guests.map((g) => ({
      kind: 'guest' as const,
      id: g.id,
      title: g.fullName,
      subtitle: [g.vip && `VIP ${g.vip}`, g.nationality, `${g.stays} lần lưu trú`].filter(Boolean).join(', '),
      href: `/guests/${g.id}`,
    })),
  ];
}
