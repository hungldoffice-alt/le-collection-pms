import type { Metadata } from 'next';
import Link from 'next/link';
import { parsePrintLang, printLabel as L, printLines, type PrintKey } from '@lc/shared';
import type { GroupRegistration } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { Alert } from '@/components/ui/alert';
import { buttonVariants } from '@/components/ui/button';
import { EmptyState } from '@/components/pms/layout';
import { dmHeader, dmy } from '@/lib/format';
import { PrintDocument } from '@/components/pms/print-document';
import { PrintLangSwitch, PrintPriceSwitch } from '@/components/pms/print-lang';

export const metadata: Metadata = { title: `${L('vi', 'regGroupTitle')} / ${L('en', 'regGroupTitle')} · Le Collection`, robots: { index: false, follow: false } };
const ERR_403 = 'Bạn không có quyền xem đặt phòng của cơ sở này.'; // i18n-ok: thông báo cho nhân viên
const ERR_LOAD = 'Không tải được danh sách đoàn.'; // i18n-ok

type SP = { property?: string; event?: string; ids?: string; lang?: string; price?: string };

/**
 * Phiếu đăng ký lưu trú theo đoàn: một phiếu, mỗi khách một dòng theo phòng, trưởng đoàn và lễ tân ký cuối phiếu. Khách chưa có tên,
 * ngày sinh, số giấy tờ để trống cho khách tự ghi (không in số giấy tờ đã lưu, như phiếu từng khách). Mặc định không in giá; ?price=1 để in.
 */
export default async function GroupRegistrationPage(props: { searchParams: Promise<SP> }) {
  const sp = await props.searchParams;
  if (!sp.property || (!sp.event && !sp.ids)) {
    return (
      <EmptyState
        heading
        title="Chưa chọn đặt phòng của đoàn" // i18n-ok: màn hình cho nhân viên
        description="Mở danh sách Đặt phòng, bấm Phiếu đăng ký theo đoàn rồi chọn các đặt phòng cần in." // i18n-ok
        action={<Link href="/reservations" className={buttonVariants({ variant: 'outline' })}>Về danh sách đặt phòng</Link>} // i18n-ok
      />
    );
  }
  const source: Record<string, string> = { property: sp.property ?? '', ...(sp.event ? { event: sp.event } : { ids: sp.ids ?? '' }) };
  let g: GroupRegistration;
  try {
    const q = new URLSearchParams(sp.event ? { eventId: sp.event } : { ids: sp.ids ?? '' });
    g = await api<GroupRegistration>(`/properties/${encodeURIComponent(sp.property ?? '')}/group-registration?${q}`);
  } catch (e) {
    return <Alert variant="destructive">{e instanceof ApiError ? (e.status === 403 ? ERR_403 : e.message) : ERR_LOAD}</Alert>;
  }
  const lang = parsePrintLang(sp.lang, 'both');
  const price = sp.price === '1';
  const base = '/reservations/group-registration';
  const t = (k: PrintKey) => L(lang, k);
  const row = (k: PrintKey, v: React.ReactNode, wide = false) => (
    <div className={wide ? 'col-span-full' : undefined}>
      <dt className="text-xs text-muted-foreground print:leading-tight">{t(k)}</dt>
      <dd className="min-h-[1.75rem] border-b border-dotted border-border pb-0.5 font-medium print:min-h-[1.5rem]">{v}</dd>
    </div>
  );
  // Đầu cột song ngữ xếp hai dòng cho cột hẹp
  const th = (k: PrintKey, cls = '') => (
    <th className={`border border-border px-1.5 py-1 text-left align-top text-2xs font-medium leading-tight ${cls}`}>
      {printLines(lang, k).map((s, i) => <span key={i} className={i ? 'block font-normal text-muted-foreground' : 'block'}>{s}</span>)}
    </th>
  );
  const td = 'border border-border px-1.5 py-1 align-top';
  let no = 0;
  return (
    <PrintDocument
      lang={lang}
      propertyId={g.propertyId}
      title={L('vi', 'regGroupTitle')}
      titleEn={L('en', 'regGroupTitle')}
      docNo={g.event?.code}
      date={g.checkIn}
      signatures={[t('groupLeader'), t('frontDesk')]}
      actions={<><PrintLangSwitch base={base} lang={lang} extra={{ ...source, price: price ? '1' : '0' }} /><PrintPriceSwitch base={base} lang={lang} price={price} extra={source} /></>}
      note={
        <div className="space-y-2">
          <ol className="list-decimal space-y-1 pl-5 text-foreground">
            {(['regCardTerms1', 'regCardTerms2', 'regCardTerms3', 'regCardTerms4'] as const).map((k) => (
              <li key={k}>{printLines(lang, k).map((s, i) => <span key={i} className={i ? 'block text-muted-foreground' : 'block'}>{s}</span>)}</li>
            ))}
          </ol>
          {price && <p>{t('taxIncludedNote')}</p>}
        </div>
      }
    >
      <dl className="grid grid-cols-2 gap-x-6 gap-y-2 sm:grid-cols-3 print:grid-cols-3 print:gap-y-1.5">
        {row('groupName', g.event?.name ?? '')}
        {row('groupLeader', g.event?.contactName ?? '')}
        {row('phone', g.event?.contactPhone ?? '')}
        {row('arrival', dmy(g.checkIn))}
        {row('departure', dmy(g.checkOut))}
        {row('company', g.agent ?? '')}
        {row('roomsCount', String(g.rooms.length))}
        {row('guests', `${g.adults} ${t('adultsCount')}${g.children ? `, ${g.children} ${t('childrenCount')}` : ''}`)}
        {row('mealPlan', g.mealPlan ? t(`meal${g.mealPlan}` as PrintKey) : '')}
        {row('confirmation', <span className="text-xs">{[...g.codes, ...g.agentRefs].join(', ')}</span>, true)}
      </dl>
      <div className="overflow-x-auto print:overflow-visible">
        <table className="w-full min-w-[44rem] border-collapse text-xs print:min-w-0">
          <thead className="bg-muted/60">
            <tr>
              {th('room', 'w-16')}
              {th('roomType', 'w-24')}
              {price && th('ratePerNight', 'w-20')}
              {th('lineNo', 'w-8')}
              {th('fullName')}
              {th('nationality', 'w-16')}
              {th('dateOfBirth', 'w-20')}
              {th('idDocument', 'w-28')}
              {th('signature', 'w-20')}
            </tr>
          </thead>
          {/* Mỗi phòng một tbody: các dòng khách của một phòng không bị tách sang hai trang */}
          {g.rooms.map((r, ri) => (
            <tbody key={`${r.reservationId}-${ri}`} className="lc-print-keep">
              {r.guests.map((x, i) => (
                <tr key={i} className="h-9 print:h-8">
                  {i === 0 && (
                    <>
                      <td rowSpan={r.guests.length} className={`${td} font-semibold tabular-nums`}>{r.room}{g.mixedDates && <span className="block text-2xs font-normal text-muted-foreground">{dmHeader(r.checkIn)}–{dmHeader(r.checkOut)}</span>}</td>
                      <td rowSpan={r.guests.length} className={td}>{r.roomType}</td>
                      {price && <td rowSpan={r.guests.length} className={`${td} text-right tabular-nums`}>{Number(r.ratePerNight).toLocaleString('vi-VN')}</td>}
                    </>
                  )}
                  <td className={`${td} tabular-nums`}>{++no}</td>
                  <td className={`${td} font-medium`}>{x?.fullName}</td>
                  <td className={td}>{x?.nationality}</td>
                  <td className={td} />
                  <td className={td} />
                  <td className={td} />
                </tr>
              ))}
            </tbody>
          ))}
        </table>
      </div>
    </PrintDocument>
  );
}
