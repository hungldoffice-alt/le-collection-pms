import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import { fmtDate, fmtDateTime } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { hasPermAt } from '@/lib/perm';
import { money } from '@/lib/format';
import { cn } from '@/lib/utils';
import { AckAlert, OtaRateEntry, ScanButton } from './parity-client';
import { ui } from '@/lib/ui';

type Cell = { night: string; direct: string; ota: { channel: string; rate: string; capturedAt: string; stale: boolean }[]; lowest: { channel: string; rate: string } | null; diffBp: number | null; status: 'OK' | 'BREACH' | 'NO_DATA'; alerts: { id: string; channel: string; status: string }[] };
type Grid = { from: string; to: string; toleranceBp: number; maxAgeHours: number; channels: { code: string; label: string }[]; rows: { roomTypeId: string; code: string; name: string; nights: Cell[] }[]; breaches: number; noData: number };
type Alert = { id: string; roomType: string; stayDate: string; channel: string; directRate: string; otaRate: string; diffBp: number; status: 'OPEN' | 'ACKED'; detectedAt: string; ackBy: string | null; ackNote: string | null };

/** Phase 110: giá đặt trực tiếp trên web so với giá OTA rẻ nhất cùng đêm (giá OTA nhập tay hoặc dán CSV) */
export default async function ParityPage(props0: { searchParams: Promise<{ property?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => hasPermAt(me, 'RM.PARITY', p.id));
  if (!mine.length) return <EmptyState title="Chỉ quản lý, kinh doanh xem so giá OTA" />;
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0].id;
  const [grid, alerts] = await Promise.all([api<Grid>(`/properties/${pid}/parity`), api<Alert[]>(`/properties/${pid}/parity/alerts`)]);
  const label = (c: string) => grid.channels.find((x) => x.code === c)?.label ?? c;
  const dates = grid.rows[0]?.nights.slice(0, 14).map((n) => n.night) ?? [];
  const initial: Record<string, string> = {};
  for (const r of grid.rows) for (const n of r.nights) for (const o of n.ota) if (!o.stale) initial[`${r.roomTypeId}|${n.night}|${o.channel}`] = o.rate;
  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader
        title="So giá web với OTA"
        description={`Giá web là giá khách thấy trên trang đặt phòng trực tiếp. Đêm nào giá web đắt hơn giá OTA rẻ nhất${grid.toleranceBp ? ` quá ${grid.toleranceBp / 100}%` : ''} thì báo đỏ và mở cảnh báo. Giá OTA nhập tay hoặc dán từ bảng tính; giá cũ hơn ${grid.maxAgeHours} giờ không tính. Hệ thống không tự lấy giá trên OTA và không đẩy giá lên kênh.`}
      />
      <FilterForm className="flex flex-wrap items-center gap-2 text-sm">
        <PropertyGate name="property"><select name="property" defaultValue={pid} aria-label="Cơ sở" className="rounded-md border border-border bg-background px-2 py-1">{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></PropertyGate>
        <ScanButton pid={pid} />
      </FilterForm>

      <section className="space-y-2">
        <h2 className="font-medium">30 đêm tới: {grid.breaches} ô web đắt hơn OTA, {grid.noData} ô chưa có giá OTA</h2>
        <div tabIndex={0} role="region" aria-label="Bảng chênh lệch giá" className="overflow-x-auto rounded-lg border border-border">
          <table className="text-xs">
            <thead className="bg-muted/50 text-muted-foreground"><tr><th className="px-2 py-1.5 text-left">Hạng</th>{grid.rows[0]?.nights.map((n) => <th key={n.night} className="px-1 py-1.5">{fmtDate(n.night).slice(0, 5)}</th>)}</tr></thead>
            <tbody>
              {grid.rows.map((r) => (
                <tr key={r.roomTypeId} className="border-t border-border">
                  <td className="whitespace-nowrap px-2 py-1"><div className="font-medium">{r.code}</div><div className="text-muted-foreground">web {money(r.nights[0]?.direct ?? '0')}</div></td>
                  {r.nights.map((n) => (
                    <td key={n.night} title={n.ota.map((o) => `${label(o.channel)}: ${money(o.rate)}${o.stale ? ' (cũ)' : ''}`).join('\n')} className={cn('px-1 py-1 text-right tabular-nums', n.status === 'BREACH' && 'bg-destructive/10 text-destructive', n.status === 'NO_DATA' && 'text-muted-foreground')}>
                      {n.lowest ? <><div>{money(n.lowest.rate)}</div><div className="text-xs">{label(n.lowest.channel)}{n.diffBp !== null && n.status === 'BREACH' ? ` · web +${n.diffBp / 100}%` : ''}</div></> : '—'}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">Cảnh báo đang mở</h2>
        {alerts.length === 0 ? <p className={ui.empty}>Không có đêm nào web đắt hơn OTA.</p> : (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Đêm</th><th>Hạng</th><th>Kênh</th><th className="text-right">Giá web</th><th className="text-right">Giá OTA</th><th className="text-right">Web đắt hơn</th><th>Xử lý</th></tr></thead>
            <tbody>
              {alerts.map((a) => (
                <tr key={a.id} className="border-t border-border align-top">
                  <td className="py-1">{fmtDate(a.stayDate)}</td>
                  <td>{a.roomType}</td>
                  <td>{label(a.channel)}</td>
                  <td className="text-right tabular-nums">{money(a.directRate)}</td>
                  <td className="text-right tabular-nums">{money(a.otaRate)}</td>
                  <td className="text-right tabular-nums text-destructive">{a.diffBp / 100}%</td>
                  <td>{a.status === 'ACKED' ? <span className="text-xs text-muted-foreground">{a.ackNote} · {a.ackBy}</span> : <><span className="mr-2 text-xs text-muted-foreground">từ {fmtDateTime(a.detectedAt)}</span><AckAlert pid={pid} id={a.id} /></>}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="font-medium">Nhập giá OTA 14 đêm tới (đồng, gồm thuế phí, giá công khai cho khách lẻ)</h2>
        <OtaRateEntry pid={pid} channels={grid.channels} types={grid.rows.map((r) => ({ roomTypeId: r.roomTypeId, code: r.code, name: r.name }))} dates={dates} initial={initial} />
      </section>
    </div>
  );
}
