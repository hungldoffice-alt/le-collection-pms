import type { Metadata } from 'next';
import { api, ApiError } from '@/lib/server-api';
import { Alert } from '@/components/ui/alert';
import { PrintDocument } from '@/components/pms/print-document';

export const metadata: Metadata = { title: 'Hồ sơ khiếu nại thẻ · Le Collection', robots: { index: false, follow: false } };

type Evidence = {
  generatedAt: string; generatedBy: string;
  property: { name: string; address: string | null };
  reservation: { code: string; status: string; channel: string; agent: string | null; createdAt: string; checkIn: string; checkOut: string; adults: number; children: number; rooms: { room: string; type: string; ratePerNight: string }[]; actualCheckIn: string | null; actualCheckOut: string | null };
  guest: { fullName: string; nationality: string | null; idType: string | null; idNumber: string | null; email: string | null; phone: string | null };
  terms: { ratePlan: string; refundable: boolean; policy: string } | null;
  keys: { roomNumber: string; kind: string; provider: string; validFrom: string; validUntil: string; issuedAt: string; issuedBy: string; revokedAt: string | null; revokeReason: string | null }[];
  folios: { label: string; lines: { date: string; description: string; department: string; type: string; gross: string }[]; payments: { date: string; at: string; method: string; cardScheme: string | null; reference: string | null; amount: string; by: string }[] }[];
  timeline: { at: string; actor: string; action: string; actorType: string }[];
  notes: string[];
};
const n = (v: string) => Number(v).toLocaleString('vi-VN');
const cell = 'border-b border-border px-2 py-1 align-top';
const ACTION_VI: Record<string, string> = {
  'reservation.create': 'Tạo đặt phòng', 'reservation.check_in': 'Nhận phòng', 'reservation.check_out': 'Trả phòng', 'reservation.cancel': 'Huỷ đặt phòng',
  'reservation.update': 'Sửa đặt phòng', 'folio.pay': 'Thu tiền', 'folio.post': 'Ghi phí', 'folio.void': 'Huỷ phí', 'guest.update': 'Sửa hồ sơ khách',
};

/** Phase 58: hồ sơ chứng cứ gửi ngân hàng khi khách khiếu nại giao dịch thẻ (chargeback). Giấy tờ, email, điện thoại, số thẻ đều che. */
/** Trạng thái đặt phòng trên hồ sơ gửi ngân hàng: tiếng Việt kèm tiếng Anh, không để mã CHECKED_IN (rà giao diện 26/12, C9) */
const RES_STATUS: Record<string, string> = { TENTATIVE: 'Tạm giữ / Tentative', CONFIRMED: 'Đã xác nhận / Confirmed', WAITLIST: 'Chờ phòng / Waitlisted', CHECKED_IN: 'Đã nhận phòng / Checked in', CHECKED_OUT: 'Đã trả phòng / Checked out', CANCELLED: 'Đã huỷ / Cancelled', NO_SHOW: 'Không đến / No-show' };

export default async function ChargebackPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  let e: Evidence;
  let pid: string;
  try {
    const [ev, ov] = await Promise.all([api<Evidence>(`/reservations/${params.id}/chargeback-evidence`), api<{ property: { id: string } }>(`/reservations/${params.id}/overview`)]);
    e = ev;
    pid = ov.property.id;
  } catch (err) {
    return <Alert variant="destructive">{err instanceof ApiError && err.status === 403 ? 'Tài khoản của bạn chưa được cấp quyền lập hồ sơ tranh chấp thẻ. Việc này dành cho kế toán và quản lý.' : 'Không tải được đặt phòng.'}</Alert>;
  }
  const r = e.reservation;
  return (
    <PrintDocument propertyId={pid} title="Hồ sơ phản hồi khiếu nại giao dịch thẻ" titleEn="Chargeback response evidence" docNo={r.code} date={new Date().toISOString().slice(0, 10)} signatures={['Người lập / Prepared by', 'Kế toán trưởng / Chief accountant', 'Giám đốc / General manager']}>
      <section className="space-y-1">
        <h2 className="font-semibold">1. Đặt phòng / Reservation</h2>
        <dl className="grid grid-cols-2 gap-x-6 gap-y-1">
          <div><dt className="text-xs text-muted-foreground">Khách / Guest</dt><dd className="font-medium">{e.guest.fullName}{e.guest.nationality && ` (${e.guest.nationality})`}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Giấy tờ / ID</dt><dd>{e.guest.idType ?? '—'} {e.guest.idNumber ?? ''}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Liên hệ / Contact</dt><dd>{[e.guest.email, e.guest.phone].filter(Boolean).join(' · ') || '—'}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Kênh / Channel</dt><dd>{r.channel}{r.agent && ` · ${r.agent}`} · tạo lúc / created {r.createdAt}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Đến – Đi / Arrival – Departure</dt><dd className="tabular-nums">{r.checkIn} – {r.checkOut} · {r.adults} NL{r.children ? `, ${r.children} TE` : ''}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Phòng / Rooms</dt><dd>{r.rooms.map((x) => `${x.room} ${x.type} (${n(x.ratePerNight)})`).join(', ')}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Nhận phòng thực tế / Actual check-in</dt><dd className="tabular-nums">{r.actualCheckIn ?? 'không ghi nhận / not recorded'}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Trả phòng thực tế / Actual check-out</dt><dd className="tabular-nums">{r.actualCheckOut ?? 'không ghi nhận / not recorded'}</dd></div>
          <div><dt className="text-xs text-muted-foreground">Trạng thái / Status</dt><dd>{RES_STATUS[r.status] ?? r.status}</dd></div>
        </dl>
      </section>

      <section className="space-y-1">
        <h2 className="font-semibold">2. Điều kiện giá, huỷ / Rate &amp; cancellation terms</h2>
        {e.terms ? <p>{e.terms.ratePlan}: {e.terms.policy}</p> : <p>Không gắn mã giá / No rate plan attached.</p>}
      </section>

      <section className="space-y-1">
        <h2 className="font-semibold">3. Thẻ phòng / Room keys</h2>
        {e.keys.length === 0 ? <p>Không có bản ghi / None recorded.</p> : (
          <div className="overflow-x-auto"><table className="w-full text-xs">
            <thead className="text-left text-muted-foreground"><tr><th className={cell}>Phòng</th><th className={cell}>Cấp lúc / Issued</th><th className={cell}>Hiệu lực / Valid</th><th className={cell}>Thu hồi / Revoked</th></tr></thead>
            <tbody>{e.keys.map((k, i) => <tr key={i}><td className={cell}>{k.roomNumber} ({k.kind})</td><td className={cell}>{k.issuedAt} · {k.issuedBy}</td><td className={cell}>{k.validFrom} – {k.validUntil}</td><td className={cell}>{k.revokedAt ? `${k.revokedAt}${k.revokeReason ? ` · ${k.revokeReason}` : ''}` : '—'}</td></tr>)}</tbody>
          </table></div>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="font-semibold">4. Folio và thanh toán / Folio &amp; payments</h2>
        {e.folios.map((f, i) => (
          <div key={i} className="space-y-1">
            <h3 className="text-sm font-medium">{f.label}</h3>
            <div className="overflow-x-auto"><table className="w-full text-xs">
              <thead className="text-left text-muted-foreground"><tr><th className={cell}>Ngày / Date</th><th className={cell}>Nội dung / Description</th><th className={`${cell} text-right`}>VND</th></tr></thead>
              <tbody>
                {f.lines.map((l, j) => <tr key={j}><td className={`${cell} tabular-nums`}>{l.date}</td><td className={cell}>{l.description}</td><td className={`${cell} text-right tabular-nums`}>{n(l.gross)}</td></tr>)}
                {f.payments.map((p, j) => <tr key={'p' + j} className="text-muted-foreground"><td className={`${cell} tabular-nums`}>{p.at}</td><td className={cell}>Thanh toán / Payment {p.method}{p.cardScheme && ` ${p.cardScheme}`}{p.reference && ` · ${p.reference}`} · {p.by}</td><td className={`${cell} text-right tabular-nums`}>−{n(p.amount)}</td></tr>)}
              </tbody>
            </table></div>
          </div>
        ))}
      </section>

      <section className="space-y-1">
        <h2 className="font-semibold">5. Nhật ký hệ thống / System audit trail</h2>
        <div className="overflow-x-auto"><table className="w-full text-xs">
          <tbody>{e.timeline.map((t, i) => <tr key={i}><td className={`${cell} tabular-nums`}>{t.at}</td><td className={cell}>{ACTION_VI[t.action] ?? t.action}</td><td className={cell}>{t.actorType === 'GUEST' ? 'khách / guest' : t.actor}</td></tr>)}</tbody>
        </table></div>
      </section>

      <section className="space-y-1 text-xs text-muted-foreground">
        {e.notes.map((x) => <p key={x}>{x}</p>)}
        <p>Lập lúc / Generated {e.generatedAt} bởi / by {e.generatedBy}. Số giấy tờ, email, điện thoại và số thẻ đã được che / ID, contact and card numbers are masked.</p>
      </section>
    </PrintDocument>
  );
}
