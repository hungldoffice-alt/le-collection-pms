import { fmtDateTime } from '@lc/shared';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { api } from '@/lib/server-api';
import { cn } from '@/lib/utils';
import { ui } from '@/lib/ui';

type Rep = {
  role: 'primary' | 'standby';
  configured: boolean;
  rpoMinutes: number;
  rtoMinutes: number;
  status: 'OK' | 'WARN' | 'BREACH' | 'UNKNOWN';
  lastReplayAt?: string | null;
  lagSeconds?: number | null;
  replicas?: { name: string; addr: string | null; state: string; sync: string; slot: string | null; lagSeconds: number; status: string }[];
  slots?: { slot_name: string; active: boolean; retained_mb: number }[];
};
const STATUS: Record<Rep['status'], [string, string]> = { OK: ['Trong RPO', 'text-success'], WARN: ['Trên một nửa RPO', 'text-warning'], BREACH: ['Vượt RPO hoặc bản sao mất kết nối', 'text-destructive'], UNKNOWN: ['Chưa có bản sao', 'text-muted-foreground'] };

/** Phase 108: tình trạng bản sao CSDL ở vùng dự phòng (chỉ quản trị hệ thống) */
export default async function ReplicationPage() {
  const r = await api<Rep>('/health/replication').catch(() => null);
  if (!r) return <EmptyState title="Chỉ quản trị hệ thống xem được trang này" />;
  const [label, color] = STATUS[r.status];
  return (
    <div className="max-w-4xl space-y-4">
      <PageHeader title="Dự phòng khác vùng" description={`Mục tiêu: chạy lại ở vùng dự phòng trong ${r.rtoMinutes} phút (RTO), mất tối đa ${r.rpoMinutes} phút dữ liệu (RPO). Cách dựng và chuyển: docs/DR_MULTI_REGION.md.`} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="rounded-lg bg-muted p-3"><div className="text-xs text-muted-foreground">Máy này</div><div className="text-xl font-semibold">{r.role === 'primary' ? 'Máy chính' : 'Bản sao (chờ)'}</div></div>
        <div className="rounded-lg bg-muted p-3"><div className="text-xs text-muted-foreground">Tình trạng</div><div className={cn('text-xl font-semibold', color)}>{label}</div></div>
        {r.role === 'standby' && <div className="rounded-lg bg-muted p-3"><div className="text-xs text-muted-foreground">Giao dịch cuối đã nhận</div><div className="text-sm font-semibold">{r.lastReplayAt ? fmtDateTime(r.lastReplayAt) : '—'} ({r.lagSeconds ?? '—'} giây)</div></div>}
      </div>
      {r.role === 'primary' && !r.configured && <p className={ui.empty}>Chưa dựng vùng dự phòng: khi máy chủ hỏng phải cài lại từ bản sao lưu (sổ tay sự cố mục 2.4), mất nhiều giờ.</p>}
      {!!r.replicas?.length && (
        <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Bản sao</th><th>Địa chỉ</th><th>Trạng thái</th><th className="text-right">Trễ (giây)</th></tr></thead>
          <tbody>{r.replicas.map((x) => <tr key={x.name + x.addr} className="border-t border-border"><td className="py-1.5">{x.name}</td><td>{x.addr ?? '—'}</td><td>{x.state}</td><td className={cn('text-right tabular-nums', STATUS[x.status as Rep['status']]?.[1])}>{x.lagSeconds.toFixed(1)}</td></tr>)}</tbody>
        </table></div>
      )}
      {!!r.slots?.length && (
        <p className="text-xs text-muted-foreground">Slot: {r.slots.map((s) => `${s.slot_name} ${s.active ? 'đang nối' : 'KHÔNG nối'}, giữ ${Math.round(s.retained_mb)} MB WAL`).join('; ')}. Slot không nối lâu sẽ làm đầy đĩa máy chính.</p>
      )}
    </div>
  );
}
