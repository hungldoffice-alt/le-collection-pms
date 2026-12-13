import { fmtDate, fmtDateTime } from '@lc/shared';
import { vnd, type LossReport } from './types';

const cell = 'border-b border-border px-2 py-1 align-top';

/** Bảng tổng thiệt hại: tách phần có bản tin đã xác minh (đủ chứng cứ gửi bảo hiểm) và phần chưa xác minh */
export function LossTotals({ r }: { r: LossReport }) {
  const rows: [string, keyof LossReport['verified']][] = [
    ['Phí huỷ / không đến được miễn', 'waivedFees'],
    ['Doanh thu phòng mất (huỷ / không đến do bất khả kháng)', 'lostRoomRevenue'],
    ['Giảm giá gia hạn hỗ trợ khách kẹt lại', 'distressDiscount'],
    ['Cọc giữ làm tín dụng cho lần sau', 'deferredDeposits'],
  ];
  return (
    <table className="w-full text-sm">
      <thead className="text-left text-muted-foreground"><tr><th className={cell}>Khoản</th><th className={`${cell} text-right`}>Có bản tin xác minh</th><th className={`${cell} text-right`}>Chưa xác minh</th></tr></thead>
      <tbody>
        {rows.map(([label, k]) => (
          <tr key={k}><td className={cell}>{label}</td><td className={`${cell} text-right tabular-nums`}>{vnd(String(r.verified[k]))}</td><td className={`${cell} text-right tabular-nums text-muted-foreground`}>{vnd(String(r.unverified[k]))}</td></tr>
        ))}
        <tr><td className={cell}>Số đặt phòng bị ảnh hưởng</td><td className={`${cell} text-right tabular-nums`}>{r.verified.reservations}</td><td className={`${cell} text-right tabular-nums text-muted-foreground`}>{r.unverified.reservations}</td></tr>
        <tr><td className={cell}>Chi phí điện / nước / dầu máy phát tăng so với {r.baselineDays} ngày trước</td><td className={`${cell} text-right tabular-nums`}>{vnd(r.utilitySurge)}</td><td className={cell} /></tr>
        <tr><td className={cell}>Giờ mất điện lưới (theo bản tin)</td><td className={`${cell} text-right tabular-nums`}>{r.outageHours.toLocaleString('vi-VN')}</td><td className={cell} /></tr>
      </tbody>
    </table>
  );
}

/** Chi tiết: bản tin, sự kiện, thao tác miễn giảm, điện / nước / dầu */
export function LossDetail({ r }: { r: LossReport }) {
  return (
    <div className="space-y-4">
      <section className="space-y-1">
        <h3 className="font-medium">Bản tin trong kỳ</h3>
        {r.advisories.length === 0 ? <p className="text-sm text-muted-foreground">Không có bản tin nào.</p> : (
          <table className="w-full text-xs">
            <thead className="text-left text-muted-foreground"><tr><th className={cell}>Loại</th><th className={cell}>Nội dung</th><th className={cell}>Nguồn, số hiệu</th><th className={cell}>Thời gian</th><th className={cell}>Xác minh</th></tr></thead>
            <tbody>{r.advisories.map((a) => (
              <tr key={a.id}><td className={cell}>{a.kindLabel}</td><td className={cell}>{a.title}{a.level && ` (${a.level})`}{a.forceMajeureTitle && <span className="block text-muted-foreground">Sự kiện: {a.forceMajeureTitle}</span>}</td><td className={cell}>{a.source} · {a.reference}</td><td className={`${cell} tabular-nums`}>{fmtDateTime(a.startsAt)}{a.endsAt ? ` – ${fmtDateTime(a.endsAt)}` : ''}{a.outageHours !== null && <span className="block">{a.outageHours} giờ mất điện</span>}</td><td className={cell}>{a.verifiedAt ? `${a.verifiedBy}, ${fmtDateTime(a.verifiedAt)}` : 'Chưa'}</td></tr>
            ))}</tbody>
          </table>
        )}
      </section>
      <section className="space-y-1">
        <h3 className="font-medium">Sự kiện bất khả kháng</h3>
        {r.events.length === 0 ? <p className="text-sm text-muted-foreground">Không có sự kiện nào trong kỳ.</p> : (
          <ul className="text-sm">{r.events.map((e) => <li key={e.id}>{e.title} ({fmtDate(e.startDate)}–{fmtDate(e.endDate)}) · {e.verified ? 'có bản tin đã xác minh' : 'chưa có bản tin xác minh'}</li>)}</ul>
        )}
      </section>
      <section className="space-y-1">
        <h3 className="font-medium">Thao tác miễn giảm theo sự kiện</h3>
        {r.lines.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có thao tác nào.</p> : (
          <table className="w-full text-xs">
            <thead className="text-left text-muted-foreground"><tr><th className={cell}>Lúc</th><th className={cell}>Đặt phòng</th><th className={cell}>Thao tác</th><th className={`${cell} text-right`}>Số tiền</th><th className={`${cell} text-right`}>Doanh thu phòng mất</th><th className={cell}>Lý do</th><th className={cell}>Người làm</th></tr></thead>
            <tbody>{r.lines.map((l, i) => (
              <tr key={i} className={l.verified ? '' : 'text-muted-foreground'}><td className={`${cell} tabular-nums`}>{fmtDateTime(l.at)}</td><td className={cell}>{l.reservation}</td><td className={cell}>{l.actionLabel}</td><td className={`${cell} text-right tabular-nums`}>{vnd(l.amount)}</td><td className={`${cell} text-right tabular-nums`}>{l.lostRoomRevenue === '0' ? '' : vnd(l.lostRoomRevenue)}</td><td className={cell}>{l.reason}</td><td className={cell}>{l.actor}</td></tr>
            ))}</tbody>
          </table>
        )}
      </section>
      <section className="space-y-1">
        <h3 className="font-medium">Điện / nước / dầu máy phát</h3>
        {r.utilities.length === 0 ? <p className="text-sm text-muted-foreground">Chưa nhập chỉ số trong kỳ.</p> : (
          <table className="w-full text-xs">
            <thead className="text-left text-muted-foreground"><tr><th className={cell}>Loại</th><th className={cell}>Công tơ</th><th className={`${cell} text-right`}>Thực tế</th><th className={`${cell} text-right`}>Mức bình thường</th><th className={`${cell} text-right`}>Phần tăng</th></tr></thead>
            <tbody>{r.utilities.map((u) => (
              <tr key={`${u.meter}|${u.meterCode}`}><td className={cell}>{u.meterLabel}</td><td className={cell}>{u.meterCode || '—'}</td><td className={`${cell} text-right tabular-nums`}>{vnd(u.actual)}</td><td className={`${cell} text-right tabular-nums`}>{u.baselineReadings ? vnd(u.baseline) : 'chưa có kỳ gốc'}</td><td className={`${cell} text-right tabular-nums`}>{vnd(u.surge)}</td></tr>
            ))}</tbody>
          </table>
        )}
      </section>
    </div>
  );
}
