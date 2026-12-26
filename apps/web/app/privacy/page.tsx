import type { Me, PrivacyGuest, Property } from '@/lib/api';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { api } from '@/lib/server-api';
import { GuestRow, PrivacyRequests, RetentionPanel } from './privacy-client';
import type { PrivacyRequestRow } from './types';

/** Quyền của khách theo Luật Bảo vệ dữ liệu cá nhân: tra cứu, xuất dữ liệu, đồng ý, ẩn danh. Dành cho quản lý. */
export default async function PrivacyPage(props: { searchParams: Promise<{ q?: string }> }) {
  const searchParams = await props.searchParams;
  const me = await api<Me>('/auth/me');
  const isAdmin = me.roles.some((r) => r.role === 'ADMIN');
  if (!isAdmin && !me.roles.some((r) => r.role === 'MANAGER')) return <p>Chỉ quản lý xử lý yêu cầu về dữ liệu cá nhân.</p>;
  const q = searchParams.q?.trim() ?? '';
  const requests = await api<PrivacyRequestRow[]>('/privacy/requests').catch(() => null);
  const guests = q.length >= 2 ? await api<PrivacyGuest[]>(`/privacy/guests?q=${encodeURIComponent(q)}`) : null;
  const names = guests?.length ? Object.fromEntries((await api<Property[]>('/properties')).map((p) => [p.id, p.name])) : {};
  return (
    <div className="max-w-5xl space-y-4">
      <div>
        <h1 className="font-display text-2xl font-semibold leading-tight sm:text-3xl">Dữ liệu cá nhân khách</h1>
        <p className="text-sm text-muted-foreground">Xử lý yêu cầu của khách: xem và xuất dữ liệu PMS đang giữ, rút lại đồng ý, xoá (ẩn danh). Ẩn danh giữ lại số tiền, ngày ở và quốc tịch vì chứng từ kế toán phải lưu đủ thời hạn; mọi thao tác đều ghi nhật ký.</p>
      </div>
      {requests && (
        <section className="space-y-2">
          <h2 className="font-medium">Yêu cầu của khách (hạn 72 giờ)</h2>
          <PrivacyRequests rows={requests} />
        </section>
      )}
      <form className="flex gap-2">
        <input name="q" defaultValue={q} placeholder="Tên, số điện thoại, email, số giấy tờ hoặc mã đặt phòng" aria-label="Tên, số điện thoại, email, số giấy tờ hoặc mã đặt phòng" className={cn(ui.input, 'max-w-md')} />
        <button className={ui.primary}>Tìm</button>
      </form>
      {guests && (
        guests.length ? (
          <div className="space-y-2">{guests.map((g) => <GuestRow key={g.id} g={g} names={names} />)}</div>
        ) : (
          <p className="text-sm text-muted-foreground">Không tìm thấy khách nào trong các cơ sở anh/chị quản lý.</p>
        )
      )}
      {isAdmin && <RetentionPanel />}
    </div>
  );
}
