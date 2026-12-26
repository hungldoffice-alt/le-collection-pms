import { fmtDate, fmtDateTime, QA_ZONE_LABEL, type QaZone } from '@lc/shared';
import Link from 'next/link';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { hasPermAt } from '@/lib/perm';
import { cn } from '@/lib/utils';
import { AuditScoring } from '../qa-client';
import { ui } from '@/lib/ui';

type Detail = {
  id: string; propertyId: string; auditDate: string; auditor: string; status: 'DRAFT' | 'SUBMITTED'; score: number | null; zoneScores: { zone: string; score: number | null; weight: number }[]; note: string | null; submittedAt: string | null;
  template: { code: string; name: string; version: number }; threshold: number;
  items: { id: string; code: string; zone: string; label: string; weight: number; photoRequired: boolean; score: number | null; notApplicable: boolean; note: string | null; photoId: string | null; capaId: string | null }[];
  capas: { id: string; title: string; zone: string; score: number; severity: string; dueDate: string; status: string }[];
};
const zone = (z: string) => QA_ZONE_LABEL[z as QaZone] ?? z;

/** Phase 119: một lượt kiểm định: chấm điểm (nháp) hoặc xem kết quả đã nộp */
export default async function QaAuditPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const [me, a, properties] = await Promise.all([api<Me>('/auth/me'), api<Detail>(`/qa/audits/${params.id}`).catch(() => null), api<Property[]>('/properties')]);
  if (!a) return <EmptyState heading title="Không tìm thấy lượt kiểm định" description="Lượt kiểm có thể đã bị xoá, hoặc bạn chưa được giao xem lượt kiểm của cơ sở này." action={<a href="/qa" className={ui.ghost}>Về danh sách kiểm định</a>} />;
  const canEdit = a.status === 'DRAFT' && hasPermAt(me, 'QA.AUDIT', a.propertyId);
  return (
    <div className="max-w-5xl space-y-4">
      <Link href={`/qa?property=${a.propertyId}`} className={`${ui.link} -ml-2`}>‹ Kiểm định chất lượng</Link>
      <PageHeader title={`Lượt kiểm ${fmtDate(a.auditDate)}`} description={`${a.template.name} (${a.template.code} v${a.template.version}) · ${properties.find((p) => p.id === a.propertyId)?.name ?? a.propertyId} · người kiểm ${a.auditor}${a.submittedAt ? ` · nộp ${fmtDateTime(a.submittedAt)}` : ' · nháp'}`} />
      {a.status === 'SUBMITTED' ? (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div className="rounded-xl border bg-card p-3"><div className="text-xs text-muted-foreground">Điểm chung</div><div className={cn('text-2xl font-semibold tabular-nums', a.score !== null && a.score < a.threshold && 'text-destructive')}>{a.score}</div></div>
            {a.zoneScores.filter((z) => z.score !== null).map((z) => <div key={z.zone} className="rounded-xl border bg-card p-3"><div className="text-xs text-muted-foreground">{zone(z.zone)}</div><div className={cn('text-xl font-semibold tabular-nums', (z.score ?? 100) < a.threshold && 'text-destructive')}>{z.score}</div></div>)}
          </div>
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground"><tr><th className="px-2 py-1.5 text-left">Tiêu chí</th><th className="px-2 py-1.5 text-left">Khu</th><th className="px-2 py-1.5 text-right">Trọng số</th><th className="px-2 py-1.5 text-right">Điểm</th><th className="px-2 py-1.5 text-left">Phát hiện</th></tr></thead>
              <tbody>
                {a.items.map((i) => (
                  <tr key={i.id} className="border-t border-border">
                    <td className="px-2 py-1">{i.code} {i.label}</td>
                    <td className="px-2 py-1 text-muted-foreground">{zone(i.zone)}</td>
                    <td className="px-2 py-1 text-right tabular-nums">{i.weight}</td>
                    <td className={cn('px-2 py-1 text-right tabular-nums', i.score !== null && i.score < a.threshold && 'font-medium text-destructive')}>{i.notApplicable ? 'K/A' : i.score}</td>
                    <td className="px-2 py-1 text-xs">{i.note}{i.photoId && <> · <a className="underline" href={`/media/file/${encodeURIComponent(a.propertyId)}/${i.photoId}`} target="_blank" rel="noreferrer">ảnh</a></>}{i.capaId && <span className="text-warning"> · có phiếu khắc phục</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {a.capas.length > 0 && <p className="text-sm">{a.capas.length} phiếu khắc phục: <Link className="underline" href={`/qa?property=${a.propertyId}`}>xem và xử lý</Link></p>}
        </>
      ) : canEdit ? (
        <AuditScoring id={a.id} pid={a.propertyId} threshold={a.threshold} items={a.items.map((i) => ({ ...i, zoneLabel: zone(i.zone) }))} />
      ) : (
        <p className="text-sm text-muted-foreground">Lượt kiểm đang nháp: chỉ quản lý có quyền kiểm định chấm được.</p>
      )}
    </div>
  );
}
