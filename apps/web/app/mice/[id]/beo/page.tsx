import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { Money } from '@/components/pms/layout';
import { propertyStyle } from '@/components/pms/property';
import { Alert } from '@/components/ui/alert';
import { buttonVariants } from '@/components/ui/button';
import { dmy, weekday } from '@/lib/format';
import { api, apiOr404 } from '@/lib/server-api';
import { cn } from '@/lib/utils';
import { type BeoCategory, type BeoDoc, CATEGORY_DEPT, CATEGORY_LABEL, KIND_LABEL, SETUP_LABEL, STATUS_LABEL } from '../../types';
import { PrintButton } from '@/components/pms/print-button';
import { loadPrintHeader, PrintLetterhead, SignatureBlock } from '@/components/pms/print-document';

/** Thứ tự bộ phận trên BEO: ai chuẩn bị trước đứng trước */
const DEPTS = ['Banquet', 'Bếp', 'Bar, phục vụ', 'Kỹ thuật'];

/**
 * Banquet Event Order: bản in cho các bộ phận. Mặc định có giá (để khách ký xác nhận);
 * ?prices=0 ẩn giá cho bản phát xuống bếp, bar, kỹ thuật.
 */
export default async function BeoPage(
  props: { params: Promise<{ id: string }>; searchParams: Promise<{ v?: string; prices?: string }> }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  const v = Number(searchParams.v) || undefined;
  const doc = await apiOr404<BeoDoc>(`/events/${params.id}/beo${v ? `/${v}` : ''}`);
  const head = await loadPrintHeader(doc.propertyId);
  const d = doc.data;
  const prices = searchParams.prices !== '0';
  const ps = propertyStyle(doc.propertyId);
  const q = (o: Record<string, string | undefined>) => '?' + new URLSearchParams(Object.entries({ v: searchParams.v, prices: searchParams.prices, ...o }).filter(([, x]) => x !== undefined) as [string, string][]).toString();
  const total = d.sessions.reduce((a, s) => a + s.items.reduce((b, i) => b + BigInt(i.amount), 0n), 0n);

  return (
    <div className="mx-auto max-w-4xl space-y-5 print:max-w-none print:space-y-3 print:text-[11px]">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <Link href={`/mice/${params.id}`} className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground lg:min-h-0 hover:text-foreground"><ChevronLeft className="size-4" />Về sự kiện</Link>
        <div className="flex gap-2">
          <Link className={buttonVariants({ variant: 'outline', size: 'sm' })} href={q({ prices: prices ? '0' : '1' })}>{prices ? 'Ẩn giá (bản cho bộ phận)' : 'Hiện giá (bản cho khách)'}</Link>
          <PrintButton />
        </div>
      </div>
      {doc.version === null && <Alert variant="warning" className="print:hidden">Đây là bản nháp theo dữ liệu hiện tại, chưa phát hành. Các bộ phận làm theo bản đã phát hành có số phiên bản.</Alert>}

      <div className="hidden print:block"><PrintLetterhead data={head} propertyId={doc.propertyId} /></div>
      <header className="overflow-hidden rounded-xl border bg-card print:rounded-none print:border-0">
        <div className={cn('h-1.5', ps.dot)} aria-hidden />
        <div className="flex flex-wrap items-start justify-between gap-3 p-5 print:p-0 print:pt-2">
          <div>
            <p className="text-xs text-muted-foreground">{ps.name || doc.propertyId} · Banquet Event Order</p>
            <h1 className="font-display text-2xl font-semibold leading-tight">{d.name}</h1>
            <p className="text-sm text-muted-foreground">{d.code} · {KIND_LABEL[d.kind] ?? d.kind} · {STATUS_LABEL[d.status]}</p>
          </div>
          <div className="text-right text-sm">
            <p className="font-display text-xl font-semibold">{doc.version ? `Bản ${doc.version}` : 'Bản nháp'}</p>
            {doc.issuedAt && <p className="text-muted-foreground">{doc.issuedBy}, {dmy(doc.issuedAt)}</p>}
          </div>
        </div>
        <dl className="grid gap-x-6 gap-y-1 border-t p-5 text-sm sm:grid-cols-2 print:grid-cols-2 print:px-0 print:py-2">
          <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Thời gian</dt><dd>{d.startDate === d.endDate ? dmy(d.startDate) : `${dmy(d.startDate)} đến ${dmy(d.endDate)}`}</dd></div>
          <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Số khách</dt><dd>{d.pax}</dd></div>
          <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Liên hệ</dt><dd>{d.contact.name}{d.contact.phone ? `, ${d.contact.phone}` : ''}</dd></div>
          {d.agent && <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Công ty, đại lý</dt><dd>{d.agent}</dd></div>}
        </dl>
        {d.note && <p className="whitespace-pre-line border-t p-5 text-sm print:px-0 print:py-2">{d.note}</p>}
      </header>

      {d.sessions.map((s, idx) => {
        const byDept = DEPTS.map((dep) => ({ dep, items: s.items.filter((i) => CATEGORY_DEPT[i.category as BeoCategory] === dep) })).filter((g) => g.items.length);
        return (
          <section key={idx} className="break-inside-avoid rounded-xl border bg-card p-5 print:rounded-none print:border-x-0 print:border-b-0 print:px-0 print:py-2">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <h2 className="font-display text-lg font-semibold">{s.title}</h2>
              <p className="text-sm font-medium tabular-nums">{weekday(s.date)} {dmy(s.date)}, {s.start}–{s.end}</p>
            </div>
            <p className="text-sm text-muted-foreground">{s.space} · {SETUP_LABEL[s.setup]} · {s.pax} khách</p>
            {s.note && <p className="mt-1 whitespace-pre-line text-sm">{s.note}</p>}
            {byDept.map((g) => (
              <div key={g.dep} className="mt-3">
                <h3 className="text-sm font-semibold">{g.dep}</h3>
                <table className="mt-1 w-full text-sm">
                  <tbody>
                    {g.items.map((i, k) => (
                      <tr key={k} className="border-t align-top">
                        <td className="w-12 py-1.5 pr-2 tabular-nums">{i.quantity}</td>
                        <td className="py-1.5 pr-2">
                          {i.description} <span className="text-xs text-muted-foreground">({CATEGORY_LABEL[i.category as BeoCategory]})</span>
                          {i.note && <div className="text-xs font-medium">{i.note}</div>}
                        </td>
                        {prices && <td className="py-1.5 text-right tabular-nums"><Money value={i.amount} /></td>}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </section>
        );
      })}

      {d.rooms.length > 0 && (
        <section className="break-inside-avoid rounded-xl border bg-card p-5 print:rounded-none print:border-x-0 print:border-b-0 print:px-0 print:py-2">
          <h2 className="font-display text-lg font-semibold">Phòng nghỉ (lễ tân, buồng phòng)</h2>
          <table className="mt-2 w-full text-sm">
            <tbody>
              {d.rooms.map((r, k) => (
                <tr key={k} className="border-t">
                  <td className="py-1.5">{weekday(r.night)} {dmy(r.night)}</td>
                  <td className="py-1.5">{r.roomType}</td>
                  <td className="py-1.5 text-right tabular-nums">{r.rooms} phòng</td>
                  {prices && <td className="py-1.5 text-right tabular-nums"><Money value={r.rate} /></td>}
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {prices && (
        <div className="flex justify-between rounded-xl border bg-card p-5 text-sm print:rounded-none print:border-x-0 print:px-0">
          <span className="font-medium">Tổng dịch vụ sự kiện (đã gồm phí phục vụ 5% và VAT)</span>
          <Money value={String(total)} className="font-semibold" />
        </div>
      )}
      <div className="hidden print:block"><SignatureBlock roles={['Khách hàng xác nhận', 'Kinh doanh', 'Quản lý cơ sở']} /></div>
    </div>
  );
}
