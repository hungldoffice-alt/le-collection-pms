import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import Link from 'next/link';
import { fmtDate, fmtDateTime } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { hasPermAt } from '@/lib/perm';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { AddendumForm, DetachFile, DraftForm, NewIncident, UploadFile, VerifySeal, type DraftView } from './client';

type Row = { id: string; code: string; occurredAt: string; zoneLabel: string; categoryLabel: string; severity: string; severityLabel: string; status: 'DRAFT' | 'SUBMITTED'; reportedBy: string; submittedAt: string | null; addenda: number; mine: boolean };
type List = { canRead: boolean; cctvOverwriteDays: number; rows: Row[] };
type Detail = Omit<DraftView, 'cctv'> & Omit<Row, 'addenda'> & {
  propertyId: string; reservation: { code: string; checkIn: string; checkOut: string } | null; reservationId: string | null;
  cctv: { camera: string; from: string; to: string; note: string | null; preserveBy: string }[]; cctvExported: boolean;
  attachments: { mediaId: string; sha256: string; label: string | null }[]; sealHash: string | null; submittedBy: string | null;
  addenda: { id: string; kind: string; kindLabel: string; body: string; mediaId: string | null; sha256: string | null; createdBy: string; createdAt: string }[];
  canEdit: boolean; canAddendum: boolean; canRead: boolean;
};

const REPORT = ['FRONT_OFFICE', 'HOUSEKEEPING', 'SPA', 'FNB', 'MANAGER'];
const ROLE_AT = (me: Me, pid: string, roles: string[]) => me.roles.some((r) => (r.propertyId === null || r.propertyId === pid) && (roles.includes(r.role) || r.role === 'ADMIN'));
const SEV = { MINOR: 'secondary', MODERATE: 'info', SERIOUS: 'warning', CRITICAL: 'destructive' } as const;
const vnToday = () => new Date(Date.now() + 7 * 3600_000).toISOString().slice(0, 10);
const yesNo = (v: boolean | null) => (v === null ? 'Chưa ghi' : v ? 'Có' : 'Không');

/**
 * Phase 133: hồ sơ sự cố khách (trượt ngã, chấn thương, ngộ độc, mất cắp…) để bảo vệ trách nhiệm pháp lý.
 * Nhân viên lập nháp ngay tại chỗ; nộp thì niêm phong (dấu SHA-256), không sửa được, chỉ bổ sung phụ lục.
 * Toàn văn chỉ quản lý cơ sở, pháp chế, quản trị hệ thống xem; mỗi lần xem, mở tệp đều ghi nhật ký.
 */
export default async function LiabilityPage(props0: { searchParams: Promise<{ property?: string; id?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => ROLE_AT(me, p.id, REPORT) || hasPermAt(me, 'SEC.LIABILITY.READ', p.id));
  if (!mine.length) return <EmptyState title="Cần quyền lễ tân, buồng phòng, nhà hàng, spa hoặc quản lý" />;
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0].id;
  const canReport = ROLE_AT(me, pid, REPORT);
  let list: List;
  let detail: Detail | null = null;
  let detailErr: string | null = null;
  try {
    list = await api<List>(`/properties/${pid}/liability-incidents`);
  } catch (e) {
    return <Alert variant="destructive">{e instanceof ApiError ? e.message : 'Không tải được hồ sơ sự cố.'}</Alert>;
  }
  const id = /^[0-9a-f-]{36}$/i.test(searchParams.id ?? '') ? searchParams.id! : null;
  if (id) {
    try {
      detail = await api<Detail>(`/liability-incidents/${id}`);
    } catch (e) {
      detailErr = e instanceof ApiError ? e.message : 'Không mở được hồ sơ.';
    }
  }
  const summary = id ? list.rows.find((r) => r.id === id) : undefined;
  const sealedPreserve = detail?.cctv.filter((c) => c.preserveBy >= vnToday() && !detail?.cctvExported) ?? [];

  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader
        title="Hồ sơ sự cố khách"
        description="Lập ngay khi có sự cố với khách: diễn biến, sơ cứu, nhân chứng, camera, ảnh. Nộp xong hồ sơ được niêm phong, không ai sửa được; thông tin mới ghi bằng phụ lục. Toàn văn chỉ quản lý cơ sở, pháp chế, quản trị hệ thống xem được, mỗi lần xem đều ghi lại."
        actions={canReport ? <NewIncident propertyId={pid} /> : undefined}
      />
      {mine.length > 1 && (
        <FilterForm className="flex items-center gap-2 text-sm">
          <PropertyGate name="property"><select name="property" aria-label="Cơ sở" defaultValue={pid} className={cn(ui.input, 'w-56')}>{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></PropertyGate>
        </FilterForm>
      )}

      {id && detailErr && (
        <Alert variant={summary?.status === 'SUBMITTED' ? 'info' : 'destructive'}>
          {summary?.status === 'SUBMITTED' ? `Hồ sơ ${summary.code} đã nộp và niêm phong lúc ${summary.submittedAt ? fmtDateTime(summary.submittedAt) : ''}. Toàn văn chỉ quản lý cơ sở, pháp chế, quản trị hệ thống xem được.` : detailErr}
        </Alert>
      )}

      {detail && (
        <section className="space-y-4 rounded-xl border border-border p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">{detail.code} · {detail.categoryLabel} · {detail.zoneLabel}</h2>
            <div className="flex items-center gap-2">
              <Badge variant={SEV[detail.severity as keyof typeof SEV] ?? 'secondary'}>{detail.severityLabel}</Badge>
              {detail.status === 'DRAFT' ? <Badge variant="outline">Nháp</Badge> : <Badge variant="success">Đã niêm phong</Badge>}
              <Link className={ui.ghost} href={`/liability?property=${pid}`}>Đóng</Link>
            </div>
          </div>

          {detail.status === 'DRAFT' && detail.canEdit ? (
            <>
              <DraftForm d={detail} overwriteDays={list.cctvOverwriteDays} />
              <div className="space-y-2 border-t border-border pt-3">
                <h3 className="text-sm font-semibold">Ảnh, tài liệu ({detail.attachments.length})</h3>
                <ul className="space-y-1 text-sm">
                  {detail.attachments.map((a) => (
                    <li key={a.mediaId} className="flex flex-wrap items-center gap-2">
                      <a className="underline underline-offset-4" href={`/liability/file?id=${detail!.id}&mid=${a.mediaId}`} target="_blank" rel="noreferrer">{a.label ?? 'Tệp đính kèm'}</a>
                      <span className="font-mono text-xs text-muted-foreground">{a.sha256.slice(0, 12)}</span>
                      <DetachFile id={detail!.id} mediaId={a.mediaId} />
                    </li>
                  ))}
                </ul>
                <UploadFile id={detail.id} sealed={false} />
              </div>
            </>
          ) : (
            <div className="space-y-4 text-sm">
              <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
                <div><dt className="text-xs text-muted-foreground">Thời điểm</dt><dd>{fmtDateTime(detail.occurredAt)}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Vị trí</dt><dd>{detail.zoneLabel}{detail.zoneDetail ? `: ${detail.zoneDetail}` : ''}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Người bị ảnh hưởng</dt><dd>{detail.personName}{detail.reservation ? ` · đặt phòng ${detail.reservation.code} (${fmtDate(detail.reservation.checkIn)} – ${fmtDate(detail.reservation.checkOut)})` : ''}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Người lập, nộp</dt><dd>{detail.reportedBy}{detail.submittedAt ? ` · nộp ${fmtDateTime(detail.submittedAt)}` : ''}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Sơ cứu</dt><dd>{yesNo(detail.firstAidGiven)}{detail.firstAidDetail ? `: ${detail.firstAidDetail}` : ''}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Chuyển y tế</dt><dd>{yesNo(detail.medicalReferral)}{detail.hospitalName ? `: ${detail.hospitalName}` : ''}{detail.ambulanceCalled ? ' · đã gọi 115' : ''}</dd></div>
                <div><dt className="text-xs text-muted-foreground">Công an</dt><dd>{detail.policeNotified ? `Đã báo${detail.policeRef ? `: ${detail.policeRef}` : ''}` : 'Không báo'}</dd></div>
              </dl>
              <div><h3 className="text-xs text-muted-foreground">Diễn biến</h3><p className="whitespace-pre-wrap">{detail.description}</p></div>
              <div>
                <h3 className="text-xs text-muted-foreground">Nhân chứng</h3>
                {detail.witnesses.length === 0 ? <p>Không có</p> : <ul className="space-y-1">{detail.witnesses.map((w, i) => <li key={i}><b>{w.name}</b>{w.contact ? ` (${w.contact})` : ''}: {w.statement}</li>)}</ul>}
              </div>
              <div>
                <h3 className="text-xs text-muted-foreground">Camera</h3>
                {detail.cctv.length === 0 ? <p>{detail.noCctvReason ?? 'Không có'}</p> : (
                  <ul className="space-y-1">{detail.cctv.map((c, i) => <li key={i}>{c.camera}: {fmtDateTime(c.from)} – {fmtDateTime(c.to)}{c.note ? ` · ${c.note}` : ''} <span className="text-xs text-muted-foreground">· trích xuất trước {fmtDate(c.preserveBy)}</span></li>)}</ul>
                )}
                {sealedPreserve.length > 0 && <p className="text-xs text-warning">Chưa ghi phụ lục "Đã trích xuất camera": trích xuất trước khi đầu ghi ghi đè.</p>}
              </div>
              <div>
                <h3 className="text-xs text-muted-foreground">Ảnh, tài liệu</h3>
                {detail.attachments.length === 0 ? <p>Không có</p> : (
                  <ul className="space-y-1">{detail.attachments.map((a) => <li key={a.mediaId}><a className="underline underline-offset-4" href={`/liability/file?id=${detail!.id}&mid=${a.mediaId}`} target="_blank" rel="noreferrer">{a.label ?? 'Tệp đính kèm'}</a> <span className="font-mono text-xs text-muted-foreground">{a.sha256.slice(0, 12)}</span></li>)}</ul>
                )}
              </div>
              {detail.sealHash && <p className="text-xs text-muted-foreground">Dấu niêm phong <span className="font-mono">{detail.sealHash}</span></p>}
              {detail.canRead && <VerifySeal id={detail.id} />}

              <div className="space-y-2 border-t border-border pt-3">
                <h3 className="font-semibold">Phụ lục ({detail.addenda.length})</h3>
                {detail.addenda.length > 0 && (
                  <ol className="space-y-2">
                    {detail.addenda.map((a) => (
                      <li key={a.id} className="rounded-md bg-muted/50 p-2">
                        <div className="text-xs text-muted-foreground">{a.kindLabel} · {a.createdBy} · {fmtDateTime(a.createdAt)}</div>
                        <p className="whitespace-pre-wrap">{a.body}</p>
                        {a.mediaId && <a className="text-xs underline underline-offset-4" href={`/liability/file?id=${detail!.id}&mid=${a.mediaId}`} target="_blank" rel="noreferrer">Mở tệp</a>}
                      </li>
                    ))}
                  </ol>
                )}
                {detail.canAddendum && (
                  <>
                    <AddendumForm id={detail.id} />
                    <UploadFile id={detail.id} sealed />
                  </>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      <section className="space-y-2">
        <h2 className="font-semibold">Danh sách hồ sơ</h2>
        {!list.canRead && <p className="text-xs text-muted-foreground">Bạn thấy nháp của mình và tóm tắt hồ sơ đã nộp; toàn văn chỉ quản lý cơ sở, pháp chế, quản trị hệ thống xem được.</p>}
        {list.rows.length === 0 ? <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Chưa có hồ sơ sự cố nào.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Mã</th><th>Thời điểm</th><th>Sự cố</th><th>Mức độ</th><th>Người lập</th><th>Trạng thái</th></tr></thead>
              <tbody>
                {list.rows.map((r) => (
                  <tr key={r.id} className={cn('border-t border-border', r.id === id && 'bg-muted/50')}>
                    <td className="py-1.5">{r.status === 'DRAFT' || list.canRead ? <Link className="font-medium underline underline-offset-4" href={`/liability?property=${pid}&id=${r.id}`}>{r.code}</Link> : <span className="font-medium">{r.code}</span>}</td>
                    <td className="tabular-nums">{fmtDateTime(r.occurredAt)}</td>
                    <td>{r.categoryLabel}<span className="block text-xs text-muted-foreground">{r.zoneLabel}</span></td>
                    <td><Badge variant={SEV[r.severity as keyof typeof SEV] ?? 'secondary'}>{r.severityLabel}</Badge></td>
                    <td className="text-xs">{r.reportedBy}</td>
                    <td>{r.status === 'DRAFT' ? <Badge variant="outline">Nháp</Badge> : <Badge variant="success">Niêm phong</Badge>}{r.addenda > 0 && <span className="block text-xs text-muted-foreground">{r.addenda} phụ lục</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
