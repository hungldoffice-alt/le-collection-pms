import { AddSheet } from '@/components/pms/add-sheet';
import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import { fmtDateTime, INSPECTION_FREQ_LABEL, type InspectionFrequencyCode } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { hasPermAt } from '@/lib/perm';
import { cn } from '@/lib/utils';
import { AckForm, CheckpointAdmin, CheckpointForm, InspectionAlertsLive } from './inspections-client';
import { PrintPreviewButton } from '@/components/pms/print-preview';

type Board = {
  rows: { id: string; code: string; name: string; kindLabel: string; location: string | null; frequency: InspectionFrequencyCode; periodKey: string; periodEnd: string; done: { result: 'OK' | 'ABNORMAL'; checkedAt: string; checkedBy: string } | null; lastCheckedAt: string | null; openAlerts: number }[];
  summary: { total: number; done: number; abnormal: number; openAlerts: number };
  alerts: { id: string; kind: 'MISSED' | 'ABNORMAL'; periodKey: string; message: string; createdAt: string; checkpoint: { code: string; name: string } }[];
};
type Cp = { id: string; code: string; name: string; kindLabel: string; location: string | null; frequency: InspectionFrequencyCode; requiresPhoto: boolean; isActive: boolean };

/** Phase 83: kiểm tra PCCC, máy phát, hồ bơi bằng QR: tình trạng kỳ này, cảnh báo, danh mục điểm */
export default async function InspectionsPage(props0: { searchParams: Promise<{ p?: string; property?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => hasPermAt(me, 'HK.INSPECT', p.id) || hasPermAt(me, 'HK.INSPECT.CONFIG', p.id));
  if (!mine.length) return <EmptyState title="Chỉ buồng phòng, kỹ thuật, lễ tân và quản lý dùng trang kiểm tra an toàn" />;
  const pid = mine.find((p) => p.id === (searchParams.property ?? searchParams.p))?.id ?? mine[0].id;
  const cfg = hasPermAt(me, 'HK.INSPECT.CONFIG', pid);
  const [board, cps] = await Promise.all([api<Board>(`/properties/${pid}/inspections/board`), cfg ? api<Cp[]>(`/properties/${pid}/inspections/checkpoints`) : Promise.resolve([] as Cp[])]);
  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader title="Kiểm tra PCCC, thiết bị" description="Quét tem QR dán tại bình chữa cháy, đầu báo khói, máy phát, hồ bơi bằng điện thoại, chụp ảnh tại chỗ và ghi số đo. Bỏ sót kỳ kiểm tra hoặc kết quả bất thường sẽ báo cho quản lý." />
      <InspectionAlertsLive pid={pid} />
      <FilterForm className="flex flex-wrap items-center gap-2 text-sm">
        <PropertyGate name="property"><select name="property" aria-label="Cơ sở" defaultValue={pid} className="rounded-md border border-border bg-background px-2 py-1">{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></PropertyGate>
        {cfg && <PrintPreviewButton doc={{ title: 'Tem QR kiểm tra', href: `/inspections/labels?p=${pid}` }} className="rounded-md border border-border px-2 py-1">In tem QR</PrintPreviewButton>}
        {cfg && <a href={`/inspections/export?p=${pid}&format=xlsx`} className="rounded-md border border-border px-2 py-1">Tải nhật ký 30 ngày (Excel)</a>}
      </FilterForm>
      <div className="grid gap-3 sm:grid-cols-4">
        {[['Điểm theo dõi', board.summary.total], ['Đã kiểm kỳ này', board.summary.done], ['Bất thường kỳ này', board.summary.abnormal], ['Cảnh báo chưa xử lý', board.summary.openAlerts]].map(([l, v]) => (
          <div key={l} className="rounded-lg border border-border p-3"><div className="text-xs text-muted-foreground">{l}</div><div className="text-xl font-semibold tabular-nums">{v}</div></div>
        ))}
      </div>
      {board.alerts.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-medium">Cảnh báo chưa xử lý</h2>
          <ul className="space-y-2 text-sm">
            {board.alerts.map((a) => (
              <li key={a.id} className={cn('rounded-md border p-3', a.kind === 'ABNORMAL' ? 'border-destructive/40 bg-destructive/5' : 'border-warning/40 bg-warning/5')}>
                <p className="font-medium">{a.kind === 'ABNORMAL' ? 'Bất thường' : 'Bỏ sót'} · {a.message}</p>
                <p className="text-xs text-muted-foreground">{fmtDateTime(a.createdAt)}</p>
                {cfg && <AckForm pid={pid} id={a.id} />}
              </li>
            ))}
          </ul>
        </section>
      )}
      <section className="space-y-2">
        <h2 className="font-medium">Kỳ kiểm tra hiện tại</h2>
        {board.rows.length ? (
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs text-muted-foreground"><tr><th className="max-lg:min-w-[12rem] px-3 py-2">Điểm</th><th className="max-lg:min-w-[7rem] px-3 py-2">Loại</th><th className="px-3 py-2">Tần suất</th><th className="px-3 py-2">Kỳ này</th><th className="px-3 py-2">Lần kiểm gần nhất</th></tr></thead>
              <tbody>
                {board.rows.map((r) => (
                  <tr key={r.id} className="border-t border-border">
                    <td className="px-3 py-2"><span className="font-medium">{r.code}</span> {r.name}{r.location && <span className="block text-xs text-muted-foreground">{r.location}</span>}</td>
                    <td className="px-3 py-2">{r.kindLabel}</td>
                    <td className="px-3 py-2">{INSPECTION_FREQ_LABEL[r.frequency]}</td>
                    <td className="px-3 py-2">
                      {r.done ? <span className={r.done.result === 'OK' ? 'text-success' : 'font-medium text-destructive'}>{r.done.result === 'OK' ? 'Đạt' : 'Bất thường'} · {r.done.checkedBy}</span> : <span className="text-warning">Chưa kiểm (hạn {fmtDateTime(r.periodEnd)})</span>}
                    </td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">{r.lastCheckedAt ? fmtDateTime(r.lastCheckedAt) : 'Chưa có'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : <EmptyState title={cfg ? 'Chưa có điểm kiểm tra: thêm ở phần Danh mục bên dưới, rồi in tem QR dán tại điểm' : 'Chưa có điểm kiểm tra, nhờ quản lý thêm danh mục'} />}
      </section>
      {cfg && (
        <section className="space-y-3 rounded-lg border border-border p-4">
          <h2 className="font-medium">Danh mục điểm kiểm tra</h2>
          <AddSheet label="Thêm điểm kiểm tra"><CheckpointForm pid={pid} /></AddSheet>
          <CheckpointAdmin pid={pid} rows={cps} />
        </section>
      )}
    </div>
  );
}
