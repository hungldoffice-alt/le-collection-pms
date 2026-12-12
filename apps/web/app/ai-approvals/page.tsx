import { api, ApiError } from '@/lib/server-api';
import { PageHeader } from '@/components/pms/layout';
import { Decide } from './decide';

type Req = { id: string; createdAt: string; actor: string; propertyId: string | null; method: string; path: string; body: unknown; kind: string; status: string; decidedBy: string | null; decisionNote: string | null };
const fmt = (s: string) => new Date(s).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh', dateStyle: 'short', timeStyle: 'short' });
const STATUS: Record<string, string> = { PENDING: 'Chờ duyệt', APPROVED: 'Đã duyệt, chờ trợ lý gửi lại', REJECTED: 'Đã từ chối', USED: 'Đã thực hiện', EXPIRED: 'Hết hạn' };

/** Phase 27: thao tác trợ lý AI xin làm, chờ nhân viên duyệt */
export default async function AiApprovalsPage({ searchParams }: { searchParams: { all?: string } }) {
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
      <PageHeader title="Duyệt thao tác trợ lý AI" description="Trợ lý AI chỉ đọc được số liệu thông thường. Mọi thao tác ghi (tiền, giá, huỷ, sửa) và xuất dữ liệu hàng loạt đều dừng ở đây chờ người duyệt. Đọc kỹ đường dẫn và nội dung trước khi duyệt; mỗi lần duyệt chỉ dùng được một lần trong 24 giờ." />
      <div className="flex gap-3 text-sm">
        <a href="/ai-approvals" className={all ? 'text-muted-foreground underline' : 'font-medium'}>Chờ duyệt</a>
        <a href="/ai-approvals?all=1" className={all ? 'font-medium' : 'text-muted-foreground underline'}>Tất cả</a>
      </div>
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">Không có thao tác nào {all ? '' : 'đang chờ duyệt'}.</p> : (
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
