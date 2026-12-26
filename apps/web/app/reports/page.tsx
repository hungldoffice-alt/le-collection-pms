import { AdminCode } from '@/components/pms/access';
import { PropertyGate } from '@/components/pms/filter-form';
import { fmtDateTime } from '@lc/shared';
import { DateInput } from '@/components/pms/date-input';
import { hasRooms } from '@lc/shared';
import Link from 'next/link';
import { FileSpreadsheet } from 'lucide-react';
import type { Property, ReportDef, ReportResult } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { Alert } from '@/components/ui/alert';
import { buttonVariants } from '@/components/ui/button';
import { dmy } from '@/lib/format';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { PrintButton } from '@/components/pms/print-button';
import { loadPrintHeader, PrintLetterhead, SignatureBlock } from '@/components/pms/print-document';
import { EmailFlashButton } from './email-button';

type SP = { key?: string; propertyId?: string; date?: string; from?: string; to?: string; asOf?: string };

const fmt = (v: unknown, t?: string) => {
  if (v === null || v === undefined || v === '') return '';
  if (t === 'money' || t === 'int') return Number(v).toLocaleString('vi-VN');
  if (t === 'date') return dmy(String(v));
  if (t === 'percent') return `${Number(v).toLocaleString('vi-VN', { maximumFractionDigits: 1 })}%`;
  return String(v);
};
const num = (t?: string) => t === 'money' || t === 'int' || t === 'percent';

/** Thư viện báo cáo theo nhóm: chỉ hiện báo cáo được phép; xem, in (lưu PDF) và tải Excel. */
export default async function ReportsPage(props0: { searchParams: Promise<SP> }) {
  const sp = await props0.searchParams;
  const [defs, props, mail] = await Promise.all([
    api<ReportDef[]>('/reports').catch(() => [] as ReportDef[]),
    api<Property[]>('/properties').catch(() => [] as Property[]),
    api<{ configured: boolean; recipients: number; hour: number }>('/reports/email/status').catch(() => null),
  ]);
  if (!defs.length) return <EmptyState title="Bạn chưa được giao báo cáo nào" description="Báo cáo dành cho lễ tân, thu ngân, kế toán, kinh doanh và quản lý." />;
  const groups = [...new Set(defs.map((d) => d.group))];
  const def = defs.find((d) => d.key === sp.key);
  const hotels = props.filter((p) => hasRooms(p.kind));
  const pid = sp.propertyId ?? (def?.needsProperty ? hotels[0]?.id : undefined);
  let result: ReportResult | null = null;
  let error = '';
  if (def) {
    const q = new URLSearchParams(Object.entries({ propertyId: pid, date: sp.date, from: sp.from, to: sp.to, asOf: sp.asOf }).filter(([, v]) => v) as [string, string][]);
    try {
      result = await api<ReportResult>(`/reports/${def.key}?${q}`);
    } catch (e) {
      error = e instanceof ApiError ? (Array.isArray(e.message) ? e.message.join(', ') : e.message) : 'Không chạy được báo cáo';
    }
  }
  const head = result ? await loadPrintHeader(pid) : null;
  const qs = (o: Record<string, string | undefined>) => new URLSearchParams(Object.entries(o).filter(([, v]) => v) as [string, string][]).toString();

  return (
    <div className="space-y-4">
      <div className="print:hidden">
        <PageHeader title="Trung tâm báo cáo" description="Chọn báo cáo, đặt cơ sở và ngày, rồi in (lưu PDF) hoặc tải Excel. Mỗi người chỉ thấy báo cáo theo quyền của mình." actionsFrom="sm" actions={<Link href={`/reports/schedules${def ? `?${qs({ key: def.key, propertyId: pid })}` : ''}`} className={buttonVariants({ variant: 'outline', className: 'h-11' })}>Gửi định kỳ qua email</Link>} />
        <Link href={`/reports/schedules${def ? `?${qs({ key: def.key, propertyId: pid })}` : ''}`} className={cn(ui.link, '-ml-2 sm:hidden')}>Gửi định kỳ qua email</Link>
      </div>
      <div className="grid gap-4 lg:grid-cols-[16rem_1fr] print:block">
        <nav className="space-y-4 print:hidden" aria-label="Danh mục báo cáo">
          {groups.map((g) => (
            <div key={g}>
              <h2 className="mb-1 text-xs font-medium text-muted-foreground">{g}</h2>
              <ul className="space-y-0.5">
                {defs.filter((d) => d.group === g).map((d) => (
                  <li key={d.key}>
                    <Link href={`/reports?${qs({ key: d.key, propertyId: d.needsProperty ? pid ?? hotels[0]?.id : sp.propertyId })}`} aria-current={d.key === def?.key ? 'page' : undefined} className={cn('block rounded-md px-3 py-2 text-sm', d.key === def?.key ? 'bg-primary text-primary-foreground' : 'hover:bg-muted')}>{d.title}</Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </nav>

        <section className="min-w-0 space-y-3">
          {!def ? (
            <div className="space-y-4">
              {mail && (
                <div className="flex flex-wrap items-center gap-3 rounded-xl border bg-card p-4">
                  <div className="min-w-0 flex-1">
                    <h2 className="font-medium">Email báo cáo nhanh mỗi sáng</h2>
                    <p className="text-sm text-muted-foreground">
                      {mail.configured && mail.recipients
                        ? `Tự gửi lúc ${mail.hour} giờ cho ${mail.recipients} người nhận: số liệu ngày hôm trước của mọi cơ sở, kèm file Excel.`
                        : <>Chưa bật. Nhờ quản trị hệ thống bật gửi email và khai danh sách người nhận trong cấu hình máy chủ.<AdminCode>SMTP_URL, REPORT_EMAIL_TO (các email cách nhau dấu phẩy)</AdminCode></>}
                    </p>
                  </div>
                  {mail.configured && mail.recipients > 0 && <EmailFlashButton />}
                </div>
              )}
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {defs.map((d) => (
                  <Link key={d.key} href={`/reports?${qs({ key: d.key, propertyId: d.needsProperty ? hotels[0]?.id : undefined })}`} className="space-y-1 rounded-xl border bg-card p-4 hover:border-primary">
                    <span className="text-xs text-muted-foreground">{d.group}</span>
                    <h3 className="font-medium">{d.title}</h3>
                    <p className="text-sm text-muted-foreground">{d.description}</p>
                  </Link>
                ))}
              </div>
            </div>
          ) : (
            <>
              <form className="flex flex-wrap items-end gap-3 rounded-xl border bg-card p-4 print:hidden">
                <input type="hidden" name="key" value={def.key} />
                <PropertyGate name="propertyId"><label className="text-xs text-muted-foreground">Cơ sở
                  <select name="propertyId" defaultValue={pid ?? ''} className={cn(ui.input, 'w-56')}>
                    {!def.needsProperty && <option value="">Toàn công ty</option>}
                    {hotels.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                </label></PropertyGate>
                {def.params.includes('date') && <label className="w-36 text-xs text-muted-foreground">Ngày<DateInput name="date" defaultValue={result?.params.date ?? sp.date} className={ui.input} /></label>}
                {def.params.includes('asOf') && <label className="w-36 text-xs text-muted-foreground">Tính đến ngày<DateInput name="asOf" defaultValue={result?.params.date ?? sp.asOf} className={ui.input} /></label>}
                {def.params.includes('range') && (
                  <>
                    <label className="w-36 text-xs text-muted-foreground">Từ ngày<DateInput name="from" defaultValue={result?.params.from ?? sp.from} className={ui.input} /></label>
                    <label className="w-36 text-xs text-muted-foreground">Đến ngày<DateInput name="to" defaultValue={result?.params.to ?? sp.to} className={ui.input} /></label>
                  </>
                )}
                <button className={ui.primary}>Xem báo cáo</button>
                {result && (
                  <span className="ml-auto flex gap-2">
                    <PrintButton />
                    <a className={buttonVariants({ variant: 'outline' })} href={`/reports/xlsx?${qs({ key: def.key, propertyId: pid, date: result.params.date, asOf: def.params.includes('asOf') ? result.params.date : undefined, from: result.params.from, to: result.params.to })}`}><FileSpreadsheet /> Tải Excel</a>
                  </span>
                )}
              </form>
              <p className="text-sm text-muted-foreground print:hidden">{def.description}</p>
              {error && <Alert variant="destructive">{error}</Alert>}
              {result && (
                <article className={cn('space-y-2', result.columns.length > 8 && 'lc-print-landscape')}>
                  <div className="hidden print:block">{head && <PrintLetterhead data={head} propertyId={pid} />}</div>
                  <header className="print:text-center">
                    <h1 className="font-display text-xl font-semibold print:font-sans print:text-lg print:font-bold print:uppercase">{result.title}</h1>
                    {result.subtitle && <p className="text-sm text-muted-foreground">{result.subtitle}</p>}
                  </header>
                  {result.rows.length === 0 ? <EmptyState title="Không có dữ liệu trong kỳ này" /> : (
                    <div className="overflow-x-auto rounded-xl border bg-card print:overflow-visible print:rounded-none print:border-0">
                      <table className="w-full text-sm print:text-xs">
                        <thead className="bg-muted text-left text-xs text-muted-foreground">
                          <tr>{result.columns.map((c) => <th key={c.key} className={cn('whitespace-nowrap px-3 py-2 font-medium', num(c.type) && 'text-right')}>{c.label}</th>)}</tr>
                        </thead>
                        <tbody>
                          {result.rows.map((r, i) => (
                            <tr key={i} className="border-t">
                              {result!.columns.map((c, ci) => <td key={c.key} className={cn('px-3 py-1.5', ci === 0 && 'whitespace-nowrap', num(c.type) && 'whitespace-nowrap text-right tabular-nums', c.type === 'date' && 'whitespace-nowrap tabular-nums', !c.type && String(r[c.key] ?? '').length > 24 && 'min-w-[14rem]')}>{fmt(r[c.key], c.type)}</td>)}
                            </tr>
                          ))}
                        </tbody>
                        {result.totals && (
                          <tfoot className="border-t-2 font-medium">
                            <tr>{result.columns.map((c, i) => <td key={c.key} className={cn('px-3 py-2', num(c.type) && 'text-right tabular-nums')}>{result!.totals![c.key] !== undefined ? fmt(result!.totals![c.key], c.type) : i === 0 ? 'Tổng cộng' : ''}</td>)}</tr>
                          </tfoot>
                        )}
                      </table>
                    </div>
                  )}
                  <div className="hidden print:block"><SignatureBlock roles={['Người lập', 'Kế toán trưởng', 'Giám đốc']} /></div>
                  <p className="hidden text-2xs text-muted-foreground print:block">In lúc {fmtDateTime(new Date())}{head ? ` · ${head.company.name}` : ''}</p>
                </article>
              )}
            </>
          )}
        </section>
      </div>
    </div>
  );
}
