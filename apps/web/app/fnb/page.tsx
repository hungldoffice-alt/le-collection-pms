import { fmtDate, fmtDateTime, hasOutlets, hasRooms } from '@lc/shared';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { vnd, type CashierShift, type FnbCheck, type FnbMenuItem, type FnbOpenCheck, type FnbOutlet, type InHouseGuest, type Me, type Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { PropertyChips } from '@/components/pms/property';
import { cn } from '@/lib/utils';
import { ui } from '@/lib/ui';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { CheckPanel, ClosedChecks, MenuPad, Seated, TableButton, WalkInButton } from './pos-client';
import { ShiftBar } from './shift-client';
import { CashShiftHint } from '@/components/pms/cash-shift-hint';

/** Nhà hàng, bar: chưa chọn bàn thì sơ đồ bàn chiếm cả màn hình; chọn bàn thì thực đơn bên trái, bill bên phải. */
export default async function FnbPage(
  props0: { searchParams: Promise<{ property?: string; outlet?: string; check?: string }> }
) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  const global = me.roles.some((r) => r.propertyId === null);
  const mine = props.filter((p) => hasOutlets(p.kind) && (global || me.roles.some((r) => r.propertyId === p.id)));
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0]?.id;
  if (!pid) return <p>Tài khoản chưa được gán cơ sở nào.</p>;
  const outlets = await api<FnbOutlet[]>(`/properties/${pid}/fnb/outlets`);
  const outlet = outlets.find((o) => o.id === searchParams.outlet) ?? outlets[0];
  if (!outlet) return <p>Cơ sở này chưa có điểm bán F&B.</p>;
  // Rà giao diện 13/12: dự báo ăn sáng sáng mai (bản gửi bếp 18:00) ngay trên màn hình F&B
  const prop = mine.find((p) => p.id === pid)!;
  const tomorrow = new Date(Date.parse(prop.businessDate.slice(0, 10) + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10);
  type Covers = { rooms: number; adults: number; children: number };
  const [menu, check, inHouse, shift, breakfast] = await Promise.all([
    api<FnbMenuItem[]>(`/fnb-outlets/${outlet.id}/menu`),
    searchParams.check ? api<FnbCheck>(`/fnb-checks/${searchParams.check}`) : Promise.resolve(null),
    api<InHouseGuest[]>(`/properties/${pid}/fnb/in-house`),
    api<CashierShift | null>(`/properties/${pid}/shifts/current`).catch(() => null),
    hasRooms(prop.kind)
      ? api<{ snapshot: (Covers & { revision: number; generatedAt: string }) | null; live: Covers; changedSinceSnapshot: number | null }>(`/properties/${pid}/breakfast/forecast?date=${tomorrow}`).catch(() => null)
      : Promise.resolve(null),
  ]);
  const bf = breakfast ? breakfast.snapshot ?? breakfast.live : null;
  const folioOpen = check?.settlement === 'DIRECT' && check.folioId ? (await api<{ status: string }>(`/folios/${check.folioId}`)).status === 'OPEN' : false;
  const base = `/fnb?property=${pid}&outlet=${outlet.id}`;
  const byTable = new Map(outlet.openChecks.filter((c) => c.tableId).map((c) => [c.tableId!, c]));
  const noTable = outlet.openChecks.filter((c) => !c.tableId);
  const canReopen = me.roles.some((r) => r.role === 'ADMIN' && (r.propertyId === null || r.propertyId === pid)) || !!me.perms?.some((p) => (p.propertyId === null || p.propertyId === pid) && p.codes.includes('POS.REOPEN'));

  const openTotal = outlet.openChecks.reduce((a, c) => a + Number(c.total), 0);
  const roomService = outlet.kind === 'ROOM_SERVICE';
  const label = (c: { tableId: string | null; guestName: string | null; number: string }) => outlet.tables.find((t) => t.id === c.tableId)?.name ?? c.guestName ?? c.number;

  // Đang mở một order: thực đơn bên trái, bill bên phải; bàn khác đang phục vụ thành hàng chip để đổi nhanh
  if (check) {
    return (
      <div className="space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <Link href={base} className="inline-flex min-h-11 items-center gap-1 self-start text-sm font-semibold text-primary"><ChevronLeft className="size-4" aria-hidden />Sơ đồ bàn</Link>
          <nav aria-label="Bàn đang phục vụ" className={ui.chipRow}>
            {outlet.openChecks.map((c) => <Link key={c.id} href={`${base}&check=${c.id}`} aria-current={c.id === check.id ? 'page' : undefined} className={ui.chip}>{label(c)}</Link>)}
          </nav>
        </div>
        {check.status === 'MERGED' && check.mergedIntoId && <p className="text-sm text-muted-foreground">Bill {check.number} đã gộp vào <Link className="underline" href={`${base}&check=${check.mergedIntoId}`}>bill khác</Link>.</p>}
        {/* Bill còn thu tiền được mà người thu chưa mở ca: nhắc ngay trên màn hình bill */}
        <CashShiftHint cash={!shift && (check.status === 'OPEN' || folioOpen)} propertyId={pid} />
        <div className={cn('grid gap-4', check.status === 'OPEN' ? 'md:grid-cols-[minmax(0,1fr)_20rem] xl:grid-cols-[minmax(0,1fr)_24rem]' : 'max-w-lg')}>
          {check.status === 'OPEN' ? (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h1 className="font-display text-2xl font-semibold">Gọi món</h1>
                <a href="#bill" className={cn(ui.link, 'md:hidden')}>Xem bill {vnd(check.totals.total)} ₫</a>
              </div>
              <MenuPad key={check.id} checkId={check.id} menu={menu.filter((m) => m.isActive)} />
            </section>
          ) : <h1 className="font-display text-2xl font-semibold">Hoá đơn {check.number}</h1>}
          <section id="bill" className="scroll-mt-20 md:self-start"><CheckPanel key={check.id} check={check} inHouse={inHouse} folioOpen={folioOpen} backHref={base} canReopen={canReopen} tables={outlet.tables.filter((t) => !byTable.has(t.id))} others={outlet.openChecks.filter((c) => c.id !== check.id).map((c) => ({ ...c, label: label(c) }))} /></section>
        </div>
      </div>
    );
  }

  const serving = outlet.openChecks.length;
  return (
    <div className="space-y-4">
      <PageHeader
        title="Nhà hàng, bar"
        description={`${outlet.name}, ${serving === 0 ? 'chưa có order nào' : `${serving} ${roomService || noTable.length ? 'order' : 'bàn'} đang phục vụ, tạm tính ${vnd(openTotal)} ₫`}`}
        actions={<><ClosedChecks base={base} checks={outlet.closedChecks} /><WalkInButton propertyId={pid} outletId={outlet.id} inHouse={inHouse} roomService={roomService} /></>}
        mobileAction={<WalkInButton propertyId={pid} outletId={outlet.id} inHouse={inHouse} roomService={roomService} compact />}
      />
      {mine.length > 1 && <PropertyChips items={mine} active={pid} href={(id) => `/fnb?property=${id}`} />}
      {outlets.length > 1 && (
        <nav aria-label="Điểm bán" className={ui.chipRow}>
          {outlets.map((o) => <Link key={o.id} href={`/fnb?property=${pid}&outlet=${o.id}`} aria-current={o.id === outlet.id ? 'page' : undefined} className={ui.chip}>{o.name}{o.openChecks.length > 0 && ` (${o.openChecks.length})`}</Link>)}
        </nav>
      )}
      <ShiftBar propertyId={pid} outletId={outlet.id} shift={shift} />

      {outlet.tables.length === 0 && noTable.length === 0 ? (
        <EmptyState title={roomService ? 'Chưa có order phục vụ phòng' : 'Chưa có order nào đang mở'} description={roomService ? 'Bấm Order phục vụ phòng, chọn khách đang ở rồi gọi món.' : 'Điểm bán này không có sơ đồ bàn: bấm Đơn mang đi để mở order.'} />
      ) : (
        <>
          <ul aria-label="Sơ đồ bàn" className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 sm:gap-4 lg:grid-cols-4">
            {outlet.tables.map((t) => {
              const c = byTable.get(t.id);
              return <li key={t.id}>{c ? <ServingCard href={`${base}&check=${c.id}`} name={t.name} c={c} /> : <TableButton propertyId={pid} outletId={outlet.id} table={t} />}</li>;
            })}
            {noTable.map((c) => <li key={c.id}><ServingCard href={`${base}&check=${c.id}`} name={c.guestName ?? c.number} c={c} /></li>)}
          </ul>
          <p className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-2"><span className="size-4 rounded border border-warning/50 bg-warning/10" aria-hidden />Đang phục vụ, kèm thời gian ngồi</span>
            <span className="inline-flex items-center gap-2"><span className="size-4 rounded border border-dashed border-input bg-card" aria-hidden />Trống, bấm để mở order</span>
          </p>
        </>
      )}

      {breakfast && bf && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border bg-card px-4 py-2 text-sm">
          <span className="font-semibold">Ăn sáng {fmtDate(tomorrow)}</span>
          <span className="sm:ml-auto">{bf.adults + bf.children} suất{bf.adults + bf.children > 0 && ` (${bf.adults} người lớn, ${bf.children} trẻ em, ${bf.rooms} phòng)`}, {breakfast.snapshot ? `đã gửi bếp lúc ${fmtDateTime(breakfast.snapshot.generatedAt)}` : 'máy tự gửi bếp lúc 18:00'}</span>
          {!!breakfast.changedSinceSnapshot && <span className="font-medium text-warning">{breakfast.changedSinceSnapshot > 0 ? 'Tăng' : 'Giảm'} {Math.abs(breakfast.changedSinceSnapshot)} suất từ lúc gửi</span>}
          <Link href={`/breakfast/forecast?property=${pid}&date=${tomorrow}`} className={ui.link}>Xem dự báo</Link>
        </div>
      )}
      <div className="sm:hidden"><ClosedChecks base={base} checks={outlet.closedChecks} full /></div>
    </div>
  );
}

function ServingCard({ href, name, c }: { href: string; name: string; c: FnbOpenCheck }) {
  return (
    <Link href={href} className="flex h-full min-h-[6.5rem] flex-col justify-between rounded-xl border border-warning/50 bg-warning/10 p-3 transition-colors hover:border-warning sm:min-h-36 sm:p-4">
      <span className="flex items-start justify-between gap-2">
        <span className="min-w-0 break-words text-xl font-semibold sm:text-2xl">{name}</span>
        <Seated at={c.openedAt} className="shrink-0 pt-1 text-xs font-semibold text-warning" />
      </span>
      <span className="mt-2 block">
        {c.pending > 0 && <span className="block text-xs font-medium text-destructive">{c.pending} món chưa báo bếp</span>}
        {!!c.held && <span className="block text-xs text-muted-foreground">{c.held} món chờ gọi lượt</span>}
        <span className="block text-xs">{c.covers} khách</span>
        <span className="block font-semibold tabular-nums">{Number(c.total) > 0 ? `${vnd(c.total)} ₫` : 'Chưa có món'}</span>
      </span>
    </Link>
  );
}
