import { FilterForm } from '@/components/pms/filter-form';
import { fmtDate } from '@lc/shared';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { DateInput } from '@/components/pms/date-input';
import { PrintButton } from '@/components/pms/print-button';
import { loadPrintHeader, PrintLetterhead } from '@/components/pms/print-document';
import { money } from '@/lib/format';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';

type Otb = {
  days: number; from: string; to: string; roomNights: number; available: number; occupancy: number; revenue: string; adr: string;
  lastYear: { roomNights: number; occupancy: number; revenue: string }; paceRoomNights: number; paceRevenuePct: number | null;
  byProperty: { propertyId: string; roomNights: number; occupancy: number; revenue: string; lastYearRoomNights: number }[];
};
type Tre = { available: number; total: string; trevpar: string; revpar: string; byStream: { stream: string; amount: string }[] };
type Cash = { total: string; byMethod: { method: string; label: string; amount: string; count: number }[] };
type Bi = {
  asOf: string; note: string; properties: { id: string; name: string; shortName: string | null; rooms: number }[];
  otb: Otb[]; trevpar: (Tre & { from: string; to: string; byProperty: (Tre & { propertyId: string })[] }) | null; cash: (Cash & { date: string; byProperty: (Cash & { propertyId: string })[] }) | null;
};

const sign = (n: number) => (n > 0 ? `+${n}` : String(n));

/** Phase 48: bảng điều hành toàn chuỗi cho ban giám đốc */
export default async function ExecutivePage(props: { searchParams: Promise<{ asOf?: string }> }) {
  const searchParams = await props.searchParams;
  const asOf = /^\d{4}-\d{2}-\d{2}$/.test(searchParams.asOf ?? '') ? searchParams.asOf : undefined;
  const [bi, head] = await Promise.all([api<Bi>(`/bi/executive${asOf ? `?asOf=${asOf}` : ''}`).catch(() => null), loadPrintHeader(null)]);
  if (!bi || !bi.properties.length) return <EmptyState title="Chỉ quản lý, kế toán xem được bảng điều hành" />;
  const pname = new Map(bi.properties.map((p) => [p.id, p.shortName || p.name]));
  return (
    <div className="max-w-6xl space-y-8">
      {/* Bản in (lưu PDF): tiêu đề chuẩn có logo Le Collection vì bảng gồm mọi cơ sở */}
      <div className="hidden print:block"><PrintLetterhead data={head} /></div>
      <PageHeader title="Bảng điều hành chuỗi" description={`Số liệu ${bi.properties.length} cơ sở, tính đến ${fmtDate(bi.asOf)}. Sổ đặt phòng các ngày tới, doanh thu trên mỗi phòng 30 ngày qua, tiền thu trong ngày.`} />
      <FilterForm className="flex flex-wrap items-end gap-2 print:hidden">
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">Tính đến ngày<DateInput name="asOf" defaultValue={bi.asOf} className={cn(ui.input, 'w-40')} /></label>
        <PrintButton />
      </FilterForm>

      <section className="space-y-3">
        <h2 className="text-lg font-semibold">Sổ đặt phòng các ngày tới</h2>
        <div className="grid gap-3 sm:grid-cols-3">
          {bi.otb.map((o) => (
            <div key={o.days} className="rounded-lg border border-border p-3">
              <div className="text-sm text-muted-foreground">{o.days} ngày tới ({fmtDate(o.from)} – {fmtDate(o.to)})</div>
              <div className="mt-1 text-3xl font-semibold tabular-nums">{o.occupancy}%</div>
              <div className="text-sm">{o.roomNights.toLocaleString('vi-VN')} đêm phòng / {o.available.toLocaleString('vi-VN')} sẵn bán</div>
              <div className="text-sm">Doanh thu trên sổ <b className="tabular-nums">{money(o.revenue)} ₫</b>, ADR {money(o.adr)} ₫</div>
              <div className={cn('mt-1 text-sm', o.paceRoomNights >= 0 ? 'text-success' : 'text-destructive')}>
                So cùng kỳ: {sign(o.paceRoomNights)} đêm phòng{o.paceRevenuePct !== null ? `, doanh thu ${sign(o.paceRevenuePct)}%` : ', năm trước chưa có số'}
              </div>
              <div className="text-xs text-muted-foreground">Năm trước: {o.lastYear.occupancy}%, {o.lastYear.roomNights.toLocaleString('vi-VN')} đêm</div>
            </div>
          ))}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="py-1">Cơ sở</th>{bi.otb.map((o) => <th key={o.days} className="text-right">{o.days} ngày: công suất / đêm (năm trước)</th>)}</tr></thead>
            <tbody>
              {bi.properties.filter((p) => p.rooms > 0).map((p) => (
                <tr key={p.id} className="border-t border-border">
                  <td className="py-1">{pname.get(p.id)}</td>
                  {bi.otb.map((o) => { const x = o.byProperty.find((b) => b.propertyId === p.id)!; return <td key={o.days} className="text-right tabular-nums">{x.occupancy}% · {x.roomNights} ({x.lastYearRoomNights})</td>; })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {bi.trevpar && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Doanh thu trên mỗi phòng sẵn bán, {fmtDate(bi.trevpar.from)} – {fmtDate(bi.trevpar.to)}</h2>
          <div className="flex flex-wrap gap-6">
            <div><div className="text-sm text-muted-foreground">TRevPAR (mọi dịch vụ)</div><div className="text-3xl font-semibold tabular-nums">{money(bi.trevpar.trevpar)} ₫</div></div>
            <div><div className="text-sm text-muted-foreground">RevPAR (tiền phòng)</div><div className="text-3xl font-semibold tabular-nums">{money(bi.trevpar.revpar)} ₫</div></div>
            <div><div className="text-sm text-muted-foreground">Tổng doanh thu thuần</div><div className="text-3xl font-semibold tabular-nums">{money(bi.trevpar.total)} ₫</div></div>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground"><tr><th className="py-1">Cơ sở</th>{bi.trevpar.byStream.map((s) => <th key={s.stream} className="text-right">{s.stream}</th>)}<th className="text-right">Tổng</th><th className="text-right">TRevPAR</th></tr></thead>
              <tbody>
                {bi.trevpar.byProperty.map((p) => (
                  <tr key={p.propertyId} className="border-t border-border">
                    <td className="py-1">{pname.get(p.propertyId)}</td>
                    {p.byStream.map((s) => <td key={s.stream} className="text-right tabular-nums">{money(s.amount)}</td>)}
                    <td className="text-right tabular-nums">{money(p.total)}</td>
                    <td className="text-right tabular-nums">{p.available > 0 ? money(p.trevpar) : 'không có phòng'}</td>
                  </tr>
                ))}
                <tr className="border-t-2 border-border font-semibold">
                  <td className="py-1">Toàn chuỗi</td>
                  {bi.trevpar.byStream.map((s) => <td key={s.stream} className="text-right tabular-nums">{money(s.amount)}</td>)}
                  <td className="text-right tabular-nums">{money(bi.trevpar.total)}</td>
                  <td className="text-right tabular-nums">{money(bi.trevpar.trevpar)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      )}

      {bi.cash && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Tiền thu ngày {fmtDate(bi.cash.date)}: {money(bi.cash.total)} ₫</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground"><tr><th className="py-1">Cơ sở</th>{bi.cash.byMethod.map((m) => <th key={m.method} className="text-right">{m.label}</th>)}<th className="text-right">Tổng</th></tr></thead>
              <tbody>
                {bi.cash.byProperty.map((p) => (
                  <tr key={p.propertyId} className="border-t border-border">
                    <td className="py-1">{pname.get(p.propertyId)}</td>
                    {p.byMethod.map((m) => <td key={m.method} className="text-right tabular-nums">{Number(m.amount) ? money(m.amount) : ''}</td>)}
                    <td className="text-right tabular-nums">{money(p.total)}</td>
                  </tr>
                ))}
                <tr className="border-t-2 border-border font-semibold">
                  <td className="py-1">Toàn chuỗi</td>
                  {bi.cash.byMethod.map((m) => <td key={m.method} className="text-right tabular-nums">{money(m.amount)}</td>)}
                  <td className="text-right tabular-nums">{money(bi.cash.total)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>
      )}
      <p className="text-xs text-muted-foreground">{bi.note}</p>
    </div>
  );
}
