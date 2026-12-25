import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { MergedTabs } from '@/components/pms/merged-tabs';
import { ExportButtons } from '@/components/pms/export-buttons';
import { DateInput } from '@/components/pms/date-input';
import { hasPermAt } from '@/lib/perm';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { fmtDate, fmtDateTime } from '@lc/shared';
import { AdvisoryActions, AdvisoryForm } from './bi-client';
import { LossDetail, LossTotals } from './report-view';
import { reportQuery, type Advisory, type FmEvent, type LossReport } from './types';
import { PrintPreviewButton } from '@/components/pms/print-preview';

/** Phase 120: bản tin bão / dừng tàu, bay / mất điện có nguồn chính thức, và báo cáo thiệt hại gián đoạn kinh doanh gửi bảo hiểm */
export default async function BusinessInterruptionPage(
  props0: { searchParams: Promise<{ property?: string; ev?: string; from?: string; to?: string }> }
) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => hasPermAt(me, 'BI.DISRUPTION', p.id) || hasPermAt(me, 'BI.LOSS.REPORT', p.id));
  if (!mine.length) return <EmptyState title="Chỉ lễ tân, quản lý, kế toán dùng được trang này" />;
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0].id;
  const today = new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
  const canRecord = hasPermAt(me, 'BI.DISRUPTION', pid);
  const canVerify = hasPermAt(me, 'BI.DISRUPTION.VERIFY', pid);
  const canReport = hasPermAt(me, 'BI.LOSS.REPORT', pid);
  const list = await api<{ advisories: Advisory[]; events: FmEvent[] }>(`/properties/${pid}/disruptions`);
  const q = reportQuery(searchParams, today);
  const report = canReport ? await api<LossReport>(`/properties/${pid}/business-interruption?${q.qs}`).catch(() => null) : null;
  const evOpts = list.events.map((e) => ({ id: e.id, title: `${e.title} (${fmtDate(e.startDate)}–${fmtDate(e.endDate)})` }));
  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader title="Gián đoạn kinh doanh" description="Ghi lại bản tin bão, dừng tàu / chuyến bay, mất điện lưới từ nguồn chính thức (cơ quan phát, số hiệu, giờ). Quản lý khác người ghi xác minh rồi gắn vào sự kiện bất khả kháng. Báo cáo thiệt hại tự gom phí được miễn, doanh thu phòng mất, giảm giá gia hạn, cọc giữ và chi phí điện / nước / dầu tăng, tách phần đã có chứng cứ để gửi bảo hiểm." />
      <MergedTabs me={me} group="disruption" active="/business-interruption" />
      <FilterForm className="flex items-center gap-2 text-sm">
        <PropertyGate name="property"><select name="property" aria-label="Cơ sở" defaultValue={pid} className={cn(ui.input, 'w-56')}>{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></PropertyGate>
      </FilterForm>

      <section className="space-y-2">
        <h2 className="font-medium">Bản tin</h2>
        {list.advisories.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có bản tin nào ở cơ sở này.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground"><tr><th className="py-1">Bản tin</th><th>Nguồn</th><th>Thời gian</th><th>Sự kiện</th><th>Ghi / xác minh</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
              <tbody>
                {list.advisories.map((a) => (
                  <tr key={a.id} className={cn('border-t border-border align-top', a.voidedAt && 'text-muted-foreground line-through')}>
                    <td className="py-1">{a.title}<span className="block text-xs text-muted-foreground">{a.kindLabel}{a.level && ` · ${a.level}`}</span></td>
                    <td className="text-xs">{a.source}<span className="block">{a.reference}</span></td>
                    <td className="text-xs tabular-nums">{fmtDateTime(a.startsAt)}{a.endsAt && <span className="block">đến {fmtDateTime(a.endsAt)}</span>}{a.outageHours !== null && <span className="block">{a.outageHours} giờ mất điện</span>}</td>
                    <td className="text-xs">{a.forceMajeureTitle ?? '—'}</td>
                    <td className="text-xs">{a.recordedBy}<span className="block">{a.verifiedAt ? `Đã xác minh: ${a.verifiedBy}` : a.voidedAt ? `Đã huỷ: ${a.voidReason ?? ''}` : 'Chờ xác minh'}</span></td>
                    <td><AdvisoryActions a={a} events={evOpts} canRecord={canRecord} canVerify={canVerify} me={me.username} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {canRecord && (
        <section className="space-y-2">
          <h2 className="font-medium">Ghi bản tin mới</h2>
          <AdvisoryForm pid={pid} events={evOpts} today={today} />
        </section>
      )}

      {canReport && (
        <section className="space-y-3">
          <h2 className="font-medium">Báo cáo thiệt hại</h2>
          <form className="flex flex-wrap items-end gap-2 text-sm">
            <input type="hidden" name="property" value={pid} />
            <label className="block text-xs text-muted-foreground">Theo sự kiện<select name="ev" defaultValue={q.eventId ?? ''} className={cn(ui.input, 'w-72')}><option value="">(theo khoảng ngày)</option>{evOpts.map((e) => <option key={e.id} value={e.id}>{e.title}</option>)}</select></label>
            <label className="block text-xs text-muted-foreground">Từ ngày<DateInput name="from" defaultValue={q.from ?? report?.from} className={cn(ui.input, 'w-40')} /></label>
            <label className="block text-xs text-muted-foreground">Đến ngày<DateInput name="to" defaultValue={q.to ?? report?.to} className={cn(ui.input, 'w-40')} /></label>
            <button className={ui.ghost}>Xem báo cáo</button>
          </form>
          {!report ? <p className="text-sm text-destructive">Không lập được báo cáo cho khoảng này (tối đa 92 ngày).</p> : (
            <>
              <p className="text-sm text-muted-foreground">{fmtDate(report.from)} – {fmtDate(report.to)} ({report.days} ngày){report.unverifiedAdvisories > 0 && ` · ${report.unverifiedAdvisories} bản tin chưa xác minh`}</p>
              <div className="flex flex-wrap items-center gap-2">
                <ExportButtons href={`/business-interruption/export?property=${pid}&${q.qs}`} csv />
                <PrintPreviewButton className={ui.ghost} doc={{ title: 'Báo cáo gián đoạn kinh doanh', href: `/business-interruption/print?p=${pid}&${q.eventId ? `ev=${q.eventId}` : `from=${q.from}&to=${q.to}`}` }}>In báo cáo</PrintPreviewButton>
              </div>
              <LossTotals r={report} />
              <LossDetail r={report} />
            </>
          )}
        </section>
      )}
    </div>
  );
}
