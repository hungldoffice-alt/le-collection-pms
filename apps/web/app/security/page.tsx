import { fmtDateTime } from '@lc/shared';
import type { SecurityAlert } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { AckButton } from './ack-button';
import { NetworkRow, PanScanCard } from './pci-client';
import { LockdownCard } from './lockdown-client';
import type { Lockdown, RefundAlert } from './actions';
import { RefundAlertRow } from './refund-alert-client';
import type { Me } from '@/lib/api';
import { ui } from '@/lib/ui';

const KIND: Record<string, string> = {
  LOGIN_FAILED_REPEAT: 'Sai mật khẩu liên tiếp',
  LOGIN_NEW_DEVICE: 'Đăng nhập từ thiết bị lạ',
  VOID_REFUND_BURST: 'Huỷ, hoàn, giảm giá dồn dập',
  OFF_HOURS_SENSITIVE: 'Thao tác nhạy cảm ngoài giờ',
  REFUND_AMOUNT: 'Hoàn một khoản lớn',
  REFUND_SHIFT_TOTAL: 'Tổng hoàn trong ca lớn',
};
const fmt = (s: string) => fmtDateTime(s);

/** Phase 23: cảnh báo bất thường dựng từ nhật ký thao tác. Quản lý có quyền SYS.SECURITY xem và đánh dấu đã xử lý. */
export default async function SecurityPage(props: { searchParams: Promise<{ all?: string }> }) {
  const searchParams = await props.searchParams;
  const all = searchParams.all === '1';
  let rows: SecurityAlert[];
  const chain = await api<AuditChain>('/security/audit-chain').catch(() => null);
  try {
    rows = await api<SecurityAlert[]>(`/security/alerts${all ? '' : '?open=1'}`);
  } catch (e) {
    if (e instanceof ApiError && e.status === 403) return <div className="max-w-5xl space-y-4">{chain && <ChainCard c={chain} />}<p>Chỉ quản lý có quyền xem cảnh báo bất thường.</p></div>;
    throw e;
  }
  const [me, refunds, network] = await Promise.all([api<Me>('/auth/me'), api<RefundAlert[]>('/security/refund-alert').catch(() => [] as RefundAlert[]), api<{ id: string; name: string; allowedIpCidrs: string[] }[]>('/security/network').catch(() => [])]);
  const admin = me.roles.some((r) => r.role === 'ADMIN');
  const lock = admin ? await api<{ active: Lockdown | null; history: Lockdown[] }>('/security/lockdown').catch(() => null) : null;
  return (
    <div className="max-w-5xl space-y-4">
      {lock && <LockdownCard active={lock.active} history={lock.history} />}
      {chain && <ChainCard c={chain} />}
      <PanScanCard />
      {network.length > 0 && (
        <section className="space-y-1 rounded-lg border border-border p-3 text-sm">
          <h2 className="font-medium">Mạng nội bộ cho thu chi</h2>
          <p className="text-xs text-muted-foreground">Cơ sở có khai dải mạng: lễ tân, thu ngân nhà hàng, spa chỉ thu tiền, huỷ, chuyển folio, tải file Excel / CSV khi máy ở trong mạng của cơ sở. Quản lý không bị giới hạn. Máy chủ cần TRUST_PROXY=1 để thấy đúng IP.</p>
          <ul className="divide-y divide-border">{network.map((p) => <NetworkRow key={p.id} p={p} admin={admin} />)}</ul>
        </section>
      )}
      {refunds.length > 0 && (
        <section className="space-y-1 rounded-lg border border-border p-3 text-sm">
          <h2 className="font-medium">Cảnh báo hoàn tiền theo số tiền</h2>
          <p className="text-xs text-muted-foreground">Chỉ báo ở danh sách bên dưới sau khi đã hoàn, không chặn. Chưa đặt mức thì cơ sở đó không có cảnh báo này. Không tính huỷ phiếu thu ghi nhầm, công nợ, phiếu quà tặng và điểm.{admin ? '' : ' Quản trị hệ thống đặt mức.'}</p>
          <ul className="divide-y divide-border">{refunds.map((p) => <RefundAlertRow key={`${p.id}:${p.singleLimit}:${p.shiftLimit}`} p={p} admin={admin} />)}</ul>
        </section>
      )}
      <div>
        <h1 className="font-display text-2xl font-semibold leading-tight sm:text-3xl">Cảnh báo bất thường</h1>
        <p className="text-sm text-muted-foreground">
          Máy chủ đọc nhật ký mỗi 30 giây và báo khi: nhập sai mật khẩu nhiều lần, quản lý đăng nhập từ máy lạ, một người huỷ / hoàn / giảm giá nhiều lần trong ca, xuất dữ liệu khách hoặc cho ở nội bộ ngoài giờ (22h đến 6h).
        </p>
      </div>
      <nav aria-label="Lọc danh sách" className="flex flex-wrap gap-2 text-sm">
        <a href="/security" aria-current={all ? undefined : 'page'} className={ui.chip}>Chưa xử lý</a>
        <a href="/security?all=1" aria-current={all ? 'page' : undefined} className={ui.chip}>Tất cả</a>
      </nav>
      {rows.length === 0 ? (
        <p className="text-sm text-muted-foreground">{all ? 'Chưa có cảnh báo nào.' : 'Không còn cảnh báo nào chờ xử lý.'}</p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {rows.map((a) => (
            <li key={a.id} className="space-y-1 p-3">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="text-sm font-medium">{a.title}</span>
                <span className="text-xs text-muted-foreground">{fmt(a.createdAt)}</span>
              </div>
              <div className="text-xs text-muted-foreground">
                {KIND[a.kind] ?? a.kind}, mức {a.severity === 'HIGH' ? 'cao' : 'trung bình'}
                {a.ackAt && <>; đã xử lý bởi {a.ackBy} lúc {fmt(a.ackAt)}{a.ackNote ? `: ${a.ackNote}` : ''}</>}
              </div>
              {!a.ackAt && <AckButton id={a.id} />}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

type AuditChain = { ok: boolean; checked: number; headSeq: number | null; headHash: string | null; badSeq: number | null; reason: string | null; unsealed: number; verifiedAt: string };

/** Phase 39: tình trạng chuỗi băm nhật ký, tính lại mỗi lần mở trang */
function ChainCard({ c }: { c: AuditChain }) {
  return (
    <section className={`space-y-1 rounded-lg border p-3 text-sm ${c.ok ? 'border-border' : 'border-destructive/50 bg-destructive/10'}`}>
      <h2 className="font-medium">{c.ok ? 'Nhật ký hệ thống nguyên vẹn' : 'Nhật ký hệ thống đã bị sửa'}</h2>
      {c.ok ? (
        <p className="text-xs text-muted-foreground">
          Đã kiểm tra lại {c.checked.toLocaleString('vi-VN')} dòng lúc {fmt(c.verifiedAt)}. {c.unsealed ? `${c.unsealed} dòng mới chờ niêm phong (máy chủ niêm phong mỗi phút).` : 'Mọi dòng đã niêm phong.'}
        </p>
      ) : (
        <p role="alert" className="text-xs">Dòng số {c.badSeq}: {c.reason}. Báo ngay quản trị hệ thống và kế toán trưởng; không xoá hay sửa thêm dữ liệu.</p>
      )}
      {c.headHash && <p className="break-all text-2xs text-muted-foreground">Mốc đầu chuỗi #{c.headSeq}: {c.headHash}. Ghi mốc này vào biên bản kiểm toán để lần sau đối chiếu.</p>}
    </section>
  );
}
