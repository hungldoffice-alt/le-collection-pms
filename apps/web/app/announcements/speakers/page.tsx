import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import Link from 'next/link';
import { headers } from 'next/headers';
import { fmtDateTime } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { hasPermAt } from '@/lib/perm';
import { cn } from '@/lib/utils';
import type { SpeakerRow } from '../types';
import { PairForm, SpeakerEditor } from './speakers-client';
import { ui } from '@/lib/ui';

/** Máy loa thông báo: ghép bằng mã 6 số, đặt khu vực và bộ phận, phát thử, thu hồi */
export default async function SpeakersPage(props0: { searchParams: Promise<{ property?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => hasPermAt(me, 'SYS.SPEAKER', p.id) && me.roles.some((r) => (r.role === 'MANAGER' || r.role === 'ADMIN') && (r.propertyId === null || r.propertyId === p.id)));
  if (!mine.length) return <EmptyState title="Chỉ quản lý cơ sở thêm, sửa, thu hồi máy loa" />;
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0].id;
  const speakers = await api<SpeakerRow[]>(`/properties/${pid}/speakers`).catch(() => [] as SpeakerRow[]);
  const h = await headers();
  const origin = `${h.get('x-forwarded-proto') ?? 'https'}://${h.get('x-forwarded-host') ?? h.get('host') ?? ''}`;

  return (
    <div className="max-w-5xl space-y-8">
      <PageHeader
        title="Máy loa thông báo"
        description="Máy làm loa không đăng nhập tài khoản nhân viên: máy tự xin mã 6 số, bạn nhập mã ở đây để nhận máy về cơ sở. Máy chỉ nghe được thông báo của chính nó."
        actions={<Link href={`/announcements?property=${pid}`} className="text-sm font-medium text-primary underline-offset-2 hover:underline">Phát thông báo</Link>}
      />
      {mine.length > 1 && (
        <FilterForm className="flex flex-wrap items-center gap-2 text-sm">
          <PropertyGate name="property"><select name="property" aria-label="Cơ sở" defaultValue={pid} className="rounded-md border border-border bg-background px-2 py-1">{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></PropertyGate>
        </FilterForm>
      )}

      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-labelledby="pair-h" className="space-y-2">
          <h2 id="pair-h" className="text-base font-semibold">Thêm loa</h2>
          <PairForm pid={pid} />
        </section>
        <section aria-labelledby="howto-h" className="space-y-2 text-sm">
          <h2 id="howto-h" className="text-base font-semibold">Dựng một loa</h2>
          <ol className="list-decimal space-y-1.5 pl-5">
            <li>Máy tính nhỏ, TV box Android hoặc điện thoại cũ, cắm dây âm thanh vào ampli hoặc loa có nguồn. Cắm sạc, tắt chế độ ngủ.</li>
            <li>Mở Chrome hoặc Edge, vào <span className="font-mono">{origin}/loa</span>. Màn hình hiện mã 6 số.</li>
            <li>Nhập mã ở ô bên cạnh, đặt tên, chọn khu vực và bộ phận.</li>
            <li>Trên máy loa bấm “Bắt đầu phát” một lần (trình duyệt cần một lần chạm mới cho phát tiếng). Mỗi lần khởi động lại máy cũng bấm lại một lần.</li>
            <li>Cài giọng tiếng Việt nếu màn hình loa báo chưa có. Windows: Cài đặt, Thời gian và ngôn ngữ, Giọng nói, thêm Tiếng Việt (giọng An). Android: Dịch vụ giọng nói của Google, tải gói Tiếng Việt. Apple: giọng Linh.</li>
            <li>Bấm Phát thử để kiểm tra.</li>
          </ol>
          <p className="text-muted-foreground">Giọng đọc chạy ngay trên máy loa, chữ không gửi ra ngoài. Giọng có chữ “Online” của Edge gửi chữ lên máy chủ Microsoft nên loa không tự chọn.</p>
        </section>
      </div>

      <section aria-labelledby="list-h" className="space-y-2">
        <h2 id="list-h" className="text-base font-semibold">Loa đã ghép ({speakers.length})</h2>
        {speakers.length === 0 ? <p className={ui.empty}>Chưa có loa nào.</p> : (
          <ul className="space-y-2">
            {speakers.map((s) => (
              <li key={s.id} className="rounded-xl border bg-card p-3 text-sm">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-medium">{s.name}</span>
                  <span className={cn('inline-flex items-center gap-1.5 text-xs', s.online ? 'text-success' : 'text-muted-foreground')}>
                    <span aria-hidden className={cn('size-2 rounded-full', s.online ? 'bg-success' : 'bg-muted-foreground/40')} />
                    {s.online ? 'Đang nối' : s.lastSeenAt ? `Mất nối từ ${fmtDateTime(s.lastSeenAt)}` : 'Chưa mở trang loa'}
                  </span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {s.area === 'GUEST' ? 'Khu khách' : 'Khu nhân viên'} · {s.departmentLabels.join(', ')} · {s.voiceOk === null ? 'chưa báo giọng đọc' : s.voiceOk ? `giọng ${s.voiceName}` : 'chưa có giọng tiếng Việt'} · ghép bởi {s.pairedBy} {fmtDateTime(s.pairedAt)}
                </p>
                <SpeakerEditor pid={pid} s={s} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
