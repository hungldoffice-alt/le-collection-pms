import { fmtDate } from '@lc/shared';
import { fmtDateTime } from '@lc/shared';
import { headers } from 'next/headers';
import QRCode from 'qrcode';
import Link from 'next/link';
import { INCIDENT_CATEGORY_VI, INCIDENT_STATUS_VI, type Me, type Property, type StayIncident } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader, Stat } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { LinkTabs } from '@/components/ui/link-tabs';
import { FeedbackCard, LiveRefresh, PrintButton, RequestCard, RotateButton } from './requests-client';
import { KIND_LABEL, type FeedbackBoard, type RequestBoard, type RoomQr } from './types';

const STAFF = ['FRONT_OFFICE', 'MANAGER', 'HOUSEKEEPING', 'FNB', 'SPA', 'VIEWER'];

/** Yêu cầu khách gửi từ QR trong phòng, đánh giá giữa kỳ lưu trú và tờ QR in cho từng phòng. */
type OpenIncident = StayIncident & { reservation: { code: string; status: string; checkOut: string; guest: { fullName: string } } | null };

export default async function RequestsPage({ searchParams }: { searchParams: { property?: string; tab?: string } }) {
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  const roleAt = (pid: string, roles: string[]) => me.roles.some((r) => r.role === 'ADMIN' || (roles.includes(r.role) && (r.propertyId === null || r.propertyId === pid)));
  const allowed = props.filter((p) => roleAt(p.id, STAFF));
  const pid = allowed.find((p) => p.id === searchParams.property)?.id ?? allowed[0]?.id;
  if (!pid) return <p>Tài khoản chưa được gán cơ sở nào.</p>;
  const prop = props.find((p) => p.id === pid)!;
  const isSpa = prop.kind === 'SPA';
  const canFeedback = !isSpa && roleAt(pid, ['FRONT_OFFICE', 'MANAGER']);
  const tab = searchParams.tab === 'feedback' && canFeedback ? 'feedback' : searchParams.tab === 'qr' && canFeedback ? 'qr' : searchParams.tab === 'incidents' && canFeedback ? 'incidents' : 'open';
  const bd = prop.businessDate.slice(0, 10);
  const from = new Date(Date.parse(bd) - 6 * 86_400_000).toISOString().slice(0, 10);
  const href = (o: Record<string, string>) => '/requests?' + new URLSearchParams({ property: pid, ...o }).toString();

  const [board, fb] = await Promise.all([
    api<RequestBoard>(`/properties/${pid}/guest-requests?status=${tab === 'open' ? 'open' : 'all'}`),
    canFeedback ? api<FeedbackBoard>(`/properties/${pid}/stay-feedback?from=${from}&to=${bd}`) : Promise.resolve(null),
  ]);
  const incidents = canFeedback ? await api<OpenIncident[]>(`/properties/${pid}/incidents`).catch(() => [] as OpenIncident[]) : [];

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <LiveRefresh propertyId={pid} />
      <PageHeader title="Yêu cầu khách" description={isSpa ? 'Yêu cầu đặt spa từ QR trong phòng của mọi cơ sở' : 'Khách gửi từ QR trong phòng, nhân viên nhận và báo xong ngay trên điện thoại'} />
      {allowed.length > 1 && <PropertyChips items={allowed} active={pid} href={(id) => `/requests?property=${id}`} />}
      <div className="grid grid-cols-3 gap-2">
        <Stat label="Đang chờ" value={board.summary.open} />
        <Stat label="Chưa ai nhận" value={board.summary.new} tone={board.summary.new > 0 ? 'down' : undefined} />
        {fb ? <Stat label="Điểm 7 ngày" value={fb.summary.average ?? '–'} sub={`${fb.summary.responses} đánh giá`} /> : <Stat label="Loại" value={Object.keys(board.summary.byKind).length} />}
      </div>
      {!isSpa && (
        <LinkTabs
          active={tab}
          items={[
            { key: 'open', label: 'Đang chờ', href: href({}), count: board.summary.open },
            ...(canFeedback ? [{ key: 'incidents', label: 'Sự cố', href: href({ tab: 'incidents' }), count: incidents.length }, { key: 'feedback', label: 'Đánh giá', href: href({ tab: 'feedback' }), count: fb?.summary.unhandled }, { key: 'qr', label: 'Mã QR phòng', href: href({ tab: 'qr' }) }] : []),
          ]}
        />
      )}

      {tab === 'open' &&
        (board.items.length === 0 ? (
          <EmptyState title="Không có yêu cầu đang chờ" description="Yêu cầu mới hiện ở đây ngay khi khách gửi, kèm thông báo trên màn hình." />
        ) : (
          <>
            {Object.keys(board.summary.byKind).length > 1 && (
              <p className="text-sm text-muted-foreground">{Object.entries(board.summary.byKind).map(([k, n]) => `${KIND_LABEL[k] ?? k} ${n}`).join(', ')}</p>
            )}
            <ul className="grid gap-3 sm:grid-cols-2">
              {board.items.map((r) => <RequestCard key={r.id} r={r} showProperty={isSpa} />)}
            </ul>
          </>
        ))}

      {tab === 'feedback' && fb &&
        (fb.items.length === 0 ? (
          <EmptyState title="Chưa có đánh giá trong 7 ngày" description="Khách chấm sao ở cuối trang QR trong phòng. Dưới 4 sao sẽ báo ngay cho lễ tân và quản lý." />
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {fb.items.map((f) => <FeedbackCard key={f.id} f={f} canHandle={canFeedback} />)}
          </ul>
        ))}

      {tab === 'incidents' &&
        (incidents.length === 0 ? (
          <EmptyState title="Không có sự cố chưa xử lý" description="Ghi sự cố của khách (điều hoà hỏng, ồn, dọn trễ...) ở trang đặt phòng, mục Sự cố trong kỳ ở." />
        ) : (
          <ul className="divide-y rounded-xl border bg-card text-sm">
            {incidents.map((i) => (
              <li key={i.id} className="space-y-1 p-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <Link className="font-medium underline-offset-2 hover:underline" href={`/reservations/${i.reservationId}#incidents-h`}>{i.reservation?.guest.fullName ?? i.reservationId} · {i.reservation?.code}{i.roomNumber ? ` · phòng ${i.roomNumber}` : ''}</Link>
                  <span className={i.status === 'OPEN' ? 'text-destructive' : 'text-warning'}>{INCIDENT_STATUS_VI[i.status]}</span>
                </div>
                <p>{INCIDENT_CATEGORY_VI[i.category] ?? i.category}: {i.description}</p>
                <p className="text-xs text-muted-foreground">{fmtDateTime(i.createdAt)} · {i.reportedBy}{i.reservation?.status === 'CHECKED_IN' ? ` · khách đi ${fmtDate(i.reservation.checkOut)}` : ''}</p>
              </li>
            ))}
          </ul>
        ))}

      {tab === 'qr' && <QrSheet pid={pid} canRotate={roleAt(pid, ['MANAGER'])} propertyName={prop.name} />}
    </div>
  );
}

async function QrSheet({ pid, canRotate, propertyName }: { pid: string; canRotate: boolean; propertyName: string }) {
  const rooms = await api<RoomQr[]>(`/properties/${pid}/room-qr`);
  const h = headers();
  const origin = process.env.GUEST_WEB_ORIGIN ?? `${h.get('x-forwarded-proto') ?? 'http'}://${h.get('host')}`;
  const cards = await Promise.all(rooms.filter((r) => r.kind !== 'WHOLE_VILLA').map(async (r) => ({ ...r, url: origin + r.path, svg: await QRCode.toString(origin + r.path, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#17534F' } }) })));
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
        <p className="text-sm text-muted-foreground">Mỗi phòng một mã riêng. Nếu khách cũ chụp lại QR, bấm Đổi mã rồi in lại tờ của phòng đó.</p>
        <PrintButton />
      </div>
      <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 print:grid-cols-3 print:gap-6">
        {cards.map((r) => (
          <li key={r.id} className="flex break-inside-avoid flex-col items-center gap-2 rounded-xl border bg-card p-4 text-center">
            <p className="font-display text-sm text-muted-foreground">{propertyName}</p>
            <div className="w-full max-w-40" dangerouslySetInnerHTML={{ __html: r.svg }} />
            <p className="font-display text-2xl font-semibold">Phòng {r.number}</p>
            <p className="text-xs leading-snug text-muted-foreground">Quét để gọi dịch vụ phòng<br />Scan for in-room service</p>
            {canRotate && <RotateButton roomId={r.id} number={r.number} />}
          </li>
        ))}
      </ul>
    </div>
  );
}
