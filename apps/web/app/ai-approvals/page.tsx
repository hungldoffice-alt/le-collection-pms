import { fmtDateTime } from '@lc/shared';
import { api, ApiError } from '@/lib/server-api';
import { PageHeader } from '@/components/pms/layout';
import { Decide } from './decide';
import { ui } from '@/lib/ui';

type Req = { id: string; createdAt: string; actor: string; propertyId: string | null; method: string; path: string; body: unknown; kind: string; status: string; decidedBy: string | null; decisionNote: string | null };
const fmt = (s: string) => fmtDateTime(s);
const STATUS: Record<string, string> = { PENDING: 'Chờ duyệt', APPROVED: 'Đã duyệt, chờ trợ lý gửi lại', REJECTED: 'Đã từ chối', USED: 'Đã thực hiện', EXPIRED: 'Hết hạn' };

/** Phase 27: thao tác trợ lý AI xin làm, chờ nhân viên duyệt */
export default async function AiApprovalsPage(props: { searchParams: Promise<{ all?: string }> }) {
  const searchParams = await props.searchParams;
  const all = searchParams.all === '1';
  let rows: Req[];
  try {
    rows = await api<Req[]>(`/ai-approvals${all ? '?status=all' : ''}`);
  } catch (e) {
    if (e instanceof ApiError && e.status === 403) return <p>Chỉ quản lý có quyền duyệt thao tác của trợ lý AI.</p>;
    throw e;
  }
  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader title="Duyệt thao tác AI" description="Trợ lý AI chỉ đọc được số liệu thông thường. Mọi thao tác ghi (tiền, giá, huỷ, sửa) và xuất dữ liệu hàng loạt đều dừng ở đây chờ người duyệt. Đọc kỹ đường dẫn và nội dung trước khi duyệt; mỗi lần duyệt chỉ dùng được một lần trong 24 giờ." />
      <nav aria-label="Lọc danh sách" className="flex flex-wrap gap-2 text-sm">
        <a href="/ai-approvals" aria-current={all ? undefined : 'page'} className={ui.chip}>Chờ duyệt</a>
        <a href="/ai-approvals?all=1" aria-current={all ? 'page' : undefined} className={ui.chip}>Tất cả</a>
      </nav>
      {rows.length === 0 ? <p className={ui.empty}>Không có thao tác nào {all ? '' : 'đang chờ duyệt'}.</p> : (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {rows.map((r) => (
            <li key={r.id} className="space-y-2 p-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-mono text-sm">{r.method} {r.path}</span>
                <span className="text-xs text-muted-foreground">{fmt(r.createdAt)} · {r.actor} · {r.kind === 'WRITE' ? 'ghi dữ liệu' : 'đọc hàng loạt'} · {STATUS[r.status] ?? r.status}</span>
              </div>
              {r.body != null && <pre className="max-h-48 overflow-auto rounded bg-muted p-2 text-xs">{JSON.stringify(r.body, null, 2)}</pre>}
              {r.decidedBy && <div className="text-xs text-muted-foreground">Xử lý bởi {r.decidedBy}{r.decisionNote ? `: ${r.decisionNote}` : ''}</div>}
              {r.status === 'PENDING' && <Decide id={r.id} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
