import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { fmtDate, fmtDateTime } from '@lc/shared';
import { Money, PageHeader } from '@/components/pms/layout';
import type { Me } from '@/lib/api';
import { api, apiOr404 } from '@/lib/server-api';
import { GrantForm, RevokeButton } from './foc-client';
import type { FocStatus } from './types';
import { ui } from '@/lib/ui';

/** Phase 106: phòng-đêm miễn phí của đoàn theo hợp đồng đại lý (1 cho mỗi N phòng-đêm trả tiền, tối đa mỗi đoàn) */
export default async function FocPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const [me, s] = await Promise.all([api<Me>('/auth/me'), apiOr404<FocStatus>(`/events/${params.id}/foc`)]);
  const canGrant = me.roles.some((r) => r.role === 'ADMIN' || (['SALES', 'MANAGER'].includes(r.role) && (r.propertyId === null || r.propertyId === s.event.propertyId)));
  const rule = s.contract?.focPerPaid ? `1 phòng-đêm miễn phí cho mỗi ${s.contract.focPerPaid} phòng-đêm trả tiền${s.contract.focMaxPerGroup !== null ? `, tối đa ${s.contract.focMaxPerGroup} mỗi đoàn` : ''}` : null;
  return (
    <div className="space-y-4">
      <Link href={`/mice/${s.event.id}`} className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground lg:min-h-0 hover:text-foreground"><ChevronLeft className="size-4" />{s.event.name}</Link>
      <PageHeader title="Phòng miễn phí cho đoàn (FOC)" description={s.contract ? `Hợp đồng ${s.contract.code}: ${rule ?? 'không có điều khoản FOC'}` : 'Đặt phòng của đoàn chưa gắn hợp đồng đại lý'} />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
        {[
          ['Phòng-đêm của đoàn', s.total],
          ['Trả tiền', s.paid],
          ['Được miễn phí', s.eligible],
          ['Đã cho', s.granted],
          ['Còn được cho', s.available],
        ].map(([k, v]) => (
          <div key={k as string} className="rounded-lg bg-muted p-3">
            <div className="text-xs text-muted-foreground">{k}</div>
            <div className="text-2xl font-semibold tabular-nums">{v}</div>
          </div>
        ))}
      </div>
      {s.over && <p className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">Đoàn đã giảm phòng: số đêm miễn phí vượt điều kiện hợp đồng. Thu hồi bớt trước khi trả phòng (hệ thống chặn trả phòng cho tới lúc đó).</p>}
      {canGrant && rule && s.rooms.length > 0 && (
        <section className="space-y-2">
          <h2 className="font-medium">Cho thêm phòng-đêm miễn phí</h2>
          <GrantForm eventId={s.event.id} rooms={s.rooms} businessDate={s.businessDate} available={s.available} />
          <p className="text-xs text-muted-foreground">Giá đêm được chọn về 0 (Kiểm toán đêm không ghi tiền phòng), giá gốc được giữ để thu hồi. Chỉ chọn được đêm chưa qua kiểm toán đêm.</p>
        </section>
      )}
      <section className="space-y-2">
        <h2 className="font-medium">Đã cho miễn phí</h2>
        {s.grants.length === 0 ? <p className={ui.empty}>Chưa có.</p> : (
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Đêm</th><th>Phòng</th><th>Đặt phòng</th><th className="text-right">Giá gốc</th><th>Lý do</th><th>Người cho</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
            <tbody>
              {s.grants.map((g) => (
                <tr key={g.id} className="border-t border-border">
                  <td className="py-1.5">{fmtDate(g.night)}</td>
                  <td>{g.room}</td>
                  <td>{g.reservation}</td>
                  <td className="text-right"><Money value={g.originalRate} /></td>
                  <td>{g.reason}</td>
                  <td className="text-xs text-muted-foreground">{g.grantedBy}, {fmtDateTime(g.grantedAt)}</td>
                  <td className="text-right">{canGrant && (g.night >= s.businessDate || ['CANCELLED', 'NO_SHOW'].includes(g.status)) && <RevokeButton eventId={s.event.id} grantId={g.id} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
