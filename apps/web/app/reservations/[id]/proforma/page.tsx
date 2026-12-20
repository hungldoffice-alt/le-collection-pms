import type { Metadata } from 'next';
import { parsePrintLang, printLabel as L, type PrintLang, type PrintLangMode } from '@lc/shared';
import type { FolioDetail, ReservationOverview } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { Alert } from '@/components/ui/alert';
import { dmy } from '@/lib/format';
import { PrintDocument } from '@/components/pms/print-document';
import { defaultPrintLang, PrintLangSwitch } from '@/components/pms/print-lang';
import { printableRows } from '@/lib/folio-print';

export const metadata: Metadata = { title: `${L('vi', 'proformaTitle')} / ${L('en', 'proformaTitle')} · Le Collection`, robots: { index: false, follow: false } };

interface Proforma { businessDate: string; projected: { date: string; description: string; amount: string }[]; projectedTotal: string }
const n = (v: string | bigint) => Number(v).toLocaleString('vi-VN');
const ERR_403 = 'Bạn không có quyền xem đặt phòng này.'; // i18n-ok: thông báo cho nhân viên
const ERR_LOAD = 'Không tải được đặt phòng.'; // i18n-ok

/** Folio tạm tính để gửi khách / đối tác trước khi trả phòng (vi / en / song ngữ, nhãn từ từ điển in). Không phải hoá đơn. */
export default async function ProformaPage(
  props: { params: Promise<{ id: string }>; searchParams: Promise<{ lang?: string }> }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  let r: ReservationOverview;
  let p: Proforma;
  try {
    [r, p] = await Promise.all([api<ReservationOverview>(`/reservations/${params.id}/overview`), api<Proforma>(`/reservations/${params.id}/proforma`)]);
  } catch (e) {
    return <Alert variant="destructive">{e instanceof ApiError && e.status === 403 ? ERR_403 : ERR_LOAD}</Alert>;
  }
  const lang: PrintLangMode = parsePrintLang(searchParams.lang, defaultPrintLang(r.guest.nationality));
  const t = (k: Parameters<typeof L>[1]) => L(lang, k);
  const folios = await Promise.all(r.folios.map((f) => api<FolioDetail>(`/folios/${f.id}`)));
  // dòng đã huỷ / chuyển hết: bỏ cả dòng gốc lẫn dòng âm trỏ về nó (trước đây dòng âm vẫn in, tổng bị lệch)
  const lines = folios.flatMap((f) => printableRows(f.lines).map((l) => ({ date: l.businessDate, description: l.description, amount: BigInt(l.gross) })));
  const pays = folios.flatMap((f) => printableRows(f.payments).map((x) => ({ date: x.businessDate, method: x.method, fx: x.currency && x.currency !== 'VND' ? `${x.foreignAmount} ${x.currency}` : '', amount: BigInt(x.amount) })));
  const posted = lines.reduce((a, l) => a + l.amount, 0n);
  const paid = pays.reduce((a, x) => a + x.amount, 0n);
  const projected = BigInt(p.projectedTotal);
  const total = posted + projected;
  const cell = 'border-b border-border px-2 py-1.5 print:py-[3px]';
  // Tiêu đề bản in luôn song ngữ Việt / Anh (rà UX 21/12), phần thân theo ngôn ngữ đã chọn
  const title = { title: L('vi', 'proformaTitle'), titleEn: L('en', 'proformaTitle') };

  return (
    <PrintDocument
      lang={lang}
      propertyId={r.property.id}
      {...title}
      docNo={r.code}
      date={p.businessDate}
      signatures={[t('guestSignature'), t('frontDesk')]}
      actions={<PrintLangSwitch base={`/reservations/${r.id}/proforma`} lang={lang} />}
      // ghi chú đi cùng ô ký: tràn trang thì cả bảng tổng, ghi chú, ô ký sang trang sau, ô ký không đứng một mình
      note={
        <>
          {(lang === 'both' ? (['vi', 'en'] as PrintLang[]) : [lang]).map((lg, i) => <span key={lg}>{i > 0 && <br />}{L(lg, 'taxIncludedNote')} {L(lg, 'proformaNote')}</span>)}
          <span className="mt-1 block text-2xs">{t('businessDate')} {dmy(p.businessDate)}</span>
        </>
      }
    >
      <dl className="grid grid-cols-2 gap-x-6 gap-y-1">
        <div><dt className="text-xs text-muted-foreground">{t('guest')}</dt><dd className="font-medium">{r.guest.fullName}</dd></div>
        <div><dt className="text-xs text-muted-foreground">{t('confirmation')}</dt><dd className="tabular-nums">{r.code}{r.agentRef && ` · ${r.agentRef}`}</dd></div>
        <div><dt className="text-xs text-muted-foreground">{t('arrivalDeparture')}</dt><dd className="tabular-nums">{dmy(r.checkIn)} – {dmy(r.checkOut)} ({r.nights} {t('nights')})</dd></div>
        <div><dt className="text-xs text-muted-foreground">{t('room')}</dt><dd>{r.rooms.map((x) => `${x.number} ${x.type.name}`).join(', ')}</dd></div>
        {r.ratePlan && <div><dt className="text-xs text-muted-foreground">{t('ratePlan')}</dt><dd>{r.ratePlan.code} · {r.ratePlan.name}</dd></div>}
        {r.agent && <div><dt className="text-xs text-muted-foreground">{t('company')}</dt><dd>{r.agent.name}</dd></div>}
      </dl>

      <table className="w-full print:leading-tight">
        <thead className="text-left text-xs text-muted-foreground">
          <tr><th className={cell}>{t('date')}</th><th className={cell}>{t('description')}</th><th className={`${cell} text-right`}>{t('amountVnd')}</th></tr>
        </thead>
        <tbody>
          {lines.map((l, i) => <tr key={'l' + i}><td className={`${cell} tabular-nums`}>{dmy(l.date)}</td><td className={cell}>{l.description}</td><td className={`${cell} text-right tabular-nums`}>{n(l.amount)}</td></tr>)}
          {p.projected.map((l, i) => <tr key={'p' + i} className="text-muted-foreground"><td className={`${cell} tabular-nums`}>{dmy(l.date)}</td><td className={cell}>{l.description} <span className="text-2xs">({t('estimated')})</span></td><td className={`${cell} text-right tabular-nums`}>{n(l.amount)}</td></tr>)}
          {lines.length + p.projected.length === 0 && <tr><td colSpan={3} className={cell}>{t('noCharges')}</td></tr>}
        </tbody>
      </table>

      <dl className="lc-print-keep ml-auto w-full max-w-sm space-y-1">
        <div className="flex justify-between"><dt>{t('posted')}</dt><dd className="tabular-nums">{n(posted)}</dd></div>
        <div className="flex justify-between text-muted-foreground"><dt>{t('estimatedToDeparture')}</dt><dd className="tabular-nums">{n(projected)}</dd></div>
        <div className="flex justify-between font-medium"><dt>{t('total')}</dt><dd className="tabular-nums">{n(total)}</dd></div>
        {pays.map((x, i) => <div key={i} className="flex justify-between text-muted-foreground"><dt>{t('paid')} {dmy(x.date)}{x.fx && ` · ${x.fx}`}</dt><dd className="tabular-nums">{x.amount < 0n ? '+' : '−'}{n(x.amount < 0n ? -x.amount : x.amount)}</dd></div>)}
        <div className="flex justify-between border-t pt-1 text-base font-semibold"><dt>{t('balanceDue')}</dt><dd className="tabular-nums">{n(total - paid)}</dd></div>
      </dl>
    </PrintDocument>
  );
}

