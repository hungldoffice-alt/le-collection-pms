import Link from 'next/link';
import type { GiftVoucherList, Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { PropertyChips } from '@/components/pms/property';
import { money } from '@/lib/format';
import { cn } from '@/lib/utils';
import { LookupBox, SellForm, VoidButton } from './client';
import { dmy, STATUS_VI } from './labels';

/** Phiếu quà tặng: bán, tra cứu số dư, huỷ phiếu chưa dùng. Phiếu dùng được ở mọi cơ sở trong chuỗi khi thanh toán. */
export default async function GiftVouchersPage({ searchParams }: { searchParams: { property?: string; status?: string; q?: string } }) {
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  const global = me.roles.some((r) => r.propertyId === null);
  const mine = props.filter((p) => global || me.roles.some((r) => r.propertyId === p.id));
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0]?.id;
  if (!pid) return <p>Tài khoản chưa được gán cơ sở nào.</p>;
  const has = (code: string) => me.roles.some((r) => r.role === 'ADMIN' && (r.propertyId === null || r.propertyId === pid)) || !!me.perms?.some((p) => (p.propertyId === null || p.propertyId === pid) && p.codes.includes(code));
  const status = ['ACTIVE', 'USED', 'VOID'].includes(searchParams.status ?? '') ? searchParams.status : undefined;
  const qs = new URLSearchParams({ ...(status ? { status } : {}), ...(searchParams.q ? { q: searchParams.q } : {}) }).toString();
  const data = await api<GiftVoucherList>(`/properties/${pid}/gift-vouchers${qs ? `?${qs}` : ''}`);
  const base = `/gift-vouchers?property=${pid}`;

  return (
    <div className="space-y-4">
      {mine.length > 1 && <PropertyChips items={mine} active={pid} href={(id) => `/gift-vouchers?property=${id}`} />}
      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
        <h1 className="text-xl font-semibold">Phiếu quà tặng</h1>
        <span className="text-sm text-muted-foreground">{data.summary.activeCount} phiếu còn giá trị, tổng số dư {money(data.summary.outstanding)} ₫ (doanh thu chưa thực hiện, TK 3387)</span>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <section className="min-w-0 space-y-3">
          <form className="flex flex-wrap gap-2" action="/gift-vouchers">
            <input type="hidden" name="property" value={pid} />
            <input name="q" defaultValue={searchParams.q ?? ''} placeholder="Mã phiếu, người mua, người nhận" className="h-11 min-w-0 flex-1 rounded-md border border-input bg-card px-3 text-sm" aria-label="Tìm phiếu" />
            {status && <input type="hidden" name="status" value={status} />}
            <button className="h-11 rounded-md border border-border px-3 text-sm">Tìm</button>
          </form>
          <div className="flex flex-wrap gap-2 text-sm">
            {[undefined, 'ACTIVE', 'USED', 'VOID'].map((s) => (
              <Link key={s ?? 'all'} href={`${base}${s ? `&status=${s}` : ''}`} className={cn('rounded-full border px-3 py-1', s === status ? 'border-brand bg-brand text-brand-fg' : 'border-border')}>{s ? STATUS_VI[s] : 'Tất cả'}</Link>
            ))}
          </div>
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead className="bg-muted text-left text-xs text-muted-foreground">
                <tr><th className="px-3 py-2">Mã phiếu</th><th className="px-3 py-2">Người mua / nhận</th><th className="px-3 py-2 text-right">Mệnh giá</th><th className="px-3 py-2 text-right">Còn lại</th><th className="px-3 py-2">Hạn dùng</th><th className="px-3 py-2">Trạng thái</th><th className="px-3 py-2" /></tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.vouchers.length === 0 && <tr><td colSpan={7} className="px-3 py-6 text-center text-muted-foreground">Chưa có phiếu nào. Bán phiếu ở khung bên phải.</td></tr>}
                {data.vouchers.map((v) => (
                  <tr key={v.id} className={cn(v.status === 'VOID' && 'text-muted-foreground')}>
                    <td className="whitespace-nowrap px-3 py-2 font-mono">{v.code}</td>
                    <td className="px-3 py-2">{v.buyerName ?? '—'}{v.recipient && <span className="text-muted-foreground"> → {v.recipient}</span>}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{money(v.faceValue)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{money(v.balance)}</td>
                    <td className="whitespace-nowrap px-3 py-2">{dmy(v.expiresOn)}</td>
                    <td className="whitespace-nowrap px-3 py-2">{STATUS_VI[v.status]}{v.voidReason && <div className="text-xs">{v.voidReason}</div>}</td>
                    <td className="px-3 py-2 text-right">{v.status === 'ACTIVE' && v.balance === v.faceValue && has('POS.VOUCHER.VOID') && <VoidButton propertyId={pid} id={v.id} code={v.code} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <aside className="space-y-4">
          {has('POS.VOUCHER') && <SellForm propertyId={pid} />}
          <LookupBox propertyId={pid} />
        </aside>
      </div>
    </div>
  );
}
