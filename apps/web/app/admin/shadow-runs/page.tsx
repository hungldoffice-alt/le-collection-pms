import { fmtDateTime } from '@lc/shared';
import type { Me } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { ui } from '@/lib/ui';

type Summary = {
  engines: { engine: string; registered: boolean; enabled: boolean; sinceStart: { matched: number; mismatched: number; errors: number; skipped: number } | null; storedDiffs: number; lastDiffAt: string | null }[];
  recent: { id: string; engine: string; inputHash: string; diffPaths: string[]; error: string | null; liveMs: number | null; candMs: number | null; at: string }[];
};

/** Phase 104: kết quả chạy song song bộ tính giá / thuế mới với bộ đang dùng (chỉ quản trị hệ thống) */
export default async function ShadowRunsPage() {
  const me = await api<Me>('/auth/me');
  if (!me.roles.some((r) => r.role === 'ADMIN')) return <EmptyState title="Chỉ quản trị hệ thống xem trang này" />;
  const s = await api<Summary>('/admin/shadow-runs');
  return (
    <div className="max-w-5xl space-y-5">
      <PageHeader title="Chạy song song" description="Trước khi thay bộ tính giá hoặc bộ tách dòng thuế, bản mới chạy song song trên dữ liệu thật (bật bằng SHADOW_RUN_ENGINES). Khách và nhân viên luôn nhận kết quả của bộ đang dùng; chỉ chênh lệch được ghi lại ở đây." />
      {s.engines.length ? (
        <div className="overflow-x-auto"><table className="w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Bộ tính</th><th>Trạng thái</th><th className="text-right">Khớp</th><th className="text-right">Lệch</th><th className="text-right">Lỗi</th><th className="text-right">Đã lưu</th><th>Lệch gần nhất</th></tr></thead>
          <tbody>
            {s.engines.map((e) => (
              <tr key={e.engine} className="border-t border-border">
                <td className="py-1 font-mono text-xs">{e.engine}</td>
                <td>{e.enabled ? 'Đang chạy song song' : e.registered ? 'Có bộ mới, chưa bật' : 'Không có bộ mới'}</td>
                <td className="text-right tabular-nums">{e.sinceStart?.matched ?? 0}</td>
                <td className="text-right tabular-nums">{e.sinceStart?.mismatched ?? 0}</td>
                <td className="text-right tabular-nums">{e.sinceStart?.errors ?? 0}</td>
                <td className="text-right tabular-nums">{e.storedDiffs}</td>
                <td className="text-xs">{e.lastDiffAt ? fmtDateTime(e.lastDiffAt) : '—'}</td>
              </tr>
            ))}
          </tbody>
        </table></div>
      ) : <p className={ui.empty}>Chưa có bộ tính mới nào được đăng ký chạy song song.</p>}
      {s.recent.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-medium">Chênh lệch gần đây</h2>
          <ul className="space-y-1 text-sm">
            {s.recent.map((r) => <li key={r.id} className="rounded-md border border-border p-2"><span className="font-mono text-xs">{r.engine}</span> · {fmtDateTime(r.at)} · {r.error ? `bộ mới lỗi: ${r.error}` : `khác ở ${r.diffPaths.slice(0, 6).join(', ')}${r.diffPaths.length > 6 ? '…' : ''}`}</li>)}
          </ul>
        </section>
      )}
    </div>
  );
}
