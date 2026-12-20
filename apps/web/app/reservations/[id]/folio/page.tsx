import type { Metadata } from 'next';
import { fmtDateTime, parsePrintLang, printLabel as L, printPaymentMethod, type PrintKey, type PrintLang, type PrintLangMode } from '@lc/shared';
import type { FolioDetail, FolioPrints, ReservationOverview } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { Alert } from '@/components/ui/alert';
import { dmy } from '@/lib/format';
import { PrintDocument } from '@/components/pms/print-document';
import { defaultPrintLang, PrintLangSwitch } from '@/components/pms/print-lang';
import { printableRows } from '@/lib/folio-print';
import { FolioPrintMark } from './print-mark';

export const metadata: Metadata = { title: `${L('vi', 'folioTitle')} / ${L('en', 'folioTitle')} · Le Collection`, robots: { index: false, follow: false } };
const ERR_403 = 'Bạn không có quyền xem đặt phòng này.'; // i18n-ok: thông báo cho nhân viên
const ERR_LOAD = 'Không tải được đặt phòng.'; // i18n-ok
const ERR_FOLIO = 'Không có folio này trong đặt phòng.'; // i18n-ok
const n = (v: bigint) => Number(v).toLocaleString('vi-VN');

interface Row { date: string; description: string; charge?: bigint; payment?: bigint; order: number }

/**
 * Folio giao khách: bảng kê toàn bộ phát sinh và thanh toán của một folio, tổng, số dư, số hoá đơn điện tử nếu đã xuất,
 * ô ký khách và thu ngân. Khách đã trả phòng thì đây là bản chốt (thay cho folio tạm tính); khách đang ở thì là bảng kê
 * đến ngày kinh doanh, không cộng các đêm còn lại. Mỗi folio một trang; ?f=<folioId> in một folio. vi / en / song ngữ.
 */
export default async function FolioPrintPage(
  props: { params: Promise<{ id: string }>; searchParams: Promise<{ lang?: string; f?: string }> }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  let r: ReservationOverview;
  let folios: FolioDetail[];
  let prints: FolioPrints[];
  try {
    r = await api<ReservationOverview>(`/reservations/${params.id}/overview`);
    const pick = searchParams.f ? r.folios.filter((f) => f.id === searchParams.f) : r.folios;
    folios = await Promise.all(pick.map((f) => api<FolioDetail>(`/folios/${f.id}`)));
    // số lần đã in bản chốt; không đọc được thì coi như chưa in (không chặn bản in)
    prints = await Promise.all(pick.map((f) => api<FolioPrints>(`/folios/${f.id}/prints`).catch(() => ({ final: false, finalPrints: 0, last: null }))));
  } catch (e) {
    return <Alert variant="destructive">{e instanceof ApiError && e.status === 403 ? ERR_403 : ERR_LOAD}</Alert>;
  }
  if (!folios.length) return <Alert variant="destructive">{ERR_FOLIO}</Alert>;
  const lang: PrintLangMode = parsePrintLang(searchParams.lang, defaultPrintLang(r.guest.nationality));
  const t = (k: PrintKey) => L(lang, k);
  const both = (k: PrintKey) => (lang === 'both' ? (['vi', 'en'] as PrintLang[]) : [lang]).map((lg, i) => <span key={lg}>{i > 0 && <br />}{L(lg, k)}</span>);
  // Tiêu đề bản in luôn song ngữ Việt / Anh (rà UX 21/12), phần thân theo ngôn ngữ đã chọn
  const title = { title: L('vi', 'folioTitle'), titleEn: L('en', 'folioTitle') };
  const sw = <PrintLangSwitch base={`/reservations/${r.id}/folio`} lang={lang} extra={searchParams.f ? { f: searchParams.f } : undefined} />;
  const cell = 'border-b border-border px-2 py-1.5 print:py-[3px]';
  const money = `${cell} w-32 text-right tabular-nums`;

  return (
    <div className="space-y-8 print:space-y-0">
      {folios.map((f, fi) => {
        const idx = r.folios.findIndex((x) => x.id === f.id);
        // folio riêng của khách ở ghép: in tên khách đó
        const holder = r.sharers.find((s) => s.folioId === f.id)?.fullName ?? r.guest.fullName;
        const rows: Row[] = [
          ...printableRows(f.lines).map((l, i) => ({ date: l.businessDate, description: l.quantity > 1 ? `${l.description} × ${l.quantity}` : l.description, charge: BigInt(l.gross), order: i })),
          ...printableRows(f.payments).map((p, i) => {
            const amt = BigInt(p.amount);
            const kind = p.isDeposit ? `${t('depositLabel')} · ` : amt < 0n ? `${t('refund')} · ` : '';
            const fx = p.currency && p.currency !== 'VND' && p.foreignAmount ? ` · ${p.foreignAmount} ${p.currency}` : '';
            return { date: p.businessDate, description: `${kind}${printPaymentMethod(lang, p.method)}${fx}${p.reference ? ` · ${p.reference}` : ''}`, payment: amt, order: 10_000 + i };
          }),
        ].sort((a, b) => a.date.localeCompare(b.date) || a.order - b.order);
        const charges = BigInt(f.totals.gross);
        const paid = BigInt(f.totals.paid);
        const balance = BigInt(f.totals.balance);
        const closed = f.status === 'CLOSED' || r.status === 'CHECKED_OUT';
        const inv = f.einvoice?.einvoiceNumber != null && f.einvoice.einvoiceStatus !== 'NOT_ISSUED' ? f.einvoice : null;
        // tổng hợp thuế, phí theo thuế suất GTGT của các dòng còn hiệu lực
        const big = (v?: string) => BigInt(v ?? '0');
        const taxes = new Map<number, { net: bigint; sc: bigint; vat: bigint; other: bigint; gross: bigint }>();
        for (const l of printableRows(f.lines)) {
          const k = l.vatBp ?? 0;
          const x = taxes.get(k) ?? { net: 0n, sc: 0n, vat: 0n, other: 0n, gross: 0n };
          x.net += big(l.net); x.sc += big(l.serviceCharge); x.vat += big(l.vat); x.other += big(l.excise) + big(l.levy); x.gross += BigInt(l.gross);
          taxes.set(k, x);
        }
        const taxRows = [...taxes.entries()].sort((a, b) => b[0] - a[0]).filter(([, x]) => x.gross !== 0n);
        const hasOther = taxRows.some(([, x]) => x.other !== 0n);
        const pr = prints[fi];
        return (
          <div key={f.id} className="print:break-after-page print:last:break-after-auto">
            <PrintDocument
              lang={lang}
              propertyId={r.property.id}
              {...title}
              docNo={`${r.code}-F${idx + 1}`}
              date={closed && r.checkedOutAt ? r.checkedOutAt : r.property.businessDate}
              signatures={[t('guestSignature'), t('cashier')]}
              actions={sw}
              // ghi chú đi cùng ô ký: tràn trang thì bảng tổng, ghi chú, ô ký cùng sang trang sau
              note={<>{both(closed ? 'folioNote' : 'folioOpenNote')}{!closed && <span className="mt-1 block text-2xs">{t('businessDate')} {dmy(r.property.businessDate)}</span>}</>}
              meta={<FolioPrintMark folioId={f.id} lang={lang} final={pr.final} prior={pr.finalPrints} label={t('reprint')} nth={t('printCount')} />}
            >
              <dl className="grid grid-cols-2 gap-x-6 gap-y-1">
                <div><dt className="text-xs text-muted-foreground">{t('guest')}</dt><dd className="font-medium">{holder}</dd></div>
                <div><dt className="text-xs text-muted-foreground">{t('confirmation')}</dt><dd className="tabular-nums">{r.code}{r.agentRef && ` · ${r.agentRef}`}</dd></div>
                <div><dt className="text-xs text-muted-foreground">{t('arrivalDeparture')}</dt><dd className="tabular-nums">{dmy(r.checkIn)} – {dmy(r.checkOut)} ({r.nights} {t('nights')})</dd></div>
                <div><dt className="text-xs text-muted-foreground">{t('room')}</dt><dd>{r.rooms.map((x) => `${x.number} ${x.type.name}`).join(', ')}</dd></div>
                <div><dt className="text-xs text-muted-foreground">{t('folioAccount')}</dt><dd>{f.label}</dd></div>
                {f.billTo ? (
                  <div className="col-span-2"><dt className="text-xs text-muted-foreground">{t('billTo')}</dt><dd><span className="font-medium">{f.billTo.name}</span>{f.billTo.taxCode && ` · ${t('taxCode')} ${f.billTo.taxCode}`}{f.billTo.address && <span className="block text-xs">{f.billTo.address}</span>}</dd></div>
                ) : r.agent && <div><dt className="text-xs text-muted-foreground">{t('company')}</dt><dd>{r.agent.name}</dd></div>}
                {closed && r.checkedOutAt && <div><dt className="text-xs text-muted-foreground">{t('checkedOutAt')}</dt><dd className="tabular-nums">{fmtDateTime(r.checkedOutAt)}</dd></div>}
                {inv && <div><dt className="text-xs text-muted-foreground">{t('einvoice')}</dt><dd className="tabular-nums">{t('einvoiceSerial')} {inv.einvoiceSerial} · {t('docNo')} {inv.einvoiceNumber}{inv.einvoiceIssuedAt && ` · ${dmy(inv.einvoiceIssuedAt)}`}{inv.einvoiceLookupCode && <span className="block text-xs">{t('einvoiceLookup')}: {inv.einvoiceLookupCode}{inv.einvoiceLookupUrl && ` · ${inv.einvoiceLookupUrl}`}</span>}</dd></div>}
              </dl>

              <table className="w-full print:leading-tight">
                <thead className="text-left text-xs text-muted-foreground">
                  <tr><th className={`${cell} w-24`}>{t('date')}</th><th className={cell}>{t('description')}</th><th className={`${money} font-normal`}>{t('charges')}</th><th className={`${money} font-normal`}>{t('payments')}</th></tr>
                </thead>
                <tbody>
                  {rows.map((x, i) => (
                    <tr key={i}>
                      <td className={`${cell} tabular-nums`}>{dmy(x.date)}</td>
                      <td className={cell}>{x.description}</td>
                      <td className={money}>{x.charge != null ? n(x.charge) : ''}</td>
                      <td className={money}>{x.payment != null ? n(x.payment) : ''}</td>
                    </tr>
                  ))}
                  {!rows.length && <tr><td colSpan={4} className={cell}>{t('noCharges')}</td></tr>}
                </tbody>
              </table>

              {/* tổng hợp thuế bên trái, tổng tiền bên phải trên cùng một hàng (song ngữ: đầu cột xuống dòng, không đẩy tổng xuống dưới) */}
              <div className="lc-print-keep flex items-start justify-between gap-4">
              {taxRows.length > 0 && (
                <table className="min-w-0 flex-1 text-xs [&_th]:align-bottom">
                  <caption className="pb-1 text-left font-medium">{t('taxSummary')}</caption>
                  <thead className="text-muted-foreground">
                    <tr><th className="pr-3 text-left font-normal">{t('vatRate')}</th><th className="pr-3 text-right font-normal">{t('netAmount')}</th><th className="pr-3 text-right font-normal">{t('serviceCharge')}</th>{hasOther && <th className="pr-3 text-right font-normal">{t('otherTaxes')}</th>}<th className="pr-3 text-right font-normal">{t('vatAmount')}</th><th className="text-right font-normal">{t('total')}</th></tr>
                  </thead>
                  <tbody className="tabular-nums">
                    {taxRows.map(([bp, x]) => (
                      <tr key={bp}><td className="pr-3">{bp / 100}%</td><td className="pr-3 text-right">{n(x.net)}</td><td className="pr-3 text-right">{n(x.sc)}</td>{hasOther && <td className="pr-3 text-right">{n(x.other)}</td>}<td className="pr-3 text-right">{n(x.vat)}</td><td className="text-right">{n(x.gross)}</td></tr>
                    ))}
                  </tbody>
                </table>
              )}
              <dl className="ml-auto w-72 shrink-0 space-y-1">
                <div className="flex justify-between"><dt>{t('totalCharges')}</dt><dd className="tabular-nums">{n(charges)}</dd></div>
                <div className="flex justify-between"><dt>{t('totalPayments')}</dt><dd className="tabular-nums">{n(paid)}</dd></div>
                <div className="flex justify-between border-t pt-1 text-base font-semibold">
                  <dt>{balance > 0n ? t('balanceDue') : balance < 0n ? t('creditBalance') : t('balance')}</dt>
                  <dd className="tabular-nums">{n(balance < 0n ? -balance : balance)}</dd>
                </div>
                {balance === 0n && closed && <p className="text-right text-xs font-medium text-[#0A4C4B]">{t('settled')}</p>}
              </dl>
              </div>
            </PrintDocument>
          </div>
        );
      })}
    </div>
  );
}
