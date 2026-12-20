import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { fmtDate } from '@lc/shared';
import { DateInput } from '@/components/pms/date-input';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import type { Me, Property } from '@/lib/api';
import { money } from '@/lib/format';
import { api } from '@/lib/server-api';

type Row = { reservationId: string; code: string; guest: string; status: string; checkIn: string; opening: string; received: string; refunded: string; forfeited: string; applied: string; closing: string };
type Ledger = {
  from: string; to: string; openingDate: string | null; closingDate: string | null; rows: Row[];
  totals: Record<'opening' | 'received' | 'refunded' | 'forfeited' | 'applied' | 'closing', string>;
  gl: { account: string; balance: string; difference: string; matched: boolean };
  live: { held: string; reservations: number };
};
const ISO = /^\d{4}-\d{2}-\d{2}$/;
const STATUS: Record<string, string> = { TENTATIVE: 'Tạm giữ', CONFIRMED: 'Đã xác nhận', WAITLIST: 'Chờ phòng', CHECKED_IN: 'Đang ở', CHECKED_OUT: 'Đã trả phòng', CANCELLED: 'Đã huỷ', NO_SHOW: 'Không đến' };
const COLS = [['opening', 'Đầu kỳ'], ['received', 'Nhận cọc'], ['refunded', 'Hoàn, huỷ'], ['forfeited', 'Phí huỷ, không đến'], ['applied', 'Cấn trừ khi nhận phòng'], ['closing', 'Cuối kỳ']] as const;

/** Bản sửa 5 sau đánh giá kiến trúc: sổ tiền cọc riêng theo cơ sở, đối chiếu với TK 131 đối tượng tiền cọc */
export default async function DepositLedgerPage(
  props0: { searchParams: Promise<{ property?: string; from?: string; to?: string }> }
) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  const global = me.roles.some((r) => r.propertyId === null);
  const visible = props.filter((p) => global || me.roles.some((r) => r.propertyId === p.id && ['ACCOUNTANT', 'MANAGER'].includes(r.role)));
  const prop = visible.find((p) => p.id === searchParams.property) ?? visible[0];
  if (!prop) return <EmptyState title="Phần này dành cho kế toán và quản lý" />;
  const today = new Date().toISOString().slice(0, 10);
  const to = searchParams.to && ISO.test(searchParams.to) ? searchParams.to : today;
  const from = searchParams.from && ISO.test(searchParams.from) ? searchParams.from : `${to.slice(0, 8)}01`;
  const v = await api<Ledger>(`/properties/${prop.id}/deposit-ledger?from=${from}&to=${to}`);
  return (
    <div className="space-y-4">
      <Link href="/accounting" className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground lg:min-h-0 hover:text-foreground"><ChevronLeft className="size-4" />Kế toán</Link>
      <PageHeader title="Sổ cọc, hoàn cọc" description="Cọc khách trả trước của từng đặt phòng chưa nhận phòng, hoặc đã huỷ, không đến mà chưa hoàn. Mỗi lần Kiểm toán đêm, PMS chụp sổ và kết chuyển chênh lệch trong TK 131 sang đối tượng tiền cọc, nên bảng cân đối trình bày cọc ở chỉ tiêu 312 (người mua trả tiền trước)." />
      <PropertyChips items={visible} active={prop.id} href={(id) => `/accounting/deposit-ledger?property=${id}&from=${from}&to=${to}`} />
      <form className="flex flex-wrap items-end gap-2 text-xs" action="/accounting/deposit-ledger">
        <input type="hidden" name="property" value={prop.id} />
        <label>Từ ngày<DateInput name="from" defaultValue={from} /></label>
        <label>Đến ngày<DateInput name="to" defaultValue={to} /></label>
        <button className="h-9 rounded-md border border-border px-3">Xem</button>
      </form>
      <dl className="grid gap-2 text-sm sm:grid-cols-3">
        <div className="rounded-lg border border-border p-3">
          <dt className="text-muted-foreground">Sổ cọc cuối kỳ{v.closingDate ? ` (Kiểm toán đêm ${fmtDate(v.closingDate)})` : ''}</dt>
          <dd className="text-lg font-semibold tabular-nums">{money(v.totals.closing)}</dd>
        </div>
        <div className={`rounded-lg border p-3 ${v.gl.matched ? 'border-border' : 'border-destructive'}`}>
          <dt className="text-muted-foreground">TK {v.gl.account} đối tượng tiền cọc</dt>
          <dd className="text-lg font-semibold tabular-nums">{money(v.gl.balance)}</dd>
          <dd className={`text-xs ${v.gl.matched ? 'text-muted-foreground' : 'font-medium text-destructive'}`}>{v.gl.matched ? 'Khớp với sổ cọc' : `Lệch ${money(v.gl.difference)}: kiểm tra bút toán tay vào đối tượng tiền cọc`}</dd>
        </div>
        <div className="rounded-lg border border-border p-3">
          <dt className="text-muted-foreground">Đang giữ lúc này</dt>
          <dd className="text-lg font-semibold tabular-nums">{money(v.live.held)}</dd>
          <dd className="text-xs text-muted-foreground">{v.live.reservations} đặt phòng, gồm cả phát sinh chưa qua Kiểm toán đêm</dd>
        </div>
      </dl>
      {!v.closingDate ? <EmptyState title="Chưa có lần chụp sổ cọc" description="Sổ cọc được chụp ở mỗi lần Kiểm toán đêm sau khi cập nhật." /> : v.rows.length === 0 ? <EmptyState title="Không có tiền cọc trong kỳ" /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground">
              <tr><th className="py-1">Đặt phòng</th><th>Khách</th><th>Ngày đến</th><th>Trạng thái</th>{COLS.map(([k, l]) => <th key={k} className="text-right">{l}</th>)}</tr>
            </thead>
            <tbody>
              {v.rows.map((r) => (
                <tr key={r.reservationId} className="border-t border-border">
                  <td className="py-1.5"><Link className="underline-offset-2 hover:underline" href={`/reservations/${r.reservationId}`}>{r.code}</Link></td>
                  <td>{r.guest}</td>
                  <td className="whitespace-nowrap">{r.checkIn ? fmtDate(r.checkIn) : ''}</td>
                  <td>{STATUS[r.status] ?? r.status}</td>
                  {COLS.map(([k]) => <td key={k} className="text-right tabular-nums">{r[k] === '0' ? '' : money(r[k])}</td>)}
                </tr>
              ))}
              <tr className="border-t-2 border-border font-semibold">
                <td className="py-1.5" colSpan={4}>Cộng</td>
                {COLS.map(([k]) => <td key={k} className="text-right tabular-nums">{money(v.totals[k])}</td>)}
              </tr>
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-muted-foreground">Đầu kỳ lấy từ lần chụp sổ gần nhất trước ngày {fmtDate(from)}{v.openingDate ? ` (${fmtDate(v.openingDate)})` : ''}. Cấn trừ khi nhận phòng là phần còn lại của biến động: cọc chuyển sang folio lưu trú, hoặc trừ vào phát sinh ghi trước ngày đến.</p>
    </div>
  );
}
