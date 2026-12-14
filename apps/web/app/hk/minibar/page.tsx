import { hasRooms } from '@lc/shared';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import type { Me, MinibarBoard, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { hasPermAt } from '@/lib/perm';
import { MinibarDesk } from './minibar-client';

/**
 * Ghi minibar khi khách đang ở (14/12/2026). Trước đây minibar chỉ ghi được lúc kiểm phòng trả. Buồng phòng ghi khi bổ sung minibar
 * lúc dọn phòng, lễ tân ghi khi khách gọi. Khoản ghi đi qua định tuyến folio (folio tổng đoàn, quy tắc của đặt phòng) như kiểm phòng trả.
 */
export default async function MinibarPage(props0: { searchParams: Promise<{ property?: string; room?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const global = me.roles.some((r) => r.propertyId === null);
  const mine = props.filter((p) => hasRooms(p.kind) && (global || me.roles.some((r) => r.propertyId === p.id)));
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0]?.id;
  if (!pid) return <EmptyState title="Tài khoản chưa được gán cơ sở nào" />;
  const board = await api<MinibarBoard>(`/properties/${pid}/minibar`);
  const canPost = ['HK.MINIBAR', 'HK.CHECKOUT.INSPECT', 'CH.POST'].some((c) => hasPermAt(me, c, pid));
  const canOpenFolio = me.roles.some((r) => (r.propertyId === null || r.propertyId === pid) && ['FRONT_OFFICE', 'MANAGER', 'ADMIN', 'ACCOUNTANT'].includes(r.role));
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href={`/hk?property=${pid}`} className="inline-flex h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" />Buồng phòng</Link>
      <PageHeader title="Ghi minibar" description="Ghi minibar khách đã dùng trong lúc đang ở: chọn phòng, bấm món, ghi vào folio. Khoản ghi theo định tuyến folio của đặt phòng (đoàn, công ty trả) như lúc kiểm phòng trả." />
      {mine.length > 1 && <PropertyChips items={mine} active={pid} href={(id) => `/hk/minibar?property=${id}`} />}
      {board.rooms.length === 0 ? (
        <EmptyState title="Không có phòng nào đang có khách" description="Minibar chỉ ghi cho phòng khách đã nhận phòng. Lúc khách trả phòng, ghi qua mục Kiểm phòng khách trả." />
      ) : (
        <MinibarDesk key={pid} rooms={board.rooms} recent={board.recentItems} initialRoomId={searchParams.room ?? null} canPost={canPost} canOpenFolio={canOpenFolio} />
      )}
    </div>
  );
}
