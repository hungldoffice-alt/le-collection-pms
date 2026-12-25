import Link from 'next/link';
import { vnd, type AuditPreview, type NightAuditRow, type Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { PropertyChips } from '@/components/pms/property';
import { RunAuditButton } from './run-button';
import { ui } from '@/lib/ui';

const USALI_VI: Record<string, string> = { ROOMS: 'Phòng', FB: 'Ẩm thực', SPA: 'Spa', MINIBAR: 'Minibar', OOD: 'Dịch vụ khác', MISC: 'Thu nhập khác' };
const vnDate = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

export default async function NightAuditPage(props: { searchParams: Promise<{ property?: string }> }) {
  const searchParams = await props.searchParams;
  const properties = await api<Property[]>('/properties').catch(() => [] as Property[]);
  const pid = properties.find((p) => p.id === searchParams.property)?.id ?? properties[0]?.id ?? 'LE_BOUTIQUE';
  const [preview, audits] = await Promise.all([
    api<AuditPreview>(`/properties/${pid}/night-audit/preview`).catch(() => null),
    api<NightAuditRow[]>(`/properties/${pid}/night-audits`).catch(() => [] as NightAuditRow[]),
  ]);
  // Bản ghi mở sổ go-live (summary.kind = GO_LIVE_OPENING) không có số liệu ngày: bỏ qua, lấy kỳ chốt ngày thật gần nhất
  const last = audits.find((a) => a.summary?.businessDate && a.summary.totals);

  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <h1 className="font-display text-2xl font-semibold leading-tight sm:text-3xl">Kiểm toán đêm</h1>
        <PropertyChips items={properties} active={pid} href={(id) => `/night-audit?property=${id}`} />
      </div>

      {!preview ? (
        <p className="text-destructive">Không tải được dữ liệu. Kiểm tra API đang chạy.</p>
      ) : (
        <section className="space-y-3 rounded-lg border border-border p-4">
          <h2 className="text-lg font-semibold">Ngày kinh doanh {vnDate(preview.businessDate)}</h2>
          <ol className="list-decimal space-y-1 pl-5 text-sm">
            <li>
              Kiểm tra khách đến, khách đi:{' '}
              {preview.ready ? <span className="text-success">không còn tồn</span> : (
                <span className="text-warning">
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
          {preview.pendingDepartures.length > 0 && <p className="text-sm text-destructive">Cần làm thủ tục trả phòng hoặc gia hạn trước khi chốt ngày.</p>}
          <div className="space-y-2 border-t border-border pt-3">
            <h3 className="text-sm font-semibold">Kiểm tra trước khi chốt ngày</h3>
            {preview.warnings.length === 0 ? <p className="text-sm text-success">Không có cảnh báo.</p> : (
              <ul className="space-y-3">
                {preview.warnings.map((w) => (
                  <li key={w.kind} className="rounded-lg border border-warning/40 bg-warning/5 p-3">
                    <div className="text-sm font-medium">{w.title} <span className="tabular-nums text-muted-foreground">({w.items.length})</span></div>
                    <ul className="mt-1 space-y-0.5 text-sm">
                      {w.items.slice(0, 20).map((x) => (
                        <li key={x.id + x.ref} className="flex gap-2">
                          {x.href ? <Link href={x.href} className="inline-flex min-h-6 shrink-0 items-center font-medium text-brand underline-offset-2 hover:underline">{x.ref}</Link> : <span className="shrink-0 font-medium">{x.ref}</span>}
                          <span className="text-muted-foreground">{x.text}</span>
                        </li>
                      ))}
                      {w.items.length > 20 && <li className="text-muted-foreground">và {w.items.length - 20} mục khác</li>}
                    </ul>
                  </li>
                ))}
              </ul>
            )}
            {preview.warnings.length > 0 && <p className="text-xs text-muted-foreground">Cảnh báo không chặn chốt ngày. Danh sách cảnh báo lúc chốt được lưu vào nhật ký.</p>}
          </div>
          <RunAuditButton propertyId={pid} businessDate={preview.businessDate} ready={preview.ready} warningCount={preview.warningCount} pendingArrivals={preview.pendingDepartures.length ? 0 : preview.pendingArrivals.length} />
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
              ...(last.summary.totals.excise && last.summary.totals.excise !== '0' ? [['Thuế TTĐB', vnd(last.summary.totals.excise), 'mát-xa, karaoke… theo quy tắc thuế']] : []),
              ...(last.summary.totals.levy && last.summary.totals.levy !== '0' ? [['Phí thu hộ', vnd(last.summary.totals.levy), 'không lên hoá đơn GTGT']] : []),
              ['Đã thu', vnd(last.summary.totals.paid), ''],
            ].map(([k, v, sub]) => (
              <div key={k} className="rounded-lg border border-border p-3">
                <div className="text-xs text-muted-foreground">{k}</div>
                <div className="text-xl font-semibold tabular-nums">{v}</div>
                <div className="text-xs text-muted-foreground">{sub}</div>
              </div>
            ))}
          </div>
          <div className="overflow-x-auto"><table className="w-full max-w-3xl border-collapse text-sm">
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
          </table></div>
        </section>
      )}

      <section className="space-y-2">
        <h2 className="text-lg font-semibold">Lịch sử chốt ngày</h2>
        {audits.length === 0 ? <p className={ui.empty}>Chưa có.</p> : (
          <div className="overflow-x-auto"><table className="w-full max-w-3xl border-collapse text-sm">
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
          </table></div>
        )}
      </section>
    </div>
  );
}
