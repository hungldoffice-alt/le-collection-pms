import Link from 'next/link';
import { fmtDateTime } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { hasPermAt } from '@/lib/perm';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { CheckButton, ResyncButton } from './client';

type Status = 'OK' | 'DEGRADED' | 'DOWN' | 'NOT_CONFIGURED';
type Connector = { connector: string; label: string; status: Status; statusLabel: string; configured: boolean; lastSuccessAt: string | null; lagMinutes: number | null; pending: number; ok24h: number; failed24h: number; failureRatePct: number | null; note: string | null; resyncable: boolean };
type Incident = { id: string; connector: string; label: string; worstStatus: Status; lastStatus: Status; openedAt: string; lastSeenAt: string; resolvedAt: string | null; escalatedAt: string | null };
type Run = { id: string; connector: string; label: string; trigger: 'AUTO' | 'MANUAL'; actor: string | null; lagMinutes: number | null; attempted: number; succeeded: number; failed: number; error: string | null; startedAt: string; finishedAt: string | null };
type BackupStatus = 'OK' | 'WARN' | 'DOWN' | 'NOT_CONFIGURED';
type BackupItem = { job: string; label: string; status: BackupStatus; at: string | null; ageHours: number | null; detail: string };
type Dash = { at: string; limits: { lagMinutes: number; degradedFailPct: number; downFailPct: number; downLagMinutes: number; escalateMinutes: number; resyncMax: number }; connectors: Connector[]; incidents: Incident[]; runs: Run[]; backup?: { configured: boolean; items: BackupItem[] } };
const B_VARIANT: Record<BackupStatus, 'success' | 'warning' | 'destructive' | 'outline'> = { OK: 'success', WARN: 'warning', DOWN: 'destructive', NOT_CONFIGURED: 'outline' };
const B_LABEL: Record<BackupStatus, string> = { OK: 'Ổn định', WARN: 'Cần xử lý', DOWN: 'Lỗi', NOT_CONFIGURED: 'Chưa cấu hình' };

const VARIANT: Record<Status, 'success' | 'warning' | 'destructive' | 'outline'> = { OK: 'success', DEGRADED: 'warning', DOWN: 'destructive', NOT_CONFIGURED: 'outline' };
const LABEL: Record<Status, string> = { OK: 'Ổn định', DEGRADED: 'Chậm, có lỗi', DOWN: 'Ngừng', NOT_CONFIGURED: 'Chưa kết nối' };
const mins = (m: number | null) => (m === null ? '—' : m < 60 ? `${m} phút` : `${Math.floor(m / 60)} giờ ${m % 60} phút`);

/**
 * Phase 132: sức khoẻ các kết nối ngoài. Trễ quá ngưỡng thì máy tự chạy lại hàng đợi (có giới hạn);
 * ngừng quá 30 phút thì mở cảnh báo bảo mật cho quản trị chuỗi (một lần mỗi sự cố).
 */
export default async function IntegrationHealthPage() {
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const allowed = me.roles.some((r) => r.role === 'ADMIN') || (me.roles.some((r) => r.role === 'MANAGER') && (props.some((p) => hasPermAt(me, 'SYS.INTEGRATION', p.id)) || hasPermAt(me, 'SYS.INTEGRATION')));
  if (!allowed) return <EmptyState title="Cần quyền theo dõi kết nối ngoài (quản lý)" />;
  let d: Dash;
  try {
    d = await api<Dash>('/integrations/health');
  } catch (e) {
    return <Alert variant="destructive">{e instanceof ApiError ? e.message : 'Không tải được tình trạng kết nối.'}</Alert>;
  }
  const down = d.connectors.filter((c) => c.status === 'DOWN');
  const open = d.incidents.filter((i) => !i.resolvedAt);
  return (
    <div className="max-w-6xl space-y-5">
      <PageHeader
        title="Sức khoẻ kết nối"
        description={`Hoá đơn điện tử, webhook gửi đi, cổng báo có VietQR, khoá thông minh, khai báo lưu trú, kênh OTA. Trễ quá ${d.limits.lagMinutes} phút thì máy tự chạy lại hàng đợi (tối đa ${d.limits.resyncMax} việc mỗi lần); ngừng quá ${d.limits.escalateMinutes} phút thì báo quản trị chuỗi.`}
        meta={`Cập nhật ${fmtDateTime(d.at)}`}
        actions={<CheckButton />}
      />
      {down.length > 0 && <Alert variant="destructive">Đang ngừng: {down.map((c) => c.label).join(', ')}. Xem cột ghi chú, chạy lại hàng đợi hoặc liên hệ nhà cung cấp.</Alert>}

      <section className="space-y-2">
        <h2 className="text-sm font-semibold">Sao lưu 3-2-1</h2>
        {!d.backup?.configured ? (
          <p className="text-sm text-muted-foreground">Máy chủ chưa gửi trạng thái sao lưu (cần bản cài mới của container backup). Xem hướng dẫn sao lưu 3-2-1.</p>
        ) : (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr><th className="py-1">Việc</th><th className="px-3">Tình trạng</th><th className="whitespace-nowrap px-3">Lần ghi gần nhất</th><th className="px-3">Ghi chú</th></tr>
            </thead>
            <tbody>
              {d.backup.items.map((b) => (
                <tr key={b.job} className="border-t border-border align-top">
                  <td className="py-1.5">{b.label}</td>
                  <td className="px-3 py-1.5"><Badge variant={B_VARIANT[b.status]}>{B_LABEL[b.status]}</Badge></td>
                  <td className="whitespace-nowrap px-3 py-1.5 tabular-nums">{b.at ? fmtDateTime(b.at) : '—'}</td>
                  <td className="px-3 py-1.5 text-xs text-muted-foreground">{b.detail}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>

      <div className="overflow-x-auto"><table className="w-full text-sm">
        <thead className="text-left text-xs text-muted-foreground">
          <tr><th className="py-1">Kết nối</th><th className="px-3">Tình trạng</th><th className="whitespace-nowrap px-3 text-right">Đang chờ</th><th className="px-3 text-right">Trễ</th><th className="whitespace-nowrap px-3 text-right">24 giờ: được / lỗi</th><th className="whitespace-nowrap px-3">Lần được gần nhất</th><th><span className="sr-only">Thao tác</span></th></tr>
        </thead>
        <tbody>
          {d.connectors.map((c) => (
            <tr key={c.connector} className="border-t border-border align-top">
              <td className="py-1.5">{c.label}{c.note && <div className="text-xs text-muted-foreground">{c.note}</div>}</td>
              <td className="px-3 py-1.5"><Badge variant={VARIANT[c.status]}>{c.statusLabel}</Badge></td>
              <td className="px-3 py-1.5 text-right tabular-nums">{c.pending}</td>
              <td className="whitespace-nowrap px-3 py-1.5 text-right tabular-nums">{mins(c.lagMinutes)}</td>
              <td className="px-3 py-1.5 text-right tabular-nums">{c.ok24h} / {c.failed24h}{c.failureRatePct !== null && <div className="text-xs text-muted-foreground">lỗi {c.failureRatePct}%</div>}</td>
              <td className="whitespace-nowrap px-3 py-1.5 tabular-nums">{c.lastSuccessAt ? fmtDateTime(c.lastSuccessAt) : '—'}</td>
              <td className="py-1.5">{c.resyncable && c.configured && <ResyncButton connector={c.connector} />}</td>
            </tr>
          ))}
        </tbody>
      </table></div>
      <p className="text-xs text-muted-foreground">Ngưỡng: lỗi từ {d.limits.degradedFailPct}% là chậm, từ {d.limits.downFailPct}% hoặc trễ quá {d.limits.downLagMinutes} phút là ngừng. Hàng chết webhook gửi lại ở <Link className="underline" href="/admin/integrations">Tích hợp đối tác</Link>; hoá đơn lỗi xử lý ở <Link className="underline" href="/invoices">Hoá đơn điện tử</Link>.</p>

      <section className="space-y-2">
        <h2 className="font-semibold">Sự cố {open.length > 0 && <Badge variant="destructive">{open.length} đang mở</Badge>}</h2>
        {d.incidents.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có sự cố nào.</p> : (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Kết nối</th><th>Nặng nhất</th><th>Bắt đầu</th><th>Thấy lần cuối</th><th>Báo quản trị</th><th>Kết thúc</th></tr></thead>
            <tbody>
              {d.incidents.map((i) => (
                <tr key={i.id} className="border-t border-border">
                  <td className="py-1.5">{i.label}</td>
                  <td><Badge variant={VARIANT[i.worstStatus] ?? 'outline'}>{LABEL[i.worstStatus] ?? i.worstStatus}</Badge></td>
                  <td className="tabular-nums">{fmtDateTime(i.openedAt)}</td>
                  <td className="tabular-nums">{fmtDateTime(i.lastSeenAt)}</td>
                  <td className="tabular-nums">{i.escalatedAt ? <Link className="underline" href="/security">{fmtDateTime(i.escalatedAt)}</Link> : '—'}</td>
                  <td className="tabular-nums">{i.resolvedAt ? fmtDateTime(i.resolvedAt) : <span className="text-destructive">Đang mở</span>}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold">Lần chạy lại hàng đợi</h2>
        {d.runs.length === 0 ? <p className="text-sm text-muted-foreground">Chưa chạy lại lần nào.</p> : (
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Lúc</th><th>Kết nối</th><th>Ai chạy</th><th className="text-right">Trễ lúc chạy</th><th className="whitespace-nowrap px-3 text-right">Thử / được / lỗi</th><th className="px-3">Lỗi</th></tr></thead>
            <tbody>
              {d.runs.map((r) => (
                <tr key={r.id} className="border-t border-border">
                  <td className="py-1.5 tabular-nums">{fmtDateTime(r.startedAt)}</td>
                  <td>{r.label}</td>
                  <td>{r.trigger === 'AUTO' ? 'Tự động' : r.actor}</td>
                  <td className="text-right tabular-nums">{mins(r.lagMinutes)}</td>
                  <td className="px-3 text-right tabular-nums">{r.attempted} / {r.succeeded} / {r.failed}</td>
                  <td className="px-3 text-xs text-destructive">{r.error}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>
    </div>
  );
}
