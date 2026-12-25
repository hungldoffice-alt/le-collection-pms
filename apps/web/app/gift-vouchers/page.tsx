import { AddSheet } from '@/components/pms/add-sheet';
import Link from 'next/link';
import { VOUCHER_KIND_LABEL } from '@lc/shared';
import type { GiftVoucherList, Me, Property, VoucherBreakageReport } from '@/lib/api';
import { api } from '@/lib/server-api';
import { PropertyChips } from '@/components/pms/property';
import { money } from '@/lib/format';
import { cn } from '@/lib/utils';
import { LookupBox, ReinstateButton, SellForm, VoidButton } from './client';
import { dmy, STATUS_VI } from './labels';

/** Phiếu quà tặng: bán, tra cứu số dư, huỷ phiếu chưa dùng. Phiếu dùng được ở mọi cơ sở trong chuỗi khi thanh toán. */
export default async function GiftVouchersPage(
  props0: { searchParams: Promise<{ property?: string; status?: string; q?: string; view?: string }> }
) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  const global = me.roles.some((r) => r.propertyId === null);
  const mine = props.filter((p) => global || me.roles.some((r) => r.propertyId === p.id));
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0]?.id;
  if (!pid) return <p>Tài khoản chưa được gán cơ sở nào.</p>;
  const has = (code: string) => me.roles.some((r) => r.role === 'ADMIN' && (r.propertyId === null || r.propertyId === pid)) || !!me.perms?.some((p) => (p.propertyId === null || p.propertyId === pid) && p.codes.includes(code));
  const status = ['ACTIVE', 'USED', 'VOID', 'EXPIRED'].includes(searchParams.status ?? '') ? searchParams.status : undefined;
  const canFin = has('FIN.VOUCHER');
  const breakageView = canFin && searchParams.view === 'breakage';
  const org = props.find((p) => p.id === pid)?.organizationId ?? null;
  const outlets = props.filter((p) => (p.organizationId ?? null) === org && p.status !== 'CLOSED').map((p) => ({ id: p.id, name: p.name }));
  const qs = new URLSearchParams({ ...(status ? { status } : {}), ...(searchParams.q ? { q: searchParams.q } : {}) }).toString();
  const data = await api<GiftVoucherList>(`/properties/${pid}/gift-vouchers${qs ? `?${qs}` : ''}`);
  const base = `/gift-vouchers?property=${pid}`;

  return (
    <div className="space-y-4">
      {mine.length > 1 && <PropertyChips items={mine} active={pid} href={(id) => `/gift-vouchers?property=${id}`} />}
      <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
        <h1 className="font-display text-2xl font-semibold leading-tight sm:text-3xl">Phiếu quà tặng</h1>
        <span className="text-sm text-muted-foreground">{data.summary.activeCount} phiếu còn giá trị, tổng số dư {money(data.summary.outstanding)} ₫ (doanh thu chưa thực hiện, TK 3387){!!data.summary.expiredCount && `; ${data.summary.expiredCount} phiếu hết hạn đã ghi thu nhập ${money(data.summary.breakage ?? '0')} ₫`}</span>
      </div>
      {canFin && (
        <div className="flex gap-2 text-sm">
          <Link href={base} className={cn('rounded-md border px-3 py-1', !breakageView ? 'border-brand bg-brand text-brand-fg' : 'border-border')}>Danh sách phiếu</Link>
          <Link href={`${base}&view=breakage`} className={cn('rounded-md border px-3 py-1', breakageView ? 'border-brand bg-brand text-brand-fg' : 'border-border')}>Hết hạn và ghi nhận thu nhập</Link>
        </div>
      )}
      {breakageView ? <Breakage pid={pid} /> : (

      <div className="grid gap-4 lg:grid-cols-[1fr_340px]">
        <section className="min-w-0 space-y-3">
          <form className="flex flex-wrap gap-2">
            <input type="hidden" name="property" value={pid} />
            <input name="q" defaultValue={searchParams.q ?? ''} placeholder="Mã phiếu, người mua, người nhận" className="h-11 min-w-0 flex-1 rounded-md border border-input bg-card px-3 text-sm" aria-label="Tìm phiếu" />
            {status && <input type="hidden" name="status" value={status} />}
            <button className="h-11 rounded-md border border-border px-3 text-sm">Tìm</button>
          </form>
          <div className="flex flex-wrap gap-2 text-sm">
            {[undefined, 'ACTIVE', 'USED', 'EXPIRED', 'VOID'].map((s) => (
              <Link key={s ?? 'all'} href={`${base}${s ? `&status=${s}` : ''}`} className={cn('rounded-full border px-3 py-1', s === status ? 'border-brand bg-brand text-brand-fg' : 'border-border')}>{s ? STATUS_VI[s] : 'Tất cả'}</Link>
            ))}
          </div>
          <div className="overflow-x-auto rounded-lg border border-border">
            <table className="w-full text-sm">
              <thead className="bg-muted text-left text-xs text-muted-foreground">
                <tr><th className="px-3 py-2">Mã phiếu</th><th className="px-3 py-2">Người mua / nhận</th><th className="px-3 py-2 text-right">Mệnh giá</th><th className="px-3 py-2 text-right">Còn lại</th><th className="px-3 py-2">Hạn dùng</th><th className="px-3 py-2">Trạng thái</th><th className="px-3 py-2"><span className="sr-only">Thao tác</span></th></tr>
              </thead>
              <tbody className="divide-y divide-border">
                {data.vouchers.length === 0 && <tr><td colSpan={7} className="px-3 py-6 text-center text-muted-foreground">Chưa có phiếu nào. Bán phiếu ở khung bên phải.</td></tr>}
                {data.vouchers.map((v) => (
                  <tr key={v.id} className={cn(v.status === 'VOID' && 'text-muted-foreground')}>
                    <td className="whitespace-nowrap px-3 py-2 font-mono">{v.code}{v.kind === 'SERVICE_PACKAGE' && <div className="max-w-[14rem] whitespace-normal font-sans text-xs text-muted-foreground">{VOUCHER_KIND_LABEL.SERVICE_PACKAGE}: {v.serviceName}</div>}</td>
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
          {has('POS.VOUCHER') && <AddSheet variant="primary" label="Bán phiếu quà tặng"><SellForm propertyId={pid} outlets={outlets} /></AddSheet>}
          <LookupBox propertyId={pid} />
        </aside>
      </div>
      )}
    </div>
  );
}

/** Phase 150: phiếu hết hạn đã ghi nhận thu nhập (Nợ 3387 / Có TK thu nhập) từ đầu năm, và phiếu sắp hết hạn trong 30 ngày */
async function Breakage({ pid }: { pid: string }) {
  const r = await api<VoucherBreakageReport>(`/properties/${pid}/gift-vouchers/breakage`);
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <section className="space-y-2">
        <h2 className="font-semibold">Đã hết hạn, ghi nhận thu nhập (TK {r.account})</h2>
        <p className="text-sm text-muted-foreground">Từ {dmy(r.from)} đến {dmy(r.to)}: {r.expired.length} phiếu, {money(r.totalBreakage)} ₫. Kiểm toán đêm ghi tự động sau ngày hết hạn.</p>
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted text-left text-xs text-muted-foreground"><tr><th className="px-3 py-2">Mã phiếu</th><th className="px-3 py-2">Hết hạn</th><th className="px-3 py-2 text-right">Ghi thu nhập</th><th className="px-3 py-2">Chứng từ</th><th className="px-3 py-2"><span className="sr-only">Thao tác</span></th></tr></thead>
            <tbody className="divide-y divide-border">
              {r.expired.length === 0 && <tr><td colSpan={5} className="px-3 py-6 text-center text-muted-foreground">Chưa có phiếu nào hết hạn trong kỳ.</td></tr>}
              {r.expired.map((v) => (
                <tr key={v.id}>
                  <td className="whitespace-nowrap px-3 py-2 font-mono">{v.code}{v.serviceName && <div className="max-w-[14rem] whitespace-normal font-sans text-xs text-muted-foreground">{v.serviceName}</div>}</td>
                  <td className="whitespace-nowrap px-3 py-2">{dmy(v.expiresOn)}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{money(v.breakage)}</td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs">{v.voucherNo ?? '—'}{v.breakageOn && ` · ${dmy(v.breakageOn)}`}</td>
                  <td className="px-3 py-2 text-right"><ReinstateButton propertyId={pid} id={v.id} code={v.code} amount={v.breakage} minDate={r.businessDate} /></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="space-y-2">
        <h2 className="font-semibold">Sắp hết hạn (30 ngày tới)</h2>
        <p className="text-sm text-muted-foreground">{r.expiringSoon.length} phiếu còn {money(r.expiringBalance)} ₫. Nhắc khách dùng trước hạn.</p>
        <div className="overflow-x-auto rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead className="bg-muted text-left text-xs text-muted-foreground"><tr><th className="px-3 py-2">Mã phiếu</th><th className="px-3 py-2">Người nhận</th><th className="px-3 py-2 text-right">Còn lại</th><th className="px-3 py-2">Hạn</th></tr></thead>
            <tbody className="divide-y divide-border">
              {r.expiringSoon.length === 0 && <tr><td colSpan={4} className="px-3 py-6 text-center text-muted-foreground">Không có phiếu sắp hết hạn.</td></tr>}
              {r.expiringSoon.map((v) => (
                <tr key={v.id}>
                  <td className="whitespace-nowrap px-3 py-2 font-mono">{v.code}</td>
                  <td className="px-3 py-2">{v.recipient ?? '—'}</td>
                  <td className="px-3 py-2 text-right tabular-nums">{money(v.balance)}</td>
                  <td className="whitespace-nowrap px-3 py-2">{dmy(v.expiresOn)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
