import { FilterForm } from '@/components/pms/filter-form';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { fmtDate, fmtDateTime, hasRooms, parLabel, LINEN_MOVE_LABEL, LINEN_STATE_LABEL } from '@lc/shared';
import { vnd, type Me, type Property } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { AddSheet } from '@/components/pms/add-sheet';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { DateInput } from '@/components/pms/date-input';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import { ui } from '@/lib/ui';
import { LinenItemForm } from '../linen-client';
import { AckParAlert, ParCheckButton, ParItemRow, StockForm } from './client';

type Par = { perTurn: number; target: number; ratioPct: number | null; shortfall: number; belowAlert: boolean };
type States = { ON_PROPERTY_CLEAN: number; IN_TRANSIT: number; AT_LAUNDRY_PLANT: number };
type ItemPar = {
  item: { id: string; code: string; name: string; perRoomQty: number; parPct: number; unitCost: string | null; expectedLifeCycles: number | null };
  chain: States & { usable: number; rooms: number; par: Par };
  byProperty: (States & { propertyId: string; property: string; rooms: number; usable: number; par: Par })[];
};
type Overview = { alertPct: number; alertLabel: string; items: ItemPar[]; alerts: { id: string; alertDate: string; ratioPct: number; usable: number; target: number; shortfall: number; item: { code: string; name: string } }[] };
type Lifecycle = {
  from: string; to: string; occupiedRooms: number; totalWriteOff: string; costPerOccupiedRoom: string | null;
  rows: { itemId: string; name: string; sent: number; cleanReturned: number; rewash: number; rewashBp: number | null; discarded: number; lost: number; lossBp: number | null; writeOffValue: string; costPerOccupiedRoom: string | null; avgCycles: number | null; expectedLifeCycles: number | null; nearEndOfLife: boolean }[];
};
type Move = { id: string; kind: string; fromState: string | null; toState: string | null; qty: number; reason: string | null; createdAt: string; createdBy: string; item: { name: string }; manifest: { manifestNo: string } | null };

const vnToday = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
const minusDays = (d: string, n: number) => new Date(Date.parse(d + 'T00:00:00Z') - n * 864e5).toISOString().slice(0, 10);
const bp = (v: number | null) => (v === null ? '—' : `${(v / 100).toLocaleString('vi-VN', { maximumFractionDigits: 2 })}%`);
const ISO = /^\d{4}-\d{2}-\d{2}$/;

function ParCell({ par, alertPct }: { par: Par; alertPct: number }) {
  if (par.ratioPct === null) return <span className="text-xs text-muted-foreground">Chưa đặt định mức</span>;
  return (
    <span className="inline-flex items-center gap-1">
      <Badge variant={par.belowAlert ? 'destructive' : par.ratioPct < alertPct + 20 ? 'warning' : 'success'}>{parLabel(par.ratioPct)}</Badge>
      {par.shortfall > 0 && <span className="text-xs text-muted-foreground">thiếu {par.shortfall}</span>}
    </span>
  );
}

/**
 * Phase 130: tồn đồ vải theo 3 trạng thái (tại cơ sở, đang chuyển, ở xưởng giặt), định mức theo số phòng toàn chuỗi,
 * vòng đời (giặt lại, hỏng, mất, chi phí trên phòng có khách).
 */
export default async function LinenParPage(
  props0: { searchParams: Promise<{ property?: string; from?: string; to?: string }> }
) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const global = me.roles.some((r) => r.propertyId === null);
  const mine = props.filter((p) => hasRooms(p.kind) && (global || me.roles.some((r) => r.propertyId === p.id)));
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0]?.id;
  if (!pid) return <EmptyState title="Tài khoản chưa được gán cơ sở có phòng" />;
  const today = vnToday();
  const to = ISO.test(searchParams.to ?? '') ? searchParams.to! : today;
  const from = ISO.test(searchParams.from ?? '') ? searchParams.from! : minusDays(to, 29);
  let ov: Overview, life: Lifecycle, moves: Move[];
  try {
    [ov, life, moves] = await Promise.all([
      api<Overview>('/linen/par'),
      api<Lifecycle>(`/properties/${pid}/linen-lifecycle?from=${from}&to=${to}`),
      api<Move[]>(`/properties/${pid}/linen-movements`),
    ]);
  } catch (e) {
    return <Alert variant="destructive">{e instanceof ApiError ? e.message : 'Không tải được tồn đồ vải.'}</Alert>;
  }
  const at = (r: { propertyId: string | null; role: string }) => r.propertyId === null || r.propertyId === pid;
  const isMgr = me.roles.some((r) => at(r) && (r.role === 'MANAGER' || r.role === 'ADMIN'));
  const canMove = isMgr || me.roles.some((r) => at(r) && r.role === 'HOUSEKEEPING');
  const pname = mine.find((p) => p.id === pid)?.name ?? pid;

  return (
    <div className="max-w-6xl space-y-5">
      <Link href={`/hk/linen?property=${pid}`} className="inline-flex h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" />Giao nhận đồ vải</Link>
      <PageHeader
        title="Tồn, định mức đồ vải"
        description={`Đồ vải chung cho cả chuỗi. Định mức tính bằng số lượt đủ thay cho toàn bộ phòng: 3 lượt là một lượt trên giường, một lượt ở xưởng, một lượt trong kho. Dưới ${ov.alertLabel} thì máy báo mua thêm.`}
        actions={isMgr ? <ParCheckButton /> : undefined}
      />

      {ov.alerts.length > 0 && (
        <section className="space-y-2 rounded-lg border border-destructive/30 bg-destructive/5 p-3">
          <h2 className="text-sm font-semibold">Cần mua thêm ({ov.alerts.length})</h2>
          <ul className="space-y-1 text-sm">
            {ov.alerts.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center gap-2">
                <span>{fmtDate(a.alertDate)}: {a.item.name} còn {a.usable} cái dùng được ({parLabel(a.ratioPct)}), cần {a.target}, thiếu {a.shortfall}.</span>
                {isMgr && <AckParAlert id={a.id} />}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className="space-y-2">
        <h2 className="font-semibold">Toàn chuỗi</h2>
        {ov.items.length === 0 ? (
          <EmptyState
            title="Chưa có loại đồ vải nào"
            description={isMgr ? 'Thêm các loại đồ vải của khách sạn (khăn tắm, ga giường, vỏ gối…) để theo dõi tồn và định mức.' : 'Nhờ quản lý thêm các loại đồ vải để theo dõi tồn và định mức.'}
            action={isMgr ? <AddSheet label="Thêm loại đồ vải" variant="primary" description="Danh mục đồ vải dùng chung cho cả chuỗi."><LinenItemForm /></AddSheet> : undefined}
          />
        ) : (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr><th className="min-w-32 py-1">Loại</th><th className="text-right">{LINEN_STATE_LABEL.ON_PROPERTY_CLEAN}</th><th className="text-right">{LINEN_STATE_LABEL.IN_TRANSIT}</th><th className="text-right">{LINEN_STATE_LABEL.AT_LAUNDRY_PLANT}</th><th className="text-right">Dùng được</th><th className="text-right">Cần theo định mức</th><th className="pl-3">Tồn so với 1 lượt</th></tr>
            </thead>
            <tbody>
              {ov.items.map((x) => (
                <tr key={x.item.id} className="border-t border-border">
                  <td className="py-1.5">{x.item.name}<div className="text-xs text-muted-foreground">{x.item.perRoomQty ? `${x.item.perRoomQty} cái/phòng × ${x.chain.rooms} phòng, định mức ${parLabel(x.item.parPct)}` : 'Không theo dõi định mức'}</div></td>
                  <td className="text-right tabular-nums">{x.chain.ON_PROPERTY_CLEAN}</td>
                  <td className="text-right tabular-nums">{x.chain.IN_TRANSIT}</td>
                  <td className="text-right tabular-nums">{x.chain.AT_LAUNDRY_PLANT}</td>
                  <td className="text-right font-medium tabular-nums">{x.chain.usable}</td>
                  <td className="text-right tabular-nums">{x.chain.par.target || '—'}</td>
                  <td className="pl-3"><ParCell par={x.chain.par} alertPct={ov.alertPct} /></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>

      {mine.length > 1 && <PropertyChips items={mine} active={pid} href={(id) => `/hk/linen/par?property=${id}&from=${from}&to=${to}`} />}

      <section className="space-y-2">
        <h2 className="font-semibold">{pname}</h2>
        <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr><th className="min-w-32 py-1">Loại</th><th className="text-right">Tại cơ sở</th><th className="text-right">Đang chuyển</th><th className="text-right">Ở xưởng</th><th className="text-right">Phòng</th><th className="pl-3">So với 1 lượt</th></tr>
          </thead>
          <tbody>
            {ov.items.map((x) => {
              const b = x.byProperty.find((r) => r.propertyId === pid);
              if (!b) return null;
              return (
                <tr key={x.item.id} className="border-t border-border">
                  <td className="py-1.5">{x.item.name}</td>
                  <td className="text-right tabular-nums">{b.ON_PROPERTY_CLEAN}</td>
                  <td className="text-right tabular-nums">{b.IN_TRANSIT}</td>
                  <td className="text-right tabular-nums">{b.AT_LAUNDRY_PLANT}</td>
                  <td className="text-right tabular-nums">{b.rooms}</td>
                  <td className="pl-3"><ParCell par={b.par} alertPct={ov.alertPct} /></td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
        {canMove && <StockForm propertyId={pid} items={ov.items.map((x) => ({ id: x.item.id, name: x.item.name }))} canWriteOff={isMgr} />}
      </section>

      <section className="space-y-2">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <h2 className="font-semibold">Vòng đời đồ vải gửi giặt, {fmtDate(life.from)} – {fmtDate(life.to)}</h2>
          <FilterForm className="flex flex-wrap items-center gap-2 text-sm">
            <input type="hidden" name="property" value={pid} />
            <DateInput name="from" defaultValue={from} className={cn(ui.input, 'w-36')} aria-label="Từ ngày" />
            <DateInput name="to" defaultValue={to} className={cn(ui.input, 'w-36')} aria-label="Đến ngày" />
          </FilterForm>
        </div>
        <p className="text-sm text-muted-foreground">
          {life.occupiedRooms} đêm phòng có khách · hao hụt {vnd(life.totalWriteOff)} ₫{life.costPerOccupiedRoom !== null && <> · <b>{vnd(life.costPerOccupiedRoom)} ₫ mỗi phòng có khách</b></>}
        </p>
        <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr><th className="min-w-32 py-1">Loại</th><th className="text-right">Gửi</th><th className="text-right">Sạch về</th><th className="text-right">Giặt lại</th><th className="text-right">Hỏng</th><th className="text-right">Mất</th><th className="text-right">Hao hụt</th><th className="text-right">Lần giặt bình quân</th></tr>
          </thead>
          <tbody>
            {life.rows.map((r) => (
              <tr key={r.itemId} className="border-t border-border">
                <td className="py-1.5">{r.name}</td>
                <td className="text-right tabular-nums">{r.sent}</td>
                <td className="text-right tabular-nums">{r.cleanReturned}</td>
                <td className="text-right tabular-nums">{r.rewash} <span className="text-xs text-muted-foreground">({bp(r.rewashBp)})</span></td>
                <td className="text-right tabular-nums">{r.discarded}</td>
                <td className="text-right tabular-nums">{r.lost} <span className="text-xs text-muted-foreground">({bp(r.lossBp)})</span></td>
                <td className="text-right tabular-nums">{vnd(r.writeOffValue)} ₫</td>
                <td className={cn('text-right tabular-nums', r.nearEndOfLife && 'font-medium text-warning')}>
                  {r.avgCycles === null ? '—' : r.avgCycles.toLocaleString('vi-VN', { maximumFractionDigits: 1 })}{r.expectedLifeCycles ? ` / ${r.expectedLifeCycles}` : ''}
                  {r.nearEndOfLife && <div className="text-xs">Sắp hết tuổi thọ</div>}
                </td>
              </tr>
            ))}
          </tbody>
        </table></div>
      </section>

      {isMgr && (
        <section className="space-y-2">
          <h2 className="font-semibold">Định mức từng loại</h2>
          <p className="text-sm text-muted-foreground">Số cái mỗi phòng cho một lượt thay (0 là không theo dõi), định mức theo lượt (mặc định 3), đơn giá để tính hao hụt, số lần giặt dự kiến để báo sắp hết tuổi thọ.</p>
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="min-w-32 py-1">Loại</th><th>Cái/phòng</th><th>Lượt</th><th>Đơn giá</th><th>Lần giặt</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
            <tbody>{ov.items.map((x) => <ParItemRow key={x.item.id} item={x.item} />)}</tbody>
          </table></div>
        </section>
      )}

      <section className="space-y-2">
        <h2 className="font-semibold">Sổ luân chuyển gần đây</h2>
        {moves.length === 0 ? <p className={ui.empty}>Chưa có dòng luân chuyển nào.</p> : (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Lúc</th><th>Loại</th><th>Việc</th><th>Từ → đến</th><th className="text-right">Số</th><th className="pl-4">Ghi chú</th></tr></thead>
            <tbody>
              {moves.slice(0, 60).map((m) => (
                <tr key={m.id} className="border-t border-border align-top">
                  <td className="py-1 tabular-nums">{fmtDateTime(m.createdAt)}<div className="text-xs text-muted-foreground">{m.createdBy}</div></td>
                  <td>{m.item.name}</td>
                  <td>{LINEN_MOVE_LABEL[m.kind as keyof typeof LINEN_MOVE_LABEL] ?? m.kind}{m.manifest && <div className="text-xs text-muted-foreground">{m.manifest.manifestNo}</div>}</td>
                  <td className="text-xs">{m.fromState ? LINEN_STATE_LABEL[m.fromState as keyof typeof LINEN_STATE_LABEL] : 'Ngoài'} → {m.toState ? LINEN_STATE_LABEL[m.toState as keyof typeof LINEN_STATE_LABEL] : 'Loại khỏi sổ'}</td>
                  <td className="text-right tabular-nums">{m.qty}</td>
                  <td className="pl-4 text-xs">{m.reason}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>
    </div>
  );
}
