import { fmtDate, fmtDateTime, hasOutlets, hasRooms } from '@lc/shared';
import Link from 'next/link';
import { vnd, type CashierShift, type FnbCheck, type FnbMenuItem, type FnbOutlet, type InHouseGuest, type Me, type Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { PropertyChips } from '@/components/pms/property';
import { cn } from '@/lib/utils';
import { CheckPanel, MenuPad, TableButton, WalkInButton } from './pos-client';
import { ShiftBar } from './shift-client';

/** Màn hình gọi món cho máy tính bảng: sơ đồ bàn, thực đơn, order hiện tại, tính tiền. */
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

  return (
    <div className="space-y-4">
      <h1 className="sr-only">Nhà hàng, bar</h1>
      {mine.length > 1 && <PropertyChips items={mine} active={pid} href={(id) => `/fnb?property=${id}`} />}
      <div className="flex flex-wrap items-center gap-2">
        {outlets.map((o) => (
          <Link key={o.id} href={`/fnb?property=${pid}&outlet=${o.id}`} className={cn('rounded-md border px-3 py-1.5 text-sm font-medium', o.id === outlet.id ? 'border-brand bg-brand text-brand-fg' : 'border-border')}>{o.name}</Link>
        ))}
        <span className="ml-auto text-sm text-muted-foreground">{outlet.openChecks.length} order đang mở · {vnd(outlet.openChecks.reduce((a, c) => a + Number(c.total), 0))} ₫</span>
      </div>

      <ShiftBar propertyId={pid} outletId={outlet.id} shift={shift} />
      {breakfast && bf && (
        <Link href={`/breakfast/forecast?property=${pid}&date=${tomorrow}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 rounded-xl border bg-card px-4 py-3 text-sm hover:border-primary">
          <span className="font-medium">Ăn sáng {fmtDate(tomorrow)}</span>
          <span><span className="text-xl font-semibold tabular-nums">{bf.adults + bf.children}</span> suất <span className="text-muted-foreground">({bf.adults} người lớn, {bf.children} trẻ em, {bf.rooms} phòng)</span></span>
          <span className="text-muted-foreground">{breakfast.snapshot ? `Đã gửi bếp lúc ${fmtDateTime(breakfast.snapshot.generatedAt)}` : 'Chưa gửi bếp, máy tự gửi lúc 18:00'}</span>
          {!!breakfast.changedSinceSnapshot && <span className="font-medium text-warning">{breakfast.changedSinceSnapshot > 0 ? 'Tăng' : 'Giảm'} {Math.abs(breakfast.changedSinceSnapshot)} suất từ lúc gửi</span>}
        </Link>
      )}
      {check?.status === 'MERGED' && check.mergedIntoId && <p className="text-sm text-muted-foreground">Bill {check.number} đã gộp vào <Link className="underline" href={`${base}&check=${check.mergedIntoId}`}>bill khác</Link>.</p>}

      {/* Máy tính bảng ngang và máy tính nhỏ: 2 cột (bàn | món), hoá đơn xuống dưới; màn rộng: 3 cột */}
      <div className="grid gap-4 md:grid-cols-[220px_1fr] 2xl:grid-cols-[260px_1fr_360px]">
        <section className="space-y-3">
          <h2 className="text-sm font-semibold text-muted-foreground">Bàn</h2>
          <div className="grid grid-cols-3 gap-2 md:grid-cols-2">
            {outlet.tables.map((t) => {
              const c = byTable.get(t.id);
              return c ? (
                <Link key={t.id} href={`${base}&check=${c.id}`} className={cn('rounded-lg border-2 p-2 text-left', check?.id === c.id ? 'border-brand bg-brand text-brand-fg' : 'border-warning/30 bg-warning/5')}>
                  <div className="font-semibold">{t.name}</div>
                  <div className="text-xs opacity-80">{c.covers} khách · {vnd(c.total)}</div>
                  {c.pending > 0 && <div className={cn('text-xs font-medium', check?.id === c.id ? 'text-gold' : 'text-destructive')}>{c.pending} món chưa báo bếp</div>}
                  {!!c.held && <div className="text-xs opacity-80">{c.held} món chờ gọi lượt</div>}
                </Link>
              ) : (
                <TableButton key={t.id} propertyId={pid} outletId={outlet.id} table={t} />
              );
            })}
          </div>
          <WalkInButton propertyId={pid} outletId={outlet.id} inHouse={inHouse} roomService={outlet.kind === 'ROOM_SERVICE'} />
          {noTable.map((c) => (
            <Link key={c.id} href={`${base}&check=${c.id}`} className={cn('block rounded-lg border p-2 text-sm', check?.id === c.id ? 'border-brand bg-brand text-brand-fg' : 'border-border')}>
              {c.number} · {c.guestName ?? 'Không bàn'} · {vnd(c.total)}
            </Link>
          ))}
          {outlet.closedChecks.length > 0 && (
            <details className="rounded-lg border border-border p-2 text-sm" open={!!check && check.status === 'SETTLED'}>
              <summary className="cursor-pointer font-medium">Hóa đơn đã thanh toán 24 giờ qua ({outlet.closedChecks.length})</summary>
              <ul className="mt-2 space-y-1">
                {outlet.closedChecks.map((c) => (
                  <li key={c.id}>
                    <Link href={`${base}&check=${c.id}`} className={cn('flex justify-between gap-2 rounded px-1 py-0.5', check?.id === c.id ? 'bg-brand text-brand-fg' : 'hover:bg-muted')}>
                      <span className="truncate">{c.table ? `Bàn ${c.table}` : c.guestName ?? c.number} · {new Date(c.settledAt).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' })}{c.settlement === 'ROOM' ? ' · vào phòng' : ''}</span>
                      <span className="tabular-nums">{vnd(c.total)}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </section>

        <section>
          {check?.status === 'OPEN' ? <MenuPad key={check.id} checkId={check.id} menu={menu.filter((m) => m.isActive)} /> : (
            <div className="flex h-full min-h-64 items-center justify-center rounded-lg border border-dashed border-border p-6 text-center text-sm text-muted-foreground">
              Chọn bàn trống để mở order, hoặc chọn bàn đang phục vụ để gọi thêm món, báo bếp, tính tiền.
            </div>
          )}
        </section>

        <section className="md:col-span-2 2xl:col-span-1">{check && <CheckPanel key={check.id} check={check} inHouse={inHouse} folioOpen={folioOpen} backHref={base} canReopen={canReopen} others={outlet.openChecks.filter((c) => c.id !== check.id)} />}</section>
      </div>
    </div>
  );
}
