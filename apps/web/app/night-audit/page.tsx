import Link from 'next/link';
import { vnd, type AuditPreview, type NightAuditRow, type Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { cn } from '@/lib/utils';
import { RunAuditButton } from './run-button';

const USALI_VI: Record<string, string> = { ROOMS: 'Phòng', FB: 'Ẩm thực', SPA: 'Spa', MINIBAR: 'Minibar', OOD: 'Dịch vụ khác', MISC: 'Thu nhập khác' };
const vnDate = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

export default async function NightAuditPage({ searchParams }: { searchParams: { property?: string } }) {
  const properties = await api<Property[]>('/properties').catch(() => [] as Property[]);
  const pid = searchParams.property ?? properties[0]?.id ?? 'LE_BOUTIQUE';
  const [preview, audits] = await Promise.all([
    api<AuditPreview>(`/properties/${pid}/night-audit/preview`).catch(() => null),
    api<NightAuditRow[]>(`/properties/${pid}/night-audits`).catch(() => [] as NightAuditRow[]),
  ]);
  const last = audits.find((a) => a.summary);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-3">
        <h1 className="text-2xl font-semibold">Night Audit</h1>
        {properties.map((p) => (
          <Link key={p.id} href={`/night-audit?property=${p.id}`} className={cn('rounded-md border px-3 py-1 text-sm', p.id === pid ? 'border-brand bg-brand text-brand-fg' : 'border-border')}>
            {p.name}
          </Link>
        ))}
      </div>

      {!preview ? (
        <p className="text-red-700">Không tải được dữ liệu. Kiểm tra API đang chạy.</p>
      ) : (
        <section className="space-y-3 rounded-lg border border-border p-4">
          <h2 className="text-lg font-semibold">Ngày kinh doanh {vnDate(preview.businessDate)}</h2>
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            <li>
              Kiểm tra khách đến, khách đi:{' '}
              {preview.ready ? <span className="text-emerald-700">không còn tồn</span> : (
                <span className="text-amber-700">
                  {preview.pendingArrivals.length > 0 && `${preview.pendingArrivals.length} khách đến chưa nhận phòng (${preview.pendingArrivals.map((a) => a.code).join(', ')}). `}
                  {preview.pendingDepartures.length > 0 && `${preview.pendingDepartures.length} khách đến hạn chưa trả phòng (${preview.pendingDepartures.map((a) => a.code).join(', ')}).`}
                </span>
              )}
            </li>
            <li>Ghi tiền phòng đêm nay cho mọi phòng đang có khách</li>
            <li>Chốt sổ: mọi phát sinh và thanh toán trong ngày không sửa được nữa</li>
            <li>Lập báo cáo và bút toán tổng hợp (TT99 + USALI) cho MISA</li>
            <li>Chuyển sang ngày {vnDate(new Date(Date.parse(preview.businessDate + 'T00:00:00Z') + 864e5).toISOString().slice(0, 10))}</li>
          </ol>
          {preview.pendingDepartures.length > 0 && <p className="text-sm text-red-700">Cần làm thủ tục trả phòng hoặc gia hạn trước khi chốt ngày.</p>}
          <RunAuditButton propertyId={pid} ready={preview.ready} pendingArrivals={preview.pendingDepartures.length ? 0 : preview.pendingArrivals.length} />
        </section>
      )}

      {last?.summary && (
        <section className="space-y-3">
          <h2 className="text-lg font-semibold">Báo cáo ngày {vnDate(last.summary.businessDate)}</h2>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
            {[
              ['Công suất', `${last.summary.occupancyPct}%`, `${last.summary.roomsOccupied}/${last.summary.roomsAvailable} phòng`],
              ['ADR', vnd(last.summary.adr), 'giá phòng bình quân (net)'],
              ['RevPAR', vnd(last.summary.revpar), 'doanh thu / phòng sẵn có'],
              ['Tổng phát sinh', vnd(last.summary.totals.gross), 'gồm phí phục vụ và VAT'],
              ['Đã thu', vnd(last.summary.totals.paid), ''],
            ].map(([k, v, sub]) => (
              <div key={k} className="rounded-lg border border-border p-3">
                <div className="text-xs text-muted-foreground">{k}</div>
                <div className="text-xl font-semibold tabular-nums">{v}</div>
                <div className="text-xs text-muted-foreground">{sub}</div>
              </div>
            ))}
          </div>
          <table className="w-full max-w-3xl border-collapse text-sm">
            <thead>
              <tr className="bg-muted text-left">
                <th className="p-2">Bộ phận (USALI)</th><th className="p-2 text-right">Doanh thu net</th><th className="p-2 text-right">Phí phục vụ</th><th className="p-2 text-right">VAT</th><th className="p-2 text-right">Tổng</th>
              </tr>
            </thead>
            <tbody>
              {Object.entries(last.summary.revenueByUsali).map(([d, v]) => (
                <tr key={d} className="border-t border-border tabular-nums">
                  <td className="p-2">{USALI_VI[d] ?? d}</td><td className="p-2 text-right">{vnd(v.net)}</td><td className="p-2 text-right">{vnd(v.serviceCharge)}</td><td className="p-2 text-right">{vnd(v.vat)}</td><td className="p-2 text-right">{vnd(v.gross)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Lịch sử chốt ngày</h2>
        {audits.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có.</p> : (
          <table className="w-full max-w-3xl border-collapse text-sm">
            <thead><tr className="bg-muted text-left"><th className="p-2">Ngày</th><th className="p-2">Trạng thái</th><th className="p-2 text-right">Tổng phát sinh</th><th className="p-2">File MISA</th></tr></thead>
            <tbody>
              {audits.map((a) => (
                <tr key={a.id} className="border-t border-border">
                  <td className="p-2">{vnDate(a.businessDate.slice(0, 10))}</td>
                  <td className="p-2">{a.status === 'COMPLETED' ? 'Đã chốt' : a.status}</td>
                  <td className="p-2 text-right tabular-nums">{a.summary ? vnd(a.summary.totals.gross) : ''}</td>
                  <td className="p-2"><a className="text-brand underline" href={`/night-audit/${a.id}/misa.csv`}>Tải CSV</a></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
