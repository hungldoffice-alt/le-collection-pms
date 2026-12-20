import { CAPA_SEVERITY_LABEL, CAPA_STATUS_LABEL, fmtDate, QA_ZONE_LABEL, type CapaSeverityCode, type CapaStatusCode, type QaZone } from '@lc/shared';
import Link from 'next/link';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { hasPermAt } from '@/lib/perm';
import { cn } from '@/lib/utils';
import { CapaActions, StartAudit } from './qa-client';

type Overview = { threshold: number; properties: { propertyId: string; name: string; lastAudit: { date: string; score: number | null } | null; avg90: number | null; audits90: number; openCapas: number; overdueCapas: number }[] };
type Tpl = { id: string; code: string; name: string; version: number; isActive: boolean; items: unknown[] };
type AuditRow = { id: string; auditDate: string; auditor: string; status: 'DRAFT' | 'SUBMITTED'; score: number | null; template: string; capas: number };
type CapaRow = { id: string; auditId: string; auditDate: string; zone: string; title: string; finding: string | null; score: number; severity: CapaSeverityCode; dueDate: string; status: CapaStatusCode; overdue: boolean; rootCause: string | null; correctiveAction: string | null; preventiveAction: string | null; evidencePhotoId: string | null; resolvedBy: string | null; verifiedBy: string | null; reopenCount: number; reopenNote: string | null };
type Capas = { summary: { open: number; overdue: number; awaitingVerify: number }; rows: CapaRow[] };

const SEV_TONE: Record<CapaSeverityCode, string> = { CRITICAL: 'text-destructive', MAJOR: 'text-warning', MINOR: 'text-muted-foreground' };
const zone = (z: string) => QA_ZONE_LABEL[z as QaZone] ?? z;

/** Phase 119: kiểm định chất lượng thương hiệu theo khu vực và phiếu khắc phục (CAPA) */
export default async function QaPage(props0: { searchParams: Promise<{ property?: string }> }) {
  const sp = await props0.searchParams;
  const [me, props, ov] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[]), api<Overview>('/qa/overview').catch(() => null)]);
  const mine = props.filter((p) => hasPermAt(me, 'QA.AUDIT', p.id) || hasPermAt(me, 'QA.CAPA', p.id));
  if (!mine.length || !ov) return <EmptyState title="Chỉ quản lý và trưởng bộ phận xem kiểm định chất lượng" />;
  const pid = mine.find((p) => p.id === sp.property)?.id ?? mine[0].id;
  const [audits, capas, tpls] = await Promise.all([
    api<AuditRow[]>(`/properties/${pid}/qa/audits`).catch(() => [] as AuditRow[]),
    api<Capas>(`/properties/${pid}/qa/capas`),
    api<Tpl[]>('/qa/templates').catch(() => [] as Tpl[]),
  ]);
  const canAudit = hasPermAt(me, 'QA.AUDIT', pid);
  const canResolve = hasPermAt(me, 'QA.CAPA', pid);
  const canVerify = hasPermAt(me, 'QA.CAPA.VERIFY', pid);
  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader
        title="Kiểm tra chất lượng, khắc phục"
        description={`Chấm theo bộ tiêu chuẩn thương hiệu chung cho mọi cơ sở (sảnh, phòng khách, cảnh quan, spa, nhà hàng, xưởng giặt), mỗi tiêu chí 0–100 điểm có trọng số và ảnh. Tiêu chí dưới ${ov.threshold} điểm tự thành phiếu khắc phục có hạn (nghiêm trọng 2 ngày, lớn 7 ngày, nhỏ 14 ngày); người khác người khắc phục kiểm lại mới đóng. Điểm kiểm và tỉ lệ khắc phục đúng hạn vào KPI quản lý cơ sở.`}
      />
      <section className="space-y-2">
        <h2 className="font-medium">Toàn chuỗi, 90 ngày qua</h2>
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
          {ov.properties.map((p) => (
            <Link key={p.propertyId} href={`/qa?property=${p.propertyId}`} className={cn('rounded-xl border bg-card p-3 text-sm', p.propertyId === pid && 'border-primary')}>
              <div className="font-medium">{p.name}</div>
              <div className={cn('text-2xl font-semibold tabular-nums', p.avg90 !== null && p.avg90 < ov.threshold && 'text-destructive')}>{p.avg90 ?? '–'}</div>
              <div className="text-xs text-muted-foreground">{p.audits90} lượt · gần nhất {p.lastAudit ? `${fmtDate(p.lastAudit.date)} (${p.lastAudit.score})` : 'chưa có'} · {p.openCapas} phiếu mở{p.overdueCapas ? `, ${p.overdueCapas} quá hạn` : ''}</div>
            </Link>
          ))}
        </div>
      </section>

      <section className="space-y-2 rounded-xl border bg-card p-4">
        <h2 className="font-medium">Phiếu khắc phục · {capas.summary.open} đang mở, {capas.summary.overdue} quá hạn, {capas.summary.awaitingVerify} chờ kiểm lại</h2>
        {capas.rows.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có phiếu nào.</p> : (
          <ul className="divide-y text-sm">
            {capas.rows.map((c) => (
              <li key={c.id} className="space-y-1 py-2">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span><span className={cn('font-medium', SEV_TONE[c.severity])}>{CAPA_SEVERITY_LABEL[c.severity]}</span> · {zone(c.zone)} · {c.title} <span className="text-muted-foreground">({c.score} điểm, <Link className="underline" href={`/qa/${c.auditId}`}>lượt {fmtDate(c.auditDate)}</Link>)</span></span>
                  <span className={cn('text-xs', c.overdue ? 'font-medium text-destructive' : 'text-muted-foreground')}>{CAPA_STATUS_LABEL[c.status]} · hạn {fmtDate(c.dueDate)}{c.overdue ? ' · quá hạn' : ''}</span>
                </div>
                {c.finding && <p className="text-xs text-muted-foreground">Phát hiện: {c.finding}</p>}
                {c.reopenNote && c.status === 'OPEN' && <p className="text-xs text-warning">Trả về lần {c.reopenCount}: {c.reopenNote}</p>}
                {c.rootCause && c.status !== 'OPEN' && <p className="text-xs">Nguyên nhân: {c.rootCause} · Đã sửa: {c.correctiveAction} · Phòng ngừa: {c.preventiveAction}{c.evidencePhotoId && <> · <a className="underline" href={`/media/file/${encodeURIComponent(pid)}/${c.evidencePhotoId}`} target="_blank" rel="noreferrer">ảnh</a></>} <span className="text-muted-foreground">({c.resolvedBy}{c.verifiedBy ? `, kiểm lại ${c.verifiedBy}` : ''})</span></p>}
                <CapaActions pid={pid} capa={{ id: c.id, title: c.title, status: c.status, resolvedBy: c.resolvedBy }} canResolve={canResolve} canVerify={canVerify} me={me.username} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="space-y-2 rounded-xl border bg-card p-4">
        <h2 className="font-medium">Lượt kiểm</h2>
        {canAudit && <StartAudit pid={pid} templates={tpls.filter((t) => t.isActive).map((t) => ({ id: t.id, label: `${t.name} (${t.code} v${t.version}, ${t.items.length} tiêu chí)` }))} />}
        {audits.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có lượt kiểm nào.</p> : (
          <ul className="divide-y text-sm">
            {audits.map((a) => (
              <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5">
                <Link className="underline" href={`/qa/${a.id}`}>{fmtDate(a.auditDate)} · {a.template}</Link>
                <span className="text-muted-foreground">{a.auditor} · {a.status === 'DRAFT' ? 'nháp' : <span className={cn('font-medium', a.score !== null && a.score < ov.threshold ? 'text-destructive' : 'text-foreground')}>{a.score} điểm</span>} · {a.capas} phiếu</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
