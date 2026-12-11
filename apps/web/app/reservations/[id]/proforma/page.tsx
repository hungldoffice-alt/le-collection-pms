import type { Metadata } from 'next';
import type { FolioDetail, ReservationOverview } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { Alert } from '@/components/ui/alert';
import { dmy } from '@/lib/format';
import { PrintButton } from './print-button';

export const metadata: Metadata = { title: 'Pro-forma · Le Collection', robots: { index: false, follow: false } };

interface Proforma { businessDate: string; projected: { date: string; description: string; amount: string }[]; projectedTotal: string }
const n = (v: string | bigint) => Number(v).toLocaleString('vi-VN');

/** Folio tạm tính song ngữ để gửi khách / đối tác trước khi trả phòng. Không phải hoá đơn. */
export default async function ProformaPage({ params }: { params: { id: string } }) {
  let r: ReservationOverview;
  let p: Proforma;
  try {
    [r, p] = await Promise.all([api<ReservationOverview>(`/reservations/${params.id}/overview`), api<Proforma>(`/reservations/${params.id}/proforma`)]);
  } catch (e) {
    return <Alert variant="destructive">{e instanceof ApiError && e.status === 403 ? 'Bạn không có quyền xem đặt phòng này.' : 'Không tải được đặt phòng.'}</Alert>;
  }
  const folios = await Promise.all(r.folios.map((f) => api<FolioDetail>(`/folios/${f.id}`)));
  const lines = folios.flatMap((f) => f.lines.filter((l) => !l.cancelled).map((l) => ({ date: l.businessDate, description: l.description, amount: BigInt(l.gross) })));
  const pays = folios.flatMap((f) => f.payments.filter((x) => !x.cancelled).map((x) => ({ date: x.businessDate, method: x.method, fx: x.currency && x.currency !== 'VND' ? `${x.foreignAmount} ${x.currency}` : '', amount: BigInt(x.amount) })));
  const posted = lines.reduce((a, l) => a + l.amount, 0n);
  const paid = pays.reduce((a, x) => a + x.amount, 0n);
  const projected = BigInt(p.projectedTotal);
  const total = posted + projected;
  const cell = 'border-b border-border px-2 py-1.5';

  return (
    <article className="mx-auto max-w-3xl space-y-5 bg-card p-6 text-sm print:max-w-none print:p-0">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-2xl font-semibold">{r.property.name}</h1>
          <p className="text-muted-foreground">Folio tạm tính / Pro-forma folio</p>
        </div>
        <div className="print:hidden"><PrintButton /></div>
      </div>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-1">
        <div><dt className="text-xs text-muted-foreground">Khách / Guest</dt><dd className="font-medium">{r.guest.fullName}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Mã đặt phòng / Confirmation</dt><dd className="tabular-nums">{r.code}{r.agentRef && ` · ${r.agentRef}`}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Đến – Đi / Arrival – Departure</dt><dd className="tabular-nums">{dmy(r.checkIn)} – {dmy(r.checkOut)} ({r.nights} đêm / nights)</dd></div>
        <div><dt className="text-xs text-muted-foreground">Phòng / Room</dt><dd>{r.rooms.map((x) => `${x.number} ${x.type.name}`).join(', ')}</dd></div>
        {r.ratePlan && <div><dt className="text-xs text-muted-foreground">Mã giá / Rate plan</dt><dd>{r.ratePlan.code} · {r.ratePlan.name}</dd></div>}
        {r.agent && <div><dt className="text-xs text-muted-foreground">Đối tác / Company</dt><dd>{r.agent.name}</dd></div>}
      </dl>

      <table className="w-full">
        <thead className="text-left text-xs text-muted-foreground">
          <tr><th className={cell}>Ngày / Date</th><th className={cell}>Nội dung / Description</th><th className={`${cell} text-right`}>Số tiền / Amount (VND)</th></tr>
        </thead>
        <tbody>
          {lines.map((l, i) => <tr key={'l' + i}><td className={`${cell} tabular-nums`}>{dmy(l.date)}</td><td className={cell}>{l.description}</td><td className={`${cell} text-right tabular-nums`}>{n(l.amount)}</td></tr>)}
          {p.projected.map((l, i) => <tr key={'p' + i} className="text-muted-foreground"><td className={`${cell} tabular-nums`}>{dmy(l.date)}</td><td className={cell}>{l.description} <span className="text-2xs">(dự kiến / estimated)</span></td><td className={`${cell} text-right tabular-nums`}>{n(l.amount)}</td></tr>)}
          {lines.length + p.projected.length === 0 && <tr><td colSpan={3} className={cell}>Chưa có phát sinh / No charges yet</td></tr>}
        </tbody>
      </table>

      <dl className="ml-auto w-full max-w-sm space-y-1">
        <div className="flex justify-between"><dt>Đã phát sinh / Posted</dt><dd className="tabular-nums">{n(posted)}</dd></div>
        <div className="flex justify-between text-muted-foreground"><dt>Dự kiến đến ngày đi / Estimated to departure</dt><dd className="tabular-nums">{n(projected)}</dd></div>
        <div className="flex justify-between font-medium"><dt>Tổng cộng / Total</dt><dd className="tabular-nums">{n(total)}</dd></div>
        {pays.map((x, i) => <div key={i} className="flex justify-between text-muted-foreground"><dt>Đã thanh toán / Paid {dmy(x.date)}{x.fx && ` · ${x.fx}`}</dt><dd className="tabular-nums">−{n(x.amount)}</dd></div>)}
        <div className="flex justify-between border-t pt-1 text-base font-semibold"><dt>Còn phải trả / Balance due</dt><dd className="tabular-nums">{n(total - paid)}</dd></div>
      </dl>

      <p className="text-xs text-muted-foreground">
        Giá đã bao gồm phí phục vụ 5% và VAT. Đây là bảng tạm tính, không phải hoá đơn; số tiền cuối cùng theo folio khi trả phòng.
        <br />Prices include 5% service charge and VAT. This is a pro-forma statement, not a tax invoice; final amounts follow the folio at check-out.
      </p>
      <p className="text-2xs text-muted-foreground">In lúc / Printed {new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })} · ngày kinh doanh / business date {dmy(p.businessDate)}</p>
    </article>
  );
}
