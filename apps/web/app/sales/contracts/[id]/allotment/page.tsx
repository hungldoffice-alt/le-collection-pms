import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { addDays, fmtDate, fmtDateTime } from '@lc/shared';
import { Money, PageHeader, Stat } from '@/components/pms/layout';
import { Badge } from '@/components/ui/badge';
import type { Me } from '@/lib/api';
import { api, apiOr404 } from '@/lib/server-api';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { ALLOTMENT_KIND, kindTerms, periodText } from '../../../allotment-labels';
import { AllotmentForm } from '../../../sales-client';
import { BuyerInfo, PeriodAction } from './client';
import type { Cell, SettlementView } from './types';

const DAYS = 28;
const STATE = { SETTLED: ['success', 'Đã chốt'], DUE: ['destructive', 'Chờ chốt'], RUNNING: ['warning', 'Đang chạy'], FUTURE: ['outline', 'Chưa tới'] } as const;
const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

/** Quỹ phòng của một hợp đồng: lịch 28 đêm, các kỳ mua đứt / cam kết và biên bản chốt sang công nợ */
export default async function ContractAllotmentPage(props: { params: Promise<{ id: string }>; searchParams: Promise<{ from?: string }> }) {
  const { id } = await props.params;
  const sp = await props.searchParams;
  const [me, v] = await Promise.all([api<Me>('/auth/me'), apiOr404<SettlementView>(`/contracts/${id}/allotment-settlements`)]);
  const c = v.contract;
  const first = c.validFrom > v.businessDate ? c.validFrom : v.businessDate;
  const from = /^\d{4}-\d{2}-\d{2}$/.test(sp.from ?? '') ? sp.from! : first;
  const { cells } = await api<{ cells: Cell[] }>(`/contracts/${id}/allotments?from=${from}&to=${addDays(from, DAYS)}`);
  const nights = Array.from({ length: DAYS }, (_, i) => addDays(from, i));
  const isAdmin = me.roles.some((r) => r.role === 'ADMIN');
  const has = (roles: string[], perm: string) => isAdmin || (me.roles.some((r) => roles.includes(r.role) && (r.propertyId === null || r.propertyId === c.propertyId)) && !!me.perms?.some((x) => (x.propertyId === null || x.propertyId === c.propertyId) && x.codes.includes(perm)));
  const canEdit = c.isActive && has(['SALES', 'MANAGER'], 'SM.CONTRACT');
  const canAgent = has(['SALES', 'MANAGER'], 'SM.AGENT');
  const noBuyer = c.allotmentKind !== 'SOFT' && !c.agent.isForeign && (!c.agent.taxCode || !c.agent.address?.trim());
  const invoiceText = (p: SettlementView['periods'][number]) => (!p.settled?.folioId ? '' : p.einvoice ? (p.einvoice.status === 'ISSUED' ? `Hoá đơn ${p.einvoice.symbol} số ${p.einvoice.number}. ` : p.einvoice.status === 'FAILED' ? 'Hoá đơn gửi lỗi. ' : 'Hoá đơn đang chờ cấp mã. ') : c.agent.isForeign ? 'Kế toán lập hoá đơn riêng. ' : 'Chưa xuất hoá đơn. ');
  const canSettle = has(['ACCOUNTANT', 'MANAGER'], 'AR.ALLOTMENT');
  const link = (d: string) => `/sales/contracts/${id}/allotment?from=${d}`;
  const sum = (k: 'rooms' | 'picked' | 'outstanding') => cells.reduce((a, x) => a + x[k], 0);
  const settledTotal = v.periods.reduce((a, p) => a + (p.settled ? BigInt(p.settled.amount) : 0n), 0n);
  const due = v.periods.filter((p) => p.state === 'DUE');

  return (
    <div className="space-y-5">
      <Link href={`/sales?property=${c.propertyId}&tab=contracts`} className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground lg:min-h-0"><ChevronLeft className="size-4" />Đại lý, hợp đồng</Link>
      <PageHeader title={`${c.agent.name}: quỹ phòng`} description={`Hợp đồng ${c.code}, ${fmtDate(c.validFrom)} đến ${fmtDate(c.validTo)}. ${ALLOTMENT_KIND[c.allotmentKind]}: ${kindTerms(c)}.${c.endedOn ? ` Đã ngừng từ ${fmtDate(c.endedOn)}.` : ''}`} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label={`Quỹ ${DAYS} đêm đang xem`} value={sum('rooms')} sub="phòng-đêm" />
        <Stat label="Đã dùng" value={sum('picked')} sub={sum('rooms') ? `${Math.round((sum('picked') * 100) / sum('rooms'))}% quỹ` : undefined} />
        <Stat label="Còn giữ cho đối tác" value={sum('outstanding')} sub="phòng-đêm chưa bán, chưa nhả" />
        {c.allotmentKind === 'SOFT' ? <Stat label="Hạn nhả phòng" value={`${c.cutoffDays} ngày`} sub="trước đêm ở" /> : <Stat label="Đã chuyển công nợ" value={<Money value={settledTotal} />} sub={due.length ? `${due.length} kỳ chờ chốt` : 'không có kỳ chờ chốt'} />}
      </div>

      <section className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="font-medium">Lịch quỹ phòng</h2>
          <div className="flex gap-2">
            <Link className={ui.small} href={link(addDays(from, -DAYS))}>← {DAYS} đêm trước</Link>
            <Link className={ui.small} href={link(addDays(from, DAYS))}>{DAYS} đêm sau →</Link>
          </div>
        </div>
        <div className="overflow-x-auto rounded-lg border border-border" tabIndex={0} role="region" aria-label="Lịch quỹ phòng theo hạng và đêm">
          <table className="text-sm">
            <thead className="bg-muted text-xs text-muted-foreground">
              <tr><th className="sticky left-0 z-10 min-w-36 bg-muted px-3 py-2 text-left">Hạng phòng</th>{nights.map((n) => { const w = new Date(`${n}T00:00:00Z`).getUTCDay(); return <th key={n} className={cn('min-w-12 px-1 py-2 text-center font-normal', (w === 0 || w === 6) && 'text-foreground')}>{WD[w]}<br />{fmtDate(n).slice(0, 5)}</th>; })}</tr>
            </thead>
            <tbody>
              {c.rates.map((r) => (
                <tr key={r.roomTypeId} className="border-t border-border">
                  <th scope="row" className="sticky left-0 z-10 bg-card px-3 py-2 text-left font-medium">{r.roomType.name}</th>
                  {nights.map((n) => {
                    const x = cells.find((k) => k.roomTypeId === r.roomTypeId && k.night === n);
                    if (!x) return <td key={n} className="px-1 py-2 text-center text-muted-foreground">·</td>;
                    const idle = x.rooms > x.picked;
                    const what = !idle ? 'đã dùng hết' : x.past ? 'đêm đã qua, không dùng hết' : x.released ? 'phần còn lại đã nhả' : `còn giữ ${x.outstanding}`;
                    return <td key={n} title={`${fmtDate(n)}: dùng ${x.picked} trên ${x.rooms} phòng, ${what}`} className={cn('px-1 py-2 text-center tabular-nums', !idle ? 'bg-success/15 font-semibold' : x.outstanding > 0 ? 'bg-warning/15' : x.past && c.allotmentKind !== 'SOFT' ? 'bg-destructive/10' : 'text-muted-foreground')}>{x.picked}/{x.rooms}</td>;
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
          <span>Mỗi ô: đã dùng / quỹ</span>
          <span><i className="mr-1 inline-block size-3 rounded-sm bg-success/30 align-[-2px]" />Dùng hết</span>
          <span><i className="mr-1 inline-block size-3 rounded-sm bg-warning/30 align-[-2px]" />Còn giữ</span>
          {c.allotmentKind !== 'SOFT' && <span><i className="mr-1 inline-block size-3 rounded-sm bg-destructive/20 align-[-2px]" />Đã qua, không dùng hết</span>}
          {c.allotmentKind !== 'HARD' && <span>Chữ mờ: phần chưa bán đã nhả</span>}
        </div>
        {canEdit && <AllotmentForm contract={c} defaultFrom={first} />}
        {/* Hợp đồng đang tắt thì không có form đặt quỹ: nói rõ vì sao, không để trang trống phần nhập */}
        {!c.isActive && (
          <p className="rounded-md border border-border bg-muted/40 p-3 text-sm">
            {c.awaitingEcontract
              ? <>Hợp đồng chưa hiệu lực vì hợp đồng điện tử chưa ký đủ, nên chưa đặt được quỹ phòng. <Link href={`/sales/econtracts?property=${c.propertyId}`} className={ui.rowLink}>Xem hợp đồng điện tử</Link></>
              : c.endedOn ? `Hợp đồng đã ngừng từ ${fmtDate(c.endedOn)} nên không đặt thêm quỹ phòng.`
              : c.validTo < v.businessDate ? `Hợp đồng đã hết hạn ngày ${fmtDate(c.validTo)} nên không đặt thêm quỹ phòng.`
              : 'Hợp đồng đã ngừng nên không đặt thêm quỹ phòng.'}
          </p>
        )}
      </section>

      {c.allotmentKind !== 'SOFT' && (
        <section className="space-y-2">
          <h2 className="font-medium">{c.allotmentKind === 'HARD' ? 'Phòng mua đứt không dùng' : 'Cam kết sản lượng'} theo kỳ</h2>
          {noBuyer && <BuyerInfo agent={c.agent} canEdit={canAgent} />}
          {v.periods.length === 0 ? <p className={ui.empty}>Chưa đặt quỹ phòng cho hợp đồng này.</p> : (
            <div className="relative overflow-x-auto rounded-lg border border-border">
              <table className="w-full text-sm [&_td]:px-3 [&_td]:py-2 [&_th]:px-3 [&_th]:py-2">
                <thead className="bg-muted text-left text-xs text-muted-foreground"><tr><th>Kỳ</th><th className="text-right">Quỹ</th><th className="text-right">Đã dùng</th>{c.allotmentKind === 'COMMIT' && <th className="text-right">Bảo đảm</th>}<th className="text-right">Phải trả</th><th className="text-right">Số tiền</th><th>Trạng thái</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
                <tbody>
                  {v.periods.map((p) => {
                    const s = p.settled; // kỳ đã chốt hiện số lúc chốt, không hiện số tính lại
                    return (
                      <tr key={p.period} className="border-t border-border align-top">
                        <td className="whitespace-nowrap"><span className="inline-block font-medium first-letter:uppercase">{periodText(p.period)}</span><div className="text-xs text-muted-foreground">{fmtDate(p.from)} đến {fmtDate(p.to)}</div></td>
                        <td className="text-right tabular-nums">{s?.contractedNights ?? p.contracted}</td>
                        <td className="text-right tabular-nums">{s?.pickedNights ?? p.picked}</td>
                        {c.allotmentKind === 'COMMIT' && <td className="text-right tabular-nums">{s?.guaranteedNights ?? p.guaranteed}</td>}
                        <td className="text-right tabular-nums">{s?.shortfallNights ?? p.shortfall}</td>
                        <td className="whitespace-nowrap text-right font-medium"><Money value={s?.amount ?? p.amount} /> ₫{!s && p.state !== 'DUE' && <div className="text-xs font-normal text-muted-foreground">dự kiến</div>}</td>
                        <td><Badge variant={STATE[p.state][0]}>{STATE[p.state][1]}</Badge>{s && <div className="mt-1 text-xs text-muted-foreground">{s.arInvoiceNo ? `Công nợ ${s.arInvoiceNo}. ` : ''}{s.folioId && !c.agent.isForeign ? <Link href={`/invoices?property=${c.propertyId}`} className="text-primary underline underline-offset-4">{invoiceText(p)}</Link> : invoiceText(p)}{s.createdBy}, {fmtDateTime(s.createdAt)}</div>}</td>
                        <td className="text-right">{canSettle && (p.state === 'DUE' || s) && <PeriodAction id={id} subject={`${c.agent.name} · ${c.code}`} row={p} />}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {due.filter((p) => p.lines.length > 0).map((p) => (
            <details key={p.period} className="rounded-lg border border-border p-3 text-sm">
              <summary className="cursor-pointer font-medium">Bảng kê phòng không dùng {periodText(p.period)}</summary>
              <ul className="mt-2 space-y-1 text-xs">{p.lines.map((l) => <li key={l.night + l.roomType}>{fmtDate(l.night)}, {l.roomType}: quỹ {l.rooms}, dùng {l.picked}, không dùng {l.unused}, giá <Money value={l.rate} /> ₫</li>)}</ul>
            </details>
          ))}
          <p className="text-xs text-muted-foreground">Quyết toán cuối kỳ: chốt được sau kiểm toán đêm của đêm cuối. Số tiền theo giá hợp đồng, đã gồm VAT, chuyển sang công nợ đối tác. {c.agent.isForeign ? 'Đối tác nước ngoài không có mã số thuế Việt Nam nên kế toán lập hoá đơn riêng.' : 'Hoá đơn điện tử xuất cho đối tác: kế toán bấm xuất ở màn Hoá đơn điện tử, không bấm thì hệ thống tự xuất. Đã xuất hoá đơn thì muốn huỷ chốt phải lập hoá đơn điều chỉnh giảm trước.'} Khách đối tác huỷ hoặc không đến thì phòng tính là không dùng: kiểm tra để không thu trùng với phí không đến.</p>
          {v.voided.length > 0 && (
            <details className="text-sm"><summary className="cursor-pointer text-muted-foreground">Biên bản đã huỷ ({v.voided.length})</summary>
              <ul className="mt-2 space-y-1 text-xs">{v.voided.map((s) => <li key={s.id}>{periodText(s.period)}: <Money value={s.amount} /> ₫, {s.voidedBy} huỷ {s.voidedAt ? fmtDateTime(s.voidedAt) : ''}: {s.voidReason}</li>)}</ul>
            </details>
          )}
        </section>
      )}
    </div>
  );
}
