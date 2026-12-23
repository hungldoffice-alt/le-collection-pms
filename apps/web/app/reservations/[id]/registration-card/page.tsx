import type { Metadata } from 'next';
import { parsePrintLang, printLabel as L, printLines, type PrintKey, type PrintLangMode } from '@lc/shared';
import type { ReservationOverview } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { Alert } from '@/components/ui/alert';
import { dmy } from '@/lib/format';
import { PrintDocument } from '@/components/pms/print-document';
import { defaultPrintLang, PrintLangSwitch, PrintPriceSwitch } from '@/components/pms/print-lang';

export const metadata: Metadata = { title: `${L('vi', 'regCardTitle')} / ${L('en', 'regCardTitle')} · Le Collection`, robots: { index: false, follow: false } };
const ERR_403 = 'Bạn không có quyền xem đặt phòng này.'; // i18n-ok: thông báo cho nhân viên
const ERR_LOAD = 'Không tải được đặt phòng.'; // i18n-ok
const n = (v: string | bigint) => Number(v).toLocaleString('vi-VN');

/**
 * Phase 84: phiếu đăng ký lưu trú khách ký khi nhận phòng (vi / en / song ngữ). Số giấy tờ, ngày sinh, địa chỉ để trống cho khách tự
 * ghi: bản in không chứa số CCCD / hộ chiếu đã lưu (che dữ liệu cá nhân, Phase 62).
 * ?price=0: không in giá phòng (khách đoàn, đại lý trả tiền, khách không cần biết giá).
 */
export default async function RegistrationCardPage(
  props: { params: Promise<{ id: string }>; searchParams: Promise<{ lang?: string; price?: string }> }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  let r: ReservationOverview;
  try {
    r = await api<ReservationOverview>(`/reservations/${params.id}/overview`);
  } catch (e) {
    return <Alert variant="destructive">{e instanceof ApiError && e.status === 403 ? ERR_403 : ERR_LOAD}</Alert>;
  }
  const lang: PrintLangMode = parsePrintLang(searchParams.lang, defaultPrintLang(r.guest.nationality));
  const price = searchParams.price !== '0';
  const t = (k: PrintKey) => L(lang, k);
  // Tiêu đề bản in luôn song ngữ Việt / Anh (rà UX 21/12), phần thân theo ngôn ngữ đã chọn
  const title = { title: L('vi', 'regCardTitle'), titleEn: L('en', 'regCardTitle') };
  const row = (k: PrintKey, v: React.ReactNode, wide = false) => (
    <div className={wide ? 'col-span-2' : undefined}>
      <dt className="text-xs text-muted-foreground print:leading-tight">{t(k)}</dt>
      {/* ô trống đủ cao để khách tự ghi; in thì thấp hơn chút để bản song ngữ vừa 1 trang với tiêu đề công ty đầy đủ */}
      <dd className="min-h-[1.75rem] border-b border-dotted border-border pb-0.5 font-medium print:min-h-[1.6rem]">{v}</dd>
    </div>
  );
  const rate = r.rooms.length ? r.rooms.map((x) => n(x.ratePerNight)).join(' / ') : '';
  const base = `/reservations/${r.id}/registration-card`;
  return (
    <PrintDocument lang={lang} propertyId={r.property.id} {...title} docNo={r.code} date={r.checkIn} signatures={[t('guestSignature'), t('frontDesk')]} actions={<><PrintLangSwitch base={base} lang={lang} extra={{ price: price ? '1' : '0' }} /><PrintPriceSwitch base={base} lang={lang} price={price} /></>}>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-2 print:gap-y-1.5">
        {row('fullName', r.guest.fullName, true)}
        {row('nationality', r.guest.nationality ?? '')}
        {row('dateOfBirth', '')}
        {row('idDocument', '')}
        {row('phone', r.guest.phone ?? '')}
        {row('email', r.guest.email ?? '')}
        {row('vehicle', '')}
        {row('address', '', true)}
      </dl>
      <dl className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3 print:gap-y-1.5">
        {row('arrival', dmy(r.checkIn))}
        {row('departure', dmy(r.checkOut))}
        {row('nights', String(r.nights))}
        {row('room', r.rooms.map((x) => x.number).join(', '))}
        {row('roomType', [...new Set(r.rooms.map((x) => x.type.name))].join(', '))}
        {row('mealPlan', t(`meal${r.mealPlan}` as PrintKey))}
        {row('adults', String(r.adults))}
        {row('children', String(r.children))}
        {price && row('ratePerNight', r.houseUse ? '0' : rate)}
        {row('eta', r.arrival.eta ?? '')}
        {r.agent && row('company', r.agent.name)}
        {row('confirmation', `${r.code}${r.agentRef ? ` · ${r.agentRef}` : ''}`)}
      </dl>
      <dl>{row('specialRequest', r.specialRequest ?? '', true)}</dl>
      <ol className="list-decimal space-y-1 pl-5 text-xs">
        {(['regCardTerms1', 'regCardTerms2', 'regCardTerms3', 'regCardTerms4'] as const).map((k) => (
          <li key={k}>{printLines(lang, k).map((s, i) => <span key={i} className={i ? 'block text-muted-foreground' : 'block'}>{s}</span>)}</li>
        ))}
      </ol>
      {price && <p className="text-xs text-muted-foreground">{t('taxIncludedNote')}</p>}
    </PrintDocument>
  );
}
