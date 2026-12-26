import { fmtDateTime, inspectionPeriodLabel, type InspectionKindCode, type InspectionLimits } from '@lc/shared';
import { api, ApiError } from '@/lib/server-api';
import { Alert } from '@/components/ui/alert';
import { ScanForm } from './scan-client';
import { EmptyState } from '@/components/pms/layout';

type Scan = {
  checkpoint: { code: string; name: string; kind: InspectionKindCode; kindLabel: string; location: string | null; requiresPhoto: boolean; lastCheckedAt: string | null; lastResult: string | null };
  checklist: string[];
  limits: InspectionLimits;
  periodKey: string;
  doneThisPeriod: { checkedAt: string; checkedBy: string; result: string } | null;
};

/** Phase 83: trang mở ra khi quét tem QR tại điểm kiểm tra (điện thoại) */
export default async function ScanPage(props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  let s: Scan;
  try {
    s = await api<Scan>(`/inspections/scan/${encodeURIComponent(params.token)}`);
  } catch (e) {
    return <EmptyState heading title="Không mở được điểm kiểm tra" description={e instanceof ApiError ? (Array.isArray(e.message) ? e.message.join(', ') : e.message) : 'Tem QR có thể đã được đổi. Quét lại tem đang dán tại điểm kiểm tra, hoặc báo quản lý in tem mới.'} />;
  }
  const c = s.checkpoint;
  return (
    <div className="mx-auto max-w-md space-y-4">
      <div>
        <p className="text-xs text-muted-foreground">{c.kindLabel}{c.location && ` · ${c.location}`}</p>
        <h1 className="text-xl font-semibold">{c.code} · {c.name}</h1>
        <p className="text-xs text-muted-foreground">Kỳ kiểm: {inspectionPeriodLabel(s.periodKey)}{c.lastCheckedAt && ` · lần trước ${fmtDateTime(c.lastCheckedAt)} (${c.lastResult === 'OK' ? 'đạt' : 'bất thường'})`}</p>
      </div>
      {s.doneThisPeriod && <Alert>Kỳ này đã kiểm lúc {fmtDateTime(s.doneThisPeriod.checkedAt)} bởi {s.doneThisPeriod.checkedBy}. Vẫn có thể ghi thêm lần kiểm.</Alert>}
      <ScanForm token={params.token} kind={c.kind} checklist={s.checklist} limits={s.limits} requiresPhoto={c.requiresPhoto} />
    </div>
  );
}
