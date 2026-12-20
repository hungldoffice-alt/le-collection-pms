import type { Metadata } from 'next';
import { parsePrintLang, printLabel as L, printPaymentMethod, vndWordsEn, type PrintKey, type PrintLangMode } from '@lc/shared';
import type { FolioDetail, ReservationOverview } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { Alert } from '@/components/ui/alert';
import { dmy } from '@/lib/format';
import { PrintDocument } from '@/components/pms/print-document';
import { defaultPrintLang, PrintLangSwitch } from '@/components/pms/print-lang';
import { vndWords } from '../../../invoice/[code]/words';

export const metadata: Metadata = { title: `${L('vi', 'depositReceiptTitle')} / ${L('en', 'depositReceiptTitle')} · Le Collection`, robots: { index: false, follow: false } };
const ERR_403 = 'Bạn không có quyền xem đặt phòng này.'; // i18n-ok: thông báo cho nhân viên
const ERR_LOAD = 'Không tải được đặt phòng.'; // i18n-ok
const n = (v: string | bigint) => Number(v).toLocaleString('vi-VN');

type Pay = FolioDetail['payments'][number] & { createdBy?: string | null; createdAt?: string };

/** Phase 84: phiếu thu tiền đặt cọc giao khách (vi / en / song ngữ). Mỗi khoản cọc một phiếu; ?payment=<id> in một khoản. */
export default async function DepositReceiptPage(
  props: { params: Promise<{ id: string }>; searchParams: Promise<{ lang?: string; payment?: string }> }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  let r: ReservationOverview;
  let folios: FolioDetail[];
  try {
    r = await api<ReservationOverview>(`/reservations/${params.id}/overview`);
    folios = await Promise.all(r.folios.map((f) => api<FolioDetail>(`/folios/${f.id}`)));
  } catch (e) {
    return <Alert variant="destructive">{e instanceof ApiError && e.status === 403 ? ERR_403 : ERR_LOAD}</Alert>;
  }
  const lang: PrintLangMode = parsePrintLang(searchParams.lang, defaultPrintLang(r.guest.nationality));
  const t = (k: PrintKey) => L(lang, k);
  const all = folios.flatMap((f) => f.payments as Pay[]).filter((p) => p.isDeposit && !p.cancelled && !p.reversalOfId).sort((a, b) => (a.createdAt ?? '').localeCompare(b.createdAt ?? ''));
  const pays = searchParams.payment ? all.filter((p) => p.id === searchParams.payment) : all;
  // Tiêu đề bản in luôn song ngữ Việt / Anh (rà UX 21/12), phần thân theo ngôn ngữ đã chọn
  const title = { title: L('vi', 'depositReceiptTitle'), titleEn: L('en', 'depositReceiptTitle') };
  const words = (amount: string) => (lang === 'en' ? vndWordsEn(amount) : lang === 'vi' ? vndWords(amount) : `${vndWords(amount)} / ${vndWordsEn(amount)}`);
  const sw = <PrintLangSwitch base={`/reservations/${r.id}/deposit-receipt`} lang={lang} extra={searchParams.payment ? { payment: searchParams.payment } : undefined} />;
  if (!pays.length) return <PrintDocument lang={lang} propertyId={r.property.id} {...title} docNo={r.code} actions={sw}><p>{t('noDeposit')}</p></PrintDocument>;
  return (
    <div className="space-y-8 print:space-y-0">
      {pays.map((p) => {
        const no = `${r.code}-C${all.indexOf(p) + 1}`;
        const line = (k: PrintKey, v: React.ReactNode) => <div className="flex gap-2 border-b border-dotted border-border py-1"><dt className="w-44 shrink-0 text-muted-foreground">{t(k)}</dt><dd className="font-medium">{v}</dd></div>;
        return (
          <div key={p.id} className="print:break-after-page print:last:break-after-auto">
            <PrintDocument lang={lang} propertyId={r.property.id} {...title} docNo={no} date={p.businessDate} signatures={[t('payer'), t('cashier')]} actions={sw} note={t('depositNote')}>
              <dl className="space-y-1">
                {line('receivedFrom', r.guest.fullName)}
                {line('confirmation', `${r.code} · ${dmy(r.checkIn)} – ${dmy(r.checkOut)}`)}
                {line('amount', <span className="tabular-nums">{n(p.amount)} VND</span>)}
                {line('amountInWords', words(p.amount))}
                {p.currency && p.currency !== 'VND' && line('foreignAmount', `${p.foreignAmount} ${p.currency}${p.exchangeRate ? ` × ${n(p.exchangeRate)}` : ''}`)}
                {line('method', printPaymentMethod(lang, p.method))}
                {p.reference && line('reference', p.reference)}
                {line('purpose', `${t('depositPurpose')} ${r.code}`)}
              </dl>
            </PrintDocument>
          </div>
        );
      })}
    </div>
  );
}
