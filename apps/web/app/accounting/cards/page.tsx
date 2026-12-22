import { fmtDate } from '@lc/shared';
import { DateInput } from '@/components/pms/date-input';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import type { Me, Property } from '@/lib/api';
import { money } from '@/lib/format';
import { api } from '@/lib/server-api';
import { SettleForm } from './cards-client';

type Row = { id: string; businessDate: string; method: 'CARD' | 'EWALLET'; account: string; reservation: string | null; cardScheme: string | null; reference: string | null; gross: string; mdrFeeEstimate: string | null; reversed: boolean; settlement: { mdrFee: string; netSettled: string; settledOn: string; bankRef: string | null } | null };
const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Phase 58: đối soát tiền thẻ, ví điện tử về ngân hàng, ghi phí thực tế */
export default async function CardsPage(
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
  const rows = await api<Row[]>(`/properties/${prop.id}/card-payments?from=${from}&to=${to}`);
  const open = rows.filter((r) => !r.settlement && !r.reversed);
  const sum = (xs: bigint[]) => xs.reduce((a, b) => a + b, 0n).toString();
  const waiting = (acct: string) => { const xs = open.filter((r) => r.account === acct); return `${xs.length} khoản · ${money(sum(xs.map((r) => BigInt(r.gross))))}`; };
  const settled = rows.filter((r) => r.settlement);
  return (
    <div className="space-y-4">
      <Link href="/accounting" className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground lg:min-h-0 hover:text-foreground"><ChevronLeft className="size-4" />Kế toán</Link>
      <PageHeader title="Đối soát thẻ, ví điện tử" description="Tiền thẻ chờ về nằm ở TK 13881, tiền ví điện tử ở TK 13882. Khi ngân hàng báo có, nhập số thực nhận: hệ thống ghi Nợ 1121 số thực nhận, Nợ 6427 phí, Có 13881 hoặc 13882 số khách trả. Khoản thu cũ đã ghi thẳng vào 1121 thì chỉ ghi thêm phần phí." />
      <PropertyChips items={visible} active={prop.id} href={(id) => `/accounting/cards?property=${id}&from=${from}&to=${to}`} />
      <form className="flex flex-wrap items-end gap-2 text-xs" action="/accounting/cards">
        <input type="hidden" name="property" value={prop.id} />
        <label>Từ ngày<DateInput name="from" defaultValue={from} /></label>
        <label>Đến ngày<DateInput name="to" defaultValue={to} /></label>
        <button className="h-9 rounded-md border border-border px-3">Xem</button>
      </form>
      <dl className="grid gap-2 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-border p-3"><dt className="text-muted-foreground">Tiền thẻ chờ về (13881)</dt><dd className="text-lg font-semibold tabular-nums">{waiting('13881')}</dd></div>
        <div className="rounded-lg border border-border p-3"><dt className="text-muted-foreground">Tiền ví chờ về (13882)</dt><dd className="text-lg font-semibold tabular-nums">{waiting('13882')}</dd></div>
        <div className="rounded-lg border border-border p-3"><dt className="text-muted-foreground">Phí ước tính chưa đối soát</dt><dd className="text-lg font-semibold tabular-nums">{money(sum(open.map((r) => BigInt(r.mdrFeeEstimate ?? '0'))))}</dd></div>
        <div className="rounded-lg border border-border p-3"><dt className="text-muted-foreground">Phí thực đã ghi sổ</dt><dd className="text-lg font-semibold tabular-nums">{money(sum(settled.map((r) => BigInt(r.settlement!.mdrFee))))}</dd></div>
      </dl>
      {rows.length === 0 ? <EmptyState title="Không có khoản thẻ, ví điện tử trong kỳ" /> : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="py-1">Ngày thu</th><th>Đặt phòng</th><th>Thẻ / ví</th><th className="text-right">Khách trả</th><th className="text-right">Phí ước tính</th><th className="text-right">Đối soát</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-border align-top">
                  <td className="py-2 tabular-nums">{fmtDate(r.businessDate)}</td>
                  <td>{r.reservation ?? '—'}</td>
                  <td>{r.method === 'EWALLET' ? 'Ví điện tử' : (r.cardScheme ?? 'Thẻ, chưa ghi loại')}{!r.account.startsWith('1388') && !r.settlement && <div className="text-xs text-muted-foreground">Đã ghi thẳng 1121</div>}{r.reference && <div className="text-xs text-muted-foreground">{r.reference}</div>}</td>
                  <td className="text-right tabular-nums">{money(r.gross)}</td>
                  <td className="text-right tabular-nums">{r.mdrFeeEstimate ? money(r.mdrFeeEstimate) : '—'}</td>
                  <td className="text-right">
                    {r.reversed ? <span className="text-muted-foreground">Đã huỷ</span>
                      : r.settlement ? <span className="text-xs">{r.gross.startsWith('-') ? 'Đã trừ' : 'Báo có'} {money(r.settlement.netSettled)} ngày {fmtDate(r.settlement.settledOn)}<br />phí {money(r.settlement.mdrFee)}{r.settlement.bankRef && ` · ${r.settlement.bankRef}`}</span>
                      : <SettleForm id={r.id} gross={r.gross} estimate={r.mdrFeeEstimate} minDate={r.businessDate} />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
