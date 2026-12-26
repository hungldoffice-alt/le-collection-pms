import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import { fmtDate, fmtDateTime, codeLabel } from '@lc/shared';
import { vnd, type Me, type Property } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { hasPermAt } from '@/lib/perm';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { AckAlert, RunButton } from './client';

type Row = { channel: string; group: string; groupLabel: string; revenue: string; roomNights: number; bp: number };
type Window = {
  window: 'TRAILING_30' | 'FORWARD_60'; label: string; from: string; to: string; total: string; roomNights: number; rows: Row[]; directBp: number; topOta: { channel: string; bp: number } | null;
  breaches: { kind: string; label: string; channel: string | null; bp: number; thresholdBp: number }[]; evaluated: boolean;
};
type AlertRow = { id: string; key: string; window: string; windowLabel: string; kind: string; kindLabel: string; channel: string | null; firstBp: number; lastBp: number; thresholdBp: number; status: 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED'; openedAt: string; lastSeenOn: string; ackBy: string | null; ackAt: string | null; ackNote: string | null; resolvedAt: string | null };
type Board = { propertyId: string; businessDate: string; thresholds: { otaMaxBp: number; directMinBp: number; minRoomNights: number }; windows: Window[]; alerts: AlertRow[]; history: { snapshotDate: string; window: string; total: string; roomNights: number; directBp: number; topOta: string | null; topOtaBp: number | null; evaluated: boolean }[] };

const pct = (bp: number) => `${(bp / 100).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`;
const STATUS = { OPEN: ['Đang mở', 'destructive'], ACKNOWLEDGED: ['Đã có kế hoạch', 'warning'], RESOLVED: ['Đã hết vượt', 'success'] } as const;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

/**
 * Phase 140: tỉ trọng doanh thu phòng theo kênh trong 30 ngày đã qua và 60 ngày tới (đã đặt). Một kênh OTA vượt ngưỡng hoặc trực tiếp
 * + doanh nghiệp dưới ngưỡng thì mở cảnh báo cho quản lý doanh thu; hết vượt tự đóng. Số liệu lấy từ đặt phòng trong PMS.
 */
export default async function ChannelMixPage(props0: { searchParams: Promise<{ property?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => hasPermAt(me, 'RM.CHANNEL', p.id) && p.kind !== 'SPA' && p.kind !== 'RESTAURANT');
  if (!mine.length) return <EmptyState title="Chỉ quản lý, kinh doanh có quyền kênh (RM.CHANNEL) xem tỉ trọng kênh" />;
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0].id;
  let b: Board;
  try {
    b = await api<Board>(`/properties/${pid}/channel-mix`);
  } catch (e) {
    return <Alert variant="destructive">{e instanceof ApiError ? e.message : 'Không tải được tỉ trọng kênh.'}</Alert>;
  }
  const t = b.thresholds;
  const open = b.alerts.filter((a) => a.status !== 'RESOLVED');
  const closed = b.alerts.filter((a) => a.status === 'RESOLVED');

  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader
        title="Doanh thu theo kênh"
        description={`Doanh thu phòng (giá đêm đã gồm phí, thuế; không tính phòng nội bộ, đặt huỷ) chia theo kênh. Cảnh báo khi một kênh OTA chiếm quá ${pct(t.otaMaxBp)} hoặc trực tiếp cộng doanh nghiệp dưới ${pct(t.directMinBp)}. Cửa sổ dưới ${t.minRoomNights} đêm phòng thì chưa xét vì số liệu quá mỏng.`}
      />
      <FilterForm className="flex flex-wrap items-center gap-2 text-sm">
        {mine.length > 1 && <PropertyGate name="property"><select name="property" defaultValue={pid} aria-label="Cơ sở" className={cn(ui.input, 'w-56')}>{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></PropertyGate>}
        <RunButton pid={pid} />
        <span className="text-xs text-muted-foreground">Ngày kinh doanh {fmtDate(b.businessDate)}</span>
      </FilterForm>

      {open.length > 0 && (
        <section className="space-y-2 rounded-xl border border-destructive/40 p-4">
          <h2 className="font-semibold">Cảnh báo đang mở ({open.length})</h2>
          <ul className="space-y-2 text-sm">
            {open.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 border-t border-border pt-2">
                <span>
                  <Badge variant={STATUS[a.status][1]}>{STATUS[a.status][0]}</Badge>{' '}
                  {a.kind === 'OTA_CONCENTRATION' ? `${a.channel} chiếm ${pct(a.lastBp)}` : `Trực tiếp + doanh nghiệp chỉ ${pct(a.lastBp)}`} ({a.windowLabel}, ngưỡng {pct(a.thresholdBp)})
                  <span className="block text-xs text-muted-foreground">Mở {fmtDateTime(a.openedAt)}, lần đầu {pct(a.firstBp)}, thấy gần nhất {fmtDate(a.lastSeenOn)}{a.ackNote ? `. Kế hoạch (${a.ackBy}): ${a.ackNote}` : ''}</span>
                </span>
                {a.status === 'OPEN' && <AckAlert id={a.id} subject={a.kind === 'OTA_CONCENTRATION' ? `${a.channel} ${pct(a.lastBp)} (${a.windowLabel})` : `Trực tiếp + doanh nghiệp ${pct(a.lastBp)} (${a.windowLabel})`} />}
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        {b.windows.map((w) => (
          <section key={w.window} className="space-y-3 rounded-xl border bg-card p-4">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-semibold">{w.label}</h2>
              <span className="text-xs text-muted-foreground tabular-nums">{fmtDate(w.from)} – {fmtDate(addDays(w.to, -1))}</span>
            </div>
            <div className="grid grid-cols-3 gap-2 text-sm">
              <div className="rounded-lg bg-muted p-2"><div className="text-xs text-muted-foreground">Doanh thu phòng</div><div className="font-semibold tabular-nums">{vnd(w.total)} ₫</div><div className="text-xs text-muted-foreground">{w.roomNights} đêm phòng</div></div>
              <div className="rounded-lg bg-muted p-2"><div className="text-xs text-muted-foreground">Trực tiếp + doanh nghiệp</div><div className={cn('font-semibold tabular-nums', w.evaluated && w.directBp < t.directMinBp && 'text-destructive')}>{pct(w.directBp)}</div><div className="text-xs text-muted-foreground">tối thiểu {pct(t.directMinBp)}</div></div>
              <div className="rounded-lg bg-muted p-2"><div className="text-xs text-muted-foreground">OTA lớn nhất</div><div className={cn('font-semibold tabular-nums', w.evaluated && (w.topOta?.bp ?? 0) > t.otaMaxBp && 'text-destructive')}>{w.topOta ? pct(w.topOta.bp) : 'không có'}</div><div className="text-xs text-muted-foreground">{w.topOta?.channel ?? ''}{w.topOta ? `, tối đa ${pct(t.otaMaxBp)}` : ''}</div></div>
            </div>
            {!w.evaluated && <p className="text-xs text-muted-foreground">Dưới {t.minRoomNights} đêm phòng: chưa xét cảnh báo cho cửa sổ này.</p>}
            {w.rows.length === 0 ? <p className={ui.empty}>Chưa có đêm phòng nào.</p> : (
              <div className="overflow-x-auto"><table className="w-full text-sm">
                <thead className="text-left text-xs text-muted-foreground"><tr><th className="max-lg:min-w-[11rem] py-1">Kênh</th><th className="max-lg:min-w-[7rem]">Nhóm</th><th className="text-right">Đêm</th><th className="text-right">Doanh thu</th><th className="w-36 pl-3">Tỉ trọng</th></tr></thead>
                <tbody>
                  {w.rows.map((r) => {
                    const over = r.group === 'OTA' && r.bp > t.otaMaxBp;
                    return (
                      <tr key={`${r.group}-${r.channel}`} className="border-t border-border">
                        <td className="py-1.5">{codeLabel(r.channel)}</td>
                        <td className="text-xs text-muted-foreground">{r.groupLabel}</td>
                        <td className="text-right tabular-nums">{r.roomNights}</td>
                        <td className="text-right tabular-nums">{vnd(r.revenue)}</td>
                        <td className="pl-3">
                          <div className="flex items-center gap-2">
                            <div className="relative h-2 flex-1 rounded-full bg-muted" aria-hidden>
                              <div className={cn('h-2 rounded-full', over ? 'bg-destructive' : 'bg-primary/70')} style={{ width: `${Math.min(100, r.bp / 100)}%` }} />
                              {r.group === 'OTA' && <div className="absolute -top-0.5 h-3 w-0.5 bg-foreground/60" style={{ left: `${t.otaMaxBp / 100}%` }} title={`Ngưỡng ${pct(t.otaMaxBp)}`} />}
                            </div>
                            <span className="w-12 text-right text-xs tabular-nums">{pct(r.bp)}</span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table></div>
            )}
          </section>
        ))}
      </div>

      <section className="space-y-2">
        <h2 className="font-semibold">Ảnh chụp mỗi ngày</h2>
        {b.history.length === 0 ? <p className={ui.empty}>Chưa có ảnh chụp nào. Hệ thống tự tính mỗi 6 giờ, hoặc bấm Tính lại ngay.</p> : (
          <div className="overflow-x-auto max-w-3xl"><table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Ngày</th><th>Cửa sổ</th><th className="text-right">Đêm phòng</th><th className="text-right">Trực tiếp + DN</th><th className="pl-4">OTA lớn nhất</th></tr></thead>
            <tbody>
              {b.history.map((h) => (
                <tr key={`${h.snapshotDate}-${h.window}`} className="border-t border-border">
                  <td className="py-1 tabular-nums">{fmtDate(h.snapshotDate)}</td>
                  <td className="text-xs">{h.window === 'TRAILING_30' ? '30 ngày đã qua' : '60 ngày tới'}</td>
                  <td className="text-right tabular-nums">{h.roomNights}</td>
                  <td className="text-right tabular-nums">{pct(h.directBp)}</td>
                  <td className="pl-4">{h.topOta ? `${h.topOta} ${pct(h.topOtaBp ?? 0)}` : ''}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>

      {closed.length > 0 && (
        <section className="space-y-1 text-sm">
          <h2 className="font-semibold">Cảnh báo đã tự đóng 30 ngày qua</h2>
          <ul className="text-muted-foreground">
            {closed.map((a) => <li key={a.id}>{a.kindLabel}{a.channel ? ` (${a.channel})` : ''}, {a.windowLabel}: mở {fmtDateTime(a.openedAt)}, hết vượt {a.resolvedAt ? fmtDateTime(a.resolvedAt) : ''}{a.ackNote ? `. Kế hoạch: ${a.ackNote}` : ''}</li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
