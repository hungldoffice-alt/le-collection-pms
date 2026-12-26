import { hasRooms } from '@lc/shared';
import Link from 'next/link';
import { ArrowRight, FileChartColumn } from 'lucide-react';
import type { BalancesSummary, Property } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { Alert } from '@/components/ui/alert';
import { buttonVariants } from '@/components/ui/button';
import { dmy } from '@/lib/format';
import { cn } from '@/lib/utils';

const vnd = (v: string | number) => Number(v).toLocaleString('vi-VN');

function Tile({ title, value, lines, href, link, tone }: { title: string; value: string; lines: React.ReactNode[]; href: string; link: string; tone?: 'warn' | 'bad' }) {
  return (
    <section className={cn('flex flex-col rounded-xl border bg-card p-4', tone === 'warn' && 'border-brand-gold/60', tone === 'bad' && 'border-destructive/50')}>
      <h2 className="text-sm text-muted-foreground">{title}</h2>
      <p className="mt-1 text-2xl font-semibold tabular-nums tracking-tight">{value}</p>
      <ul className="mt-2 flex-1 space-y-0.5 text-sm text-muted-foreground">
        {lines.filter(Boolean).map((l, i) => <li key={i}>{l}</li>)}
      </ul>
      <Link href={href} className="mt-3 inline-flex min-h-11 items-center gap-1 text-sm font-medium text-primary hover:underline">
        {link}
        <ArrowRight className="size-4" />
      </Link>
    </section>
  );
}

/**
 * Số dư gộp (học từ màn Balances của ASTA): trên một trang thấy tiền cọc đang giữ, khách đang ở,
 * khách đã đi còn số dư, công nợ đối tác và cân đối sổ khách hôm nay; mỗi ô mở báo cáo chi tiết để in, xuất Excel.
 */
export default async function BalancesPage(props: { searchParams: Promise<{ property?: string }> }) {
  const searchParams = await props.searchParams;
  const properties = (await api<Property[]>('/properties').catch(() => [] as Property[])).filter((p) => hasRooms(p.kind));
  const prop = properties.find((p) => p.id === searchParams.property) ?? properties[0];
  if (!prop) return <EmptyState title="Chưa có cơ sở nào bạn được giao" />;
  let d: BalancesSummary | null = null;
  let err = '';
  try {
    d = await api<BalancesSummary>(`/reports/balances/summary?propertyId=${prop.id}`);
  } catch (e) {
    err = e instanceof ApiError ? (Array.isArray(e.message) ? e.message.join(', ') : e.message) : 'Không tải được số dư';
  }
  const rep = (key: string, extra = '') => `/reports?key=${key}&propertyId=${prop.id}${extra}`;
  const l = d?.ledger;
  const balanced = l ? Number(l.opening) + Number(l.charges) - Number(l.payments) === Number(l.closing) : true;

  return (
    <div className="space-y-4">
      <PageHeader
        title="Số dư gộp"
        description={d ? `${d.name} · ngày kinh doanh ${dmy(d.businessDate)}` : 'Tiền cọc, khách đang ở, đã đi còn số dư, công nợ, cân đối sổ khách'}
        actions={<Link href={rep('guest-ledger')} className={buttonVariants({ variant: 'outline' })}><FileChartColumn className="size-4" />Cân đối theo ngày</Link>}
      />
      <PropertyChips items={properties} active={prop.id} href={(id) => `/balances?property=${id}`} />
      {err && <Alert variant="destructive" title="Không tải được số dư">{err}</Alert>}
      {d && l && (
        <>
          {!!d.paymentMismatches?.length && (
            <Alert variant="destructive" title={`${d.paymentMismatches.length} chuyển khoản VietQR lệch số tiền`}>
              <p>Khách chuyển thiếu thì folio chưa được coi là đã trả đủ; chuyển thừa thì phần dư nằm trên folio, cần hoàn hoặc trừ vào phát sinh.</p>
              <ul className="mt-2 space-y-1">
                {d.paymentMismatches.map((m) => (
                  <li key={m.paymentRef} className="tabular-nums">
                    {m.reservationCode ? <Link className="lc-row-link font-medium underline underline-offset-4" href={`/reservations?q=${m.reservationCode}`}>{m.reservationCode}</Link> : m.paymentRef}
                    {' · '}{m.kind === 'UNDERPAID' ? 'Thiếu' : 'Thừa'} {vnd(Math.abs(Number(m.difference)))} (yêu cầu {vnd(m.requested)}, đã nhận {vnd(m.received)})
                  </li>
                ))}
              </ul>
            </Alert>
          )}
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Tile
              title="Tiền cọc đang giữ"
              value={vnd(d.deposits.held)}
              lines={[`${d.deposits.count} đặt phòng chưa đến có tiền cọc`, d.deposits.forfeitable > 0 && <span className="text-foreground">{d.deposits.forfeitable} đặt phòng đã huỷ hoặc không đến còn giữ cọc: hoàn hoặc thu phí huỷ</span>]}
              href={rep('deposits')}
              link="Danh sách tiền cọc"
              tone={d.deposits.forfeitable > 0 ? 'warn' : undefined}
            />
            <Tile
              title="Khách đang ở"
              value={vnd(d.inHouse.balance)}
              lines={[`${d.inHouse.count} đặt phòng đang ở`, d.inHouse.owing > 0 && `${d.inHouse.owing} đặt phòng có số dư phải thu`]}
              href={rep('in-house')}
              link="Danh sách khách đang ở"
            />
            <Tile
              title="Đã đi còn số dư"
              value={vnd(d.departed.balance)}
              lines={[
                `${d.departed.count} đặt phòng đã trả phòng chưa về 0`,
                Number(d.departed.owing) > 0 && <span className="text-foreground">Khách còn nợ {vnd(d.departed.owing)}</span>,
                Number(d.departed.refund) > 0 && <span className="text-foreground">Thừa tiền phải hoàn {vnd(d.departed.refund)}</span>,
              ]}
              href={rep('departed-open')}
              link="Xử lý từng đặt phòng"
              tone={d.departed.count > 0 ? 'bad' : undefined}
            />
            {d.ar ? (
              <Tile
                title="Công nợ đối tác"
                value={vnd(d.ar.open)}
                lines={[`${d.ar.invoices} hoá đơn còn nợ của ${d.ar.agents} đối tác`, Number(d.ar.overdue) > 0 && <span className="text-destructive">Quá hạn {vnd(d.ar.overdue)}</span>]}
                href={rep('ar-aging')}
                link="Tuổi nợ theo đối tác"
                tone={Number(d.ar.overdue) > 0 ? 'bad' : undefined}
              />
            ) : (
              <section className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">Công nợ đối tác chỉ hiện cho kế toán và quản lý.</section>
            )}
          </div>

          <section className="rounded-xl border bg-card">
            <div className="flex flex-wrap items-baseline justify-between gap-2 p-4 pb-2">
              <h2 className="font-medium">Cân đối sổ khách hôm nay</h2>
              <span className={cn('text-sm', balanced ? 'text-success' : 'text-destructive')}>{balanced ? 'Khớp: đầu ngày + phát sinh − đã thu = cuối ngày' : 'Không khớp, báo kế toán kiểm tra'}</span>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted text-left text-xs text-muted-foreground">
                  <tr>
                    <th className="px-4 py-2 font-medium">Số dư đầu ngày</th>
                    <th className="px-4 py-2 text-right font-medium">+ Phát sinh</th>
                    <th className="px-4 py-2 text-right font-medium">− Đã thu (gồm chuyển công nợ)</th>
                    <th className="px-4 py-2 text-right font-medium">= Số dư cuối</th>
                  </tr>
                </thead>
                <tbody>
                  <tr className="tabular-nums">
                    <td className="px-4 py-3">{vnd(l.opening)}</td>
                    <td className="px-4 py-3 text-right">{vnd(l.charges)}</td>
                    <td className="px-4 py-3 text-right">{vnd(l.payments)}</td>
                    <td className="px-4 py-3 text-right font-semibold">{vnd(l.closing)}</td>
                  </tr>
                </tbody>
              </table>
            </div>
            <dl className="grid gap-x-6 gap-y-1 border-t p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
              <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Khách đang ở</dt><dd className="tabular-nums">{vnd(d.inHouse.balance)}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Đã đi còn số dư</dt><dd className="tabular-nums">{vnd(d.departed.balance)}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Trừ tiền cọc đang giữ</dt><dd className="tabular-nums">{BigInt(d.deposits.held) > 0n ? `−${vnd(d.deposits.held)}` : '0'}</dd></div>
              <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Folio lẻ (POS, sự kiện, vãng lai)</dt><dd className="tabular-nums">{vnd(l.other)}</dd></div>
            </dl>
            <p className="px-4 pb-4 text-xs text-muted-foreground">Số dư cuối âm nghĩa là tiền khách trả trước nhiều hơn phát sinh. Số liệu tính theo ngày kinh doanh, chốt lại sau Kiểm toán đêm. Tiền là giá gộp (đã gồm phí phục vụ 5% và VAT).</p>
          </section>
        </>
      )}
    </div>
  );
}
