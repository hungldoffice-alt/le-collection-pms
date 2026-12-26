import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import { fmtDate, SPA_TIP_METHOD_LABEL, type SpaTipMethod } from '@lc/shared';
import { vnd, type Me, type Property } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { hasPermAt } from '@/lib/perm';
import { ui } from '@/lib/ui';
import { DateInput } from '@/components/pms/date-input';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { ExportButtons } from '@/components/pms/export-buttons';
import { Alert } from '@/components/ui/alert';
import { defaultRange, ISO, payable, type Statement } from './types';
import { PrintPreviewButton } from '@/components/pms/print-preview';

/**
 * Phase 125: bảng kê từng lịch của kỹ thuật viên spa trong kỳ: hoa hồng đã ghi nhận và tip khách đưa.
 * Không có tên khách. Lịch thu tại spa chưa thu đủ tiền thì chưa có hoa hồng (ghi "chờ thu").
 */
export default async function SpaStatementPage(
  props0: { searchParams: Promise<{ property?: string; from?: string; to?: string; therapistId?: string }> }
) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const spas = props.filter((p) => p.kind === 'SPA' && hasPermAt(me, 'SPA.COMMISSION', p.id));
  if (!spas.length) return <EmptyState title="Cần quyền xem hoa hồng spa (quản lý, kế toán)" />;
  const pid = spas.find((p) => p.id === searchParams.property)?.id ?? spas[0].id;
  const def = defaultRange();
  const from = searchParams.from && ISO.test(searchParams.from) ? searchParams.from : def.from;
  const to = searchParams.to && ISO.test(searchParams.to) ? searchParams.to : def.to;
  const tid = searchParams.therapistId && /^[0-9a-f-]{36}$/i.test(searchParams.therapistId) ? searchParams.therapistId : '';
  const q = new URLSearchParams({ property: pid, from, to, ...(tid ? { therapistId: tid } : {}) });
  let st: Statement;
  let therapists: { id: string; name: string }[] = [];
  try {
    [st, therapists] = await Promise.all([
      api<Statement>(`/properties/${pid}/spa/therapist-statement?from=${from}&to=${to}${tid ? `&therapistId=${tid}` : ''}`),
      api<{ therapists: { id: string; name: string }[] }>(`/properties/${pid}/spa/catalog`).then((c) => c.therapists).catch(() => [] as { id: string; name: string }[]),
    ]);
  } catch (e) {
    return <Alert variant="destructive">{e instanceof ApiError ? e.message : 'Không tải được bảng kê.'}</Alert>;
  }

  return (
    <div className="max-w-6xl space-y-5">
      <PageHeader title="Bảng kê hoa hồng spa" description="Từng lịch đã hoàn tất của mỗi kỹ thuật viên: giá khách trả, hoa hồng đã ghi nhận và tip khách đưa. Tip là tiền của kỹ thuật viên, không phải doanh thu spa và không vào folio." />
      <FilterForm className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-[repeat(4,minmax(0,1fr))_auto]">
        <PropertyGate name="property"><select name="property" aria-label="Cơ sở" defaultValue={pid} className={ui.input}>
          {spas.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select></PropertyGate>
        <DateInput name="from" aria-label="Từ ngày" defaultValue={from} className={ui.input} />
        <DateInput name="to" aria-label="Đến ngày" defaultValue={to} className={ui.input} />
        <select name="therapistId" aria-label="Kỹ thuật viên" defaultValue={tid} className={ui.input}>
          <option value="">Mọi kỹ thuật viên</option>
          {therapists.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
        </select>
      </FilterForm>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border p-4 text-sm">
        <span>{fmtDate(from)} – {fmtDate(to)} · {st.totals.count} lịch · hoa hồng <b>{vnd(st.totals.commission)} ₫</b> · tip <b>{vnd(st.totals.tips)} ₫</b> · phải trả <b>{vnd(st.totals.payable)} ₫</b></span>
        <span className="flex flex-wrap gap-2">
          <ExportButtons href={`/spa/statement/export?${q}`} />
          <PrintPreviewButton className={ui.ghost} doc={{ title: 'Bảng kê spa', href: `/spa/statement/print?${q}` }}>In bảng kê</PrintPreviewButton>
        </span>
      </div>

      {st.therapists.length === 0 ? <EmptyState title="Không có lịch hoàn tất trong kỳ" /> : st.therapists.map((t) => (
        <section key={t.therapistId} className="space-y-2">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold">{t.therapist}</h2>
            <span className="text-sm text-muted-foreground">
              {t.count} lịch{t.requested ? ` · ${t.requested} khách yêu cầu` : ''}{t.waiting ? ` · ${t.waiting} chờ thu tiền` : ''} · hoa hồng {vnd(t.commission)} ₫ · tip {vnd(t.tips)} ₫
              {Object.entries(t.tipsByMethod).map(([m, v]) => ` (${SPA_TIP_METHOD_LABEL[m as SpaTipMethod]}: ${vnd(v!)} ₫)`).join('')} · <b className="text-foreground">phải trả {vnd(payable(t))} ₫</b>
            </span>
          </div>
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr><th className="py-1">Ngày</th><th>Giờ</th><th>Dịch vụ</th><th className="text-right">Giá khách trả</th><th className="text-right">Tỷ lệ</th><th className="text-right">Hoa hồng</th><th className="text-right">Tip</th><th>Ghi chú</th></tr>
            </thead>
            <tbody>
              {t.lines.map((l) => (
                <tr key={l.id} className="border-t border-border">
                  <td className="py-1 tabular-nums">{fmtDate(l.date)}</td>
                  <td className="tabular-nums">{l.start}–{l.end}</td>
                  <td>{l.service}</td>
                  <td className="text-right tabular-nums">{vnd(l.price)}</td>
                  <td className="text-right tabular-nums">{l.commissionBp === null ? '' : `${l.commissionBp / 100}%`}</td>
                  <td className="text-right tabular-nums">{l.commission === null ? <span className="text-warning">chờ thu</span> : vnd(l.commission)}</td>
                  <td className="text-right tabular-nums">{l.tip === '0' ? '' : vnd(l.tip)}</td>
                  <td className="text-muted-foreground">{[l.couple && 'Đôi', l.requested && 'Khách yêu cầu', l.tipMethod && l.tip !== '0' && SPA_TIP_METHOD_LABEL[l.tipMethod]].filter(Boolean).join(' · ')}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        </section>
      ))}
    </div>
  );
}
