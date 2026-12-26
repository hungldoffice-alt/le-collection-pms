import { fmtDateTime } from '@lc/shared';
import { hasRooms } from '@lc/shared';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import type { LinenItem, LinenManifest, Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { AddSheet } from '@/components/pms/add-sheet';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { DispatchForm, LinenItemForm, PlantIntakeButton, ReceiveForm } from './linen-client';
import { ui } from '@/lib/ui';

const dt = (s: string) => fmtDateTime(s);
const rewashOf = (m: LinenManifest) => m.lines.reduce((a, l) => a + (l.rewashQty ?? 0), 0);

/** Phase 25: giao nhận đồ vải hai chiều với xưởng giặt */
export default async function LinenPage(props0: { searchParams: Promise<{ property?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const global = me.roles.some((r) => r.propertyId === null);
  const mine = props.filter((p) => hasRooms(p.kind) && (global || me.roles.some((r) => r.propertyId === p.id)));
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0]?.id;
  if (!pid) return <EmptyState title="Tài khoản chưa được gán cơ sở nào" />;
  const [items, rows] = await Promise.all([api<LinenItem[]>('/linen-items'), api<LinenManifest[]>(`/properties/${pid}/linen-manifests`)]);
  const active = items.filter((i) => i.isActive);
  const isMgr = me.roles.some((r) => r.role === 'MANAGER' || r.role === 'ADMIN');
  // Form thêm loại đồ vải nằm trong ngăn bên (rà giao diện 26/12, C3). Nút ở đầu trang giữ ngăn mở để nhập liền nhiều loại.
  // Nút trong khung trống thì thêm xong loại đầu tiên ngăn đóng cùng khung trống, trang chuyển sang form gửi giặt và nút lên đầu trang.
  const addItem = (primary: boolean) => (
    <AddSheet label="Thêm loại đồ vải" variant={primary ? 'primary' : 'small'} keepOpen={!primary} description="Danh mục đồ vải dùng chung cho cả chuỗi. Thêm xong loại nào thì loại đó có ngay trong phiếu gửi giặt.">
      <LinenItemForm />
    </AddSheet>
  );
  return (
    <div className="max-w-4xl space-y-4">
      <Link href={`/hk?property=${pid}`} className="inline-flex h-11 items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ChevronLeft className="size-4" />Buồng phòng</Link>
      <PageHeader title="Giao nhận đồ vải" description="Ghi số đồ gửi đi giặt; khi nhận về đếm đồ sạch, đồ hỏng và đồ xưởng giữ lại giặt lại. Lệch số phải ghi lý do và được báo quản lý." actions={<Link className={ui.link} href={`/hk/linen/par?property=${pid}`}>Tồn, định mức, vòng đời</Link>} add={isMgr && active.length ? addItem(false) : undefined} />
      {mine.length > 1 && <PropertyChips items={mine} active={pid} href={(id) => `/hk/linen?property=${id}`} />}
      {active.length ? <DispatchForm propertyId={pid} items={active} sisters={props.filter((p) => p.id !== pid).map((p) => ({ id: p.id, name: p.name }))} /> : (
        <EmptyState
          title="Chưa có danh mục đồ vải"
          description={isMgr ? 'Thêm các loại đồ vải của khách sạn (khăn tắm, ga giường, vỏ gối…) rồi mới ghi được phiếu gửi giặt.' : 'Nhờ quản lý thêm các loại đồ vải (khăn tắm, ga giường, vỏ gối…) rồi mới ghi được phiếu gửi giặt.'}
          action={isMgr ? addItem(true) : undefined}
        />
      )}
      {/* Chưa có danh mục và chưa có phiếu nào thì chỉ hiện một việc: thêm loại đồ vải */}
      {(active.length > 0 || rows.length > 0) && (
      <ul className="divide-y divide-border rounded-lg border border-border">
        {rows.length === 0 && <li className="p-3 text-sm text-muted-foreground">Chưa có phiếu giao nhận nào.</li>}
        {rows.map((m) => (
          <li key={m.id} className="space-y-1 p-3">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <span className="font-medium">{m.manifestNo} · {m.counterpart}</span>
              <span className={m.hasShortage ? 'text-sm font-medium text-warning' : 'text-sm text-muted-foreground'}>
                {m.status === 'DISPATCHED' ? (m.plantReceivedAt ? 'Xưởng đã nhận, chờ về' : 'Đang chuyển tới xưởng') : m.hasShortage ? `Đã nhận, thiếu ${m.totals.shortage}` : 'Đã nhận đủ'}
              </span>
            </div>
            <div className="text-xs text-muted-foreground">
              Gửi {dt(m.dispatchedAt)} bởi {m.dispatchedBy}: {m.lines.map((l) => `${l.item.name} ${l.sentQty}`).join(', ')}
              {m.plantReceivedAt && <>; xưởng nhận {dt(m.plantReceivedAt)} bởi {m.plantReceivedBy}</>}
              {m.receivedAt && <>; nhận về {dt(m.receivedAt)} bởi {m.receivedBy}: sạch {m.totals.clean}, hỏng {m.totals.damaged}{rewashOf(m) ? `, giặt lại ${rewashOf(m)}` : ''}{m.receiveNote ? `. ${m.receiveNote}` : ''}</>}
            </div>
            {m.status === 'DISPATCHED' && (
              <div className="flex flex-wrap items-start gap-2">
                {!m.plantReceivedAt && <PlantIntakeButton id={m.id} />}
                <ReceiveForm m={m} />
              </div>
            )}
          </li>
        ))}
      </ul>
      )}
    </div>
  );
}
