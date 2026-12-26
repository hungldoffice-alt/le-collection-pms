import { fmtDateTime } from '@lc/shared';
import type { Me } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { cn } from '@/lib/utils';
import { KeyActions, NewKey, ReplayAll, ReplayOne } from './integrations-client';
import { ui } from '@/lib/ui';

type Hook = { id: string; topic: string; url: string; status: 'PENDING' | 'DELIVERED' | 'DEAD'; attempts: number; nextAttemptAt: string; lastError: string | null; lastHttpStatus: number | null; createdAt: string; deliveredAt: string | null; replayCount: number };
type Key = { id: string; name: string; prefix: string; username: string; createdBy: string; createdAt: string; rotatedAt: string | null; lastUsedAt: string | null; revokedAt: string | null; secondaryActive: boolean; secondaryExpiresAt: string | null };
const ST: Record<string, string> = { PENDING: 'Chờ gửi / thử lại', DELIVERED: 'Đã giao', DEAD: 'Hàng chết' };
const TOPICS = ['security.alert', 'compliance.expiry', 'utility.spike', 'guest.low_score', 'audit.digest', 'hr.alert'];

/** Phase 68: hàng đợi webhook gửi đi và khoá API đối tác (chỉ quản trị chuỗi) */
export default async function IntegrationsPage(props: { searchParams: Promise<{ s?: string }> }) {
  const searchParams = await props.searchParams;
  const me = await api<Me>('/auth/me');
  if (!me.roles.some((r) => r.role === 'ADMIN' && r.propertyId === null)) return <EmptyState title="Chỉ quản trị chuỗi quản lý tích hợp" />;
  const status = ['PENDING', 'DELIVERED', 'DEAD'].includes(searchParams.s ?? '') ? searchParams.s : 'DEAD';
  const [hooks, keys] = await Promise.all([api<{ rows: Hook[]; total: number; counts: Record<string, number> }>(`/integrations/webhooks?status=${status}`), api<Key[]>('/integrations/api-keys')]);
  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader title="Tích hợp đối tác" description="Cảnh báo gửi ra ngoài (bảo mật, giấy phép, điện nước, khách chấm thấp, ngoại lệ kiểm toán đêm, nhân sự) đi qua hàng đợi: lỗi thì tự thử lại, giãn dần; quá số lần thì vào hàng chết để gửi lại tay. Khoá API cho phần mềm đối tác xoay được không gián đoạn: khoá cũ còn dùng trong thời gian ân hạn." />
      <section className="space-y-2">
        <div className="flex flex-wrap items-center gap-3 text-sm">
          <h2 className="font-medium">Webhook gửi đi</h2>
          {(['DEAD', 'PENDING', 'DELIVERED'] as const).map((s) => <a key={s} href={`/admin/integrations?s=${s}`} className={cn('rounded-md border border-border px-2 py-0.5', s === status && 'border-primary text-primary')}>{ST[s]} ({hooks.counts[s] ?? 0})</a>)}
          {status === 'DEAD' && <ReplayAll topics={TOPICS} />}
        </div>
        {hooks.rows.length === 0 ? <p className={ui.empty}>Không có bản tin.</p> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground"><tr><th className="py-1">Lúc tạo</th><th>Loại</th><th>Địa chỉ</th><th className="text-right">Lần thử</th><th>Lỗi gần nhất</th><th>{status === 'DELIVERED' ? 'Giao lúc' : 'Thử lại lúc'}</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
              <tbody>
                {hooks.rows.map((h) => (
                  <tr key={h.id} className="border-t border-border align-top">
                    <td className="py-1">{fmtDateTime(h.createdAt)}</td><td>{h.topic}</td><td className="break-all text-xs">{h.url}</td>
                    <td className="text-right tabular-nums">{h.attempts}{h.replayCount ? ` (gửi lại ${h.replayCount})` : ''}</td>
                    <td className="text-xs">{h.lastError ?? ''}</td>
                    <td>{h.deliveredAt ? fmtDateTime(h.deliveredAt) : h.status === 'PENDING' ? fmtDateTime(h.nextAttemptAt) : ''}</td>
                    <td>{h.status !== 'DELIVERED' && <ReplayOne id={h.id} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
      <section className="space-y-2">
        <h2 className="font-medium">Khoá API đối tác</h2>
        {keys.length === 0 ? <p className={ui.empty}>Chưa có khoá nào.</p> : (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="py-1">Tên</th><th>Mã đầu</th><th>Tài khoản</th><th>Tạo / xoay</th><th>Dùng gần nhất</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
            <tbody>
              {keys.map((k) => (
                <tr key={k.id} className="border-t border-border align-top">
                  <td className="py-1">{k.name}</td><td className="font-mono text-xs">lck_{k.prefix}_…</td><td>{k.username}</td>
                  <td className="text-xs">{fmtDateTime(k.createdAt)} ({k.createdBy}){k.rotatedAt && <span className="block">Xoay {fmtDateTime(k.rotatedAt)}</span>}{k.secondaryActive && k.secondaryExpiresAt && <span className="block text-warning">Khoá cũ còn đến {fmtDateTime(k.secondaryExpiresAt)}</span>}</td>
                  <td className="text-xs">{k.lastUsedAt ? fmtDateTime(k.lastUsedAt) : 'Chưa dùng'}</td>
                  <td><KeyActions id={k.id} prefix={k.prefix} secondaryActive={k.secondaryActive} revoked={!!k.revokedAt} /></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
        <NewKey />
        <p className="text-xs text-muted-foreground">Đối tác gửi khoá ở header <code>X-API-Key</code> hoặc <code>Authorization: ApiKey …</code>. Quyền của khoá là quyền của tài khoản dịch vụ được gắn.</p>
      </section>
    </div>
  );
}
