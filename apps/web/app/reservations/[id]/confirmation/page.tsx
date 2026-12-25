import type { Metadata } from 'next';
import { addDays, fmtDateTime, parsePrintLang, printLabel as L, printLines, type PrintKey, type PrintLang, type PrintLangMode } from '@lc/shared';
import type { ReservationOverview } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { Alert } from '@/components/ui/alert';
import { dmy } from '@/lib/format';
import { PrintDocument } from '@/components/pms/print-document';
import { defaultPrintLang, PrintLangSwitch } from '@/components/pms/print-lang';

export const metadata: Metadata = { title: `${L('vi', 'confirmTitle')} / ${L('en', 'confirmTitle')} · Le Collection`, robots: { index: false, follow: false } };

const ERR_403 = 'Bạn không có quyền xem đặt phòng này.'; // i18n-ok: thông báo cho nhân viên
const ERR_LOAD = 'Không tải được đặt phòng.'; // i18n-ok
const ERR_STATUS = 'Đặt phòng đã huỷ, không đến hoặc đang ở danh sách chờ: không in xác nhận.'; // i18n-ok
/** Trạng thái in được xác nhận (đã huỷ, không đến, danh sách chờ thì không) */
const CONFIRMABLE = ['TENTATIVE', 'CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT'] as const;
const n = (v: string | bigint) => Number(v).toLocaleString('vi-VN');
const fill = (s: string, vars: Record<string, string | number>) => s.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? ''));

/**
 * Xác nhận đặt phòng gửi khách / đối tác (vi / en / song ngữ): mã đặt phòng, trạng thái (đã xác nhận / chờ xác nhận), ngày ở,
 * hạng phòng và giá, tổng tiền phòng, đặt cọc, chính sách huỷ theo mã giá (như cách tính phí huỷ ở máy chủ), giờ nhận / trả phòng.
 * In hạng phòng, không in số phòng (số phòng có thể đổi trước ngày đến). OTA thu hộ thì không in giá.
 */
export default async function ConfirmationPage(
  props: { params: Promise<{ id: string }>; searchParams: Promise<{ lang?: string }> }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  let r: ReservationOverview;
  try {
    r = await api<ReservationOverview>(`/reservations/${params.id}/overview`);
  } catch (e) {
    return <Alert variant="destructive">{e instanceof ApiError && e.status === 403 ? ERR_403 : ERR_LOAD}</Alert>;
  }
  if (!(CONFIRMABLE as readonly string[]).includes(r.status)) return <Alert variant="destructive">{ERR_STATUS}</Alert>;

  const lang: PrintLangMode = parsePrintLang(searchParams.lang, defaultPrintLang(r.guest.nationality));
  const t = (k: PrintKey) => L(lang, k);
  const langs: PrintLang[] = lang === 'both' ? ['vi', 'en'] : [lang];
  /** Câu dài: song ngữ in hai dòng (dòng tiếng Anh nhạt hơn) thay vì nối "A / B" */
  const para = (k: PrintKey, vars: Record<string, string | number> = {}) =>
    printLines(lang, k).map((s, i) => <span key={i} className={i ? 'block text-muted-foreground' : 'block'}>{fill(s, vars)}</span>);
  // Tiêu đề bản in luôn song ngữ Việt / Anh (rà UX 21/12), phần thân theo ngôn ngữ đã chọn
  const title = { title: L('vi', 'confirmTitle'), titleEn: L('en', 'confirmTitle') };

  const showRates = !r.otaCollect && !r.houseUse;
  // gộp theo hạng phòng + giá: khách thấy "2 phòng Deluxe × 3 đêm", không thấy số phòng
  const groups = new Map<string, { type: string; rooms: number; rate: bigint; extraBeds: number; extraBedRate: bigint }>();
  for (const x of r.rooms) {
    const key = `${x.type.code}|${x.ratePerNight}|${x.extraBeds}|${x.extraBedRate}`;
    const g = groups.get(key) ?? { type: x.type.name, rooms: 0, rate: BigInt(x.ratePerNight), extraBeds: x.extraBeds, extraBedRate: BigInt(x.extraBedRate) };
    g.rooms += 1;
    groups.set(key, g);
  }
  const rows = [...groups.values()];
  const total = BigInt(r.roomTotal);
  const deposit = BigInt(r.deposit);

  // chính sách huỷ: cùng quy tắc với quoteFee (apps/api reservations/cancel-fee.ts); không có mã giá thì 1 ngày / 1 đêm / 1 đêm
  const plan = r.ratePlan;
  const nonRef = plan?.refundable === false;
  const freeDays = plan?.cancelFreeDays ?? 1;
  const policy: { k: PrintKey; vars?: Record<string, string | number> }[] = r.contract
    ? [{ k: 'cancelContract', vars: { code: r.contract.code } }]
    : nonRef
      ? [{ k: 'cancelNonRefundable' }]
      : [
          { k: 'cancelFree', vars: { date: dmy(addDays(r.checkIn, -freeDays)) } },
          { k: 'cancelLate', vars: { late: plan?.cancelFeeNights ?? 1, noShow: plan?.noShowFeeNights ?? 1 } },
        ];

  const cell = 'border-b border-border px-2 py-1.5 print:py-[3px]';
  const row = (k: PrintKey, v: React.ReactNode, wide = false) => (
    <div className={wide ? 'col-span-2' : undefined}>
      <dt className="text-xs text-muted-foreground">{t(k)}</dt>
      <dd className="font-medium">{v}</dd>
    </div>
  );
  const guests = langs.map((lg) => `${r.adults} ${L(lg, 'adultsCount')}${r.children ? `, ${r.children} ${L(lg, 'childrenCount')}` : ''}`).join(' / ');

  return (
    <PrintDocument
      lang={lang}
      propertyId={r.property.id}
      {...title}
      docNo={r.code}
      date={r.property.businessDate}
      signatures={[t('reservationsDept')]}
      actions={<PrintLangSwitch base={`/reservations/${r.id}/confirmation`} lang={lang} />}
      // chính sách huỷ và lưu ý đi cùng ô ký: tràn trang thì cả khối sang trang sau, ô ký không đứng một mình
      note={
        <span className="block space-y-1">
          <span className="block font-semibold uppercase tracking-wide text-[#0A4C4B]">{t('cancelPolicy')}</span>
          {policy.map((p) => <span key={p.k} className="block text-foreground">{para(p.k, p.vars)}</span>)}
          <span className="block pt-1">{para('checkInOutTimes')}</span>
          <span className="block">{para('confirmIdNote')}</span>
        </span>
      }
    >
      <p className="text-sm">{para(r.status === 'TENTATIVE' ? 'confirmGreetingTentative' : 'confirmGreeting', { guest: r.guest.fullName, property: r.property.name })}</p>

      <dl className="grid grid-cols-3 gap-x-6 gap-y-1 print:leading-tight">
        {row('confirmation', `${r.code}${r.agentRef ? ` · ${r.agentRef}` : ''}`)}
        {row('status', t(`status${r.status}` as PrintKey))}
        {r.status === 'TENTATIVE' && r.tentative?.optionUntil && row('holdUntil', fmtDateTime(r.tentative.optionUntil))}
        {row('guest', r.guest.fullName)}
        {row('arrival', dmy(r.checkIn))}
        {row('departure', dmy(r.checkOut))}
        {row('nightsCount', String(r.nights))}
        {row('guests', guests)}
        {row('mealPlan', t(`meal${r.mealPlan}` as PrintKey))}
        {r.arrival.eta && row('eta', r.arrival.eta)}
        {(r.guest.phone || r.guest.email) && row('contact', [r.guest.phone, r.guest.email].filter(Boolean).join(' · '), true)}
        {r.arrival.arrivalFlight && row('arrivalFlight', r.arrival.arrivalFlight)}
        {r.arrival.pickup && row('airportPickup', t('yes'))}
        {r.agent && row('company', r.agent.name)}
        {plan && row('ratePlan', `${plan.code} · ${plan.name}`)}
      </dl>

      <div className="overflow-x-auto print:overflow-visible">
      <table className="w-full print:leading-tight">
        <thead className="text-left text-xs text-muted-foreground">
          <tr>
            <th className={cell}>{t('roomType')}</th>
            <th className={`${cell} text-right`}>{t('roomsCount')}</th>
            <th className={`${cell} text-right`}>{t('nightsCount')}</th>
            {showRates && <th className={`${cell} text-right`}>{t('ratePerNight')}</th>}
            {showRates && <th className={`${cell} text-right`}>{t('amountVnd')}</th>}
          </tr>
        </thead>
        <tbody>
          {rows.map((g, i) => (
            <tr key={i}>
              <td className={cell}>
                {g.type}
                {g.extraBeds > 0 && <span className="block text-2xs text-muted-foreground">+ {g.extraBeds} {t('extraBed')}{showRates && ` × ${n(g.extraBedRate)}`}</span>}
              </td>
              <td className={`${cell} text-right tabular-nums`}>{g.rooms}</td>
              <td className={`${cell} text-right tabular-nums`}>{r.nights}</td>
              {showRates && <td className={`${cell} text-right tabular-nums`}>{n(g.rate)}</td>}
              {showRates && <td className={`${cell} text-right tabular-nums`}>{n((g.rate + g.extraBedRate * BigInt(g.extraBeds)) * BigInt(g.rooms * r.nights))}</td>}
            </tr>
          ))}
        </tbody>
      </table>
      </div>

      {showRates ? (
        <div className="lc-print-keep ml-auto w-full max-w-sm space-y-1">
          <dl className="space-y-1">
            <div className="flex justify-between font-medium"><dt>{t('roomTotal')}</dt><dd className="tabular-nums">{n(total)}</dd></div>
            {deposit > 0n && <div className="flex justify-between text-muted-foreground"><dt>{t('depositLabel')}</dt><dd className="tabular-nums">−{n(deposit)}</dd></div>}
            <div className="flex justify-between border-t pt-1 font-semibold"><dt>{t('balanceEstimated')}</dt><dd className="tabular-nums">{n(total - deposit)}</dd></div>
          </dl>
          <p className="text-right text-2xs text-muted-foreground">{t('taxIncludedNote')}</p>
        </div>
      ) : (
        <p className="text-sm">{para(r.houseUse ? 'complimentary' : 'paidViaPartner')}</p>
      )}

      {r.specialRequest && (
        <section className="space-y-0.5">
          <h2 className="text-xs text-muted-foreground">{t('specialRequest')}</h2>
          <p className="text-sm">{r.specialRequest}</p>
        </section>
      )}

    </PrintDocument>
  );
}
