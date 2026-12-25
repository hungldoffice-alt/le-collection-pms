import { fmtDate } from '@lc/shared';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import type { Employee } from '@/lib/api';
import { api } from '@/lib/server-api';
import { CertifyForm, RevokeButton } from './sop-client';

type SopCode = { code: string; label: string; enforced: boolean };
type Cert = { id: string; sopCode: string; certifiedAt: string; expiresAt: string | null; certifiedBy: string; revokedAt: string | null; revokedBy: string | null; revokeReason: string | null; note: string | null; valid: boolean; employee: { id: string; code: string; fullName: string; status: string } };

/** Phase 51: chứng chỉ SOP: ai được chạy kiểm toán đêm, hoàn tiền mặt, duyệt giá dưới sàn khi hệ thống bật kiểm tra. */
export async function SopTab({ pid, isManager }: { pid: string; isManager: boolean }) {
  const [codes, certs, emps] = await Promise.all([
    api<SopCode[]>('/sop-codes'),
    api<Cert[]>(`/properties/${pid}/sop-certifications`),
    isManager ? api<Employee[]>(`/properties/${pid}/employees`).catch(() => [] as Employee[]) : Promise.resolve([] as Employee[]),
  ]);
  const label = Object.fromEntries(codes.map((c) => [c.code, c.label]));
  const enforced = codes.filter((c) => c.enforced);
  return (
    <div className="space-y-4">
      <Alert variant={enforced.length ? 'info' : 'warning'}>
        {enforced.length
          ? `Đang bắt buộc chứng chỉ cho: ${enforced.map((c) => c.label).join('; ')}. Nhân viên chưa có chứng chỉ còn hạn sẽ bị chặn ở các thao tác này.`
          : 'Hệ thống chưa bật bắt buộc chứng chỉ (SOP_CERT_ENFORCE trống): chứng chỉ chỉ được ghi nhận, chưa chặn ai. Cấp đủ cho người đang làm trước khi bật.'}
      </Alert>
      {isManager && <CertifyForm codes={codes} employees={emps.filter((e) => e.status === 'ACTIVE').map((e) => ({ id: e.id, label: `${e.code} ${e.fullName}` }))} />}
      <div className="overflow-x-auto rounded-lg border">
        <table className="w-full text-sm">
          <thead className="bg-muted text-left text-xs text-muted-foreground"><tr><th className="px-3 py-2">Nhân viên</th><th>Quy trình</th><th>Ngày cấp</th><th>Hết hạn</th><th>Người cấp</th><th>Trạng thái</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
          <tbody>
            {certs.length === 0 && <tr><td colSpan={7} className="px-3 py-4 text-center text-muted-foreground">Chưa cấp chứng chỉ nào</td></tr>}
            {certs.map((c) => (
              <tr key={c.id} className="border-t">
                <td className="px-3 py-1.5">{c.employee.code} {c.employee.fullName}</td>
                <td>{label[c.sopCode] ?? c.sopCode}</td>
                <td>{fmtDate(c.certifiedAt)}</td>
                <td>{c.expiresAt ? fmtDate(c.expiresAt) : 'Không hạn'}</td>
                <td>{c.certifiedBy}</td>
                <td>{c.valid ? <Badge variant="success">Còn hiệu lực</Badge> : c.revokedAt ? <Badge variant="secondary" title={c.revokeReason ?? ''}>Thu hồi</Badge> : <Badge variant="destructive">Hết hạn</Badge>}</td>
                <td className="pr-3 text-right">{isManager && !c.revokedAt && <RevokeButton id={c.id} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
