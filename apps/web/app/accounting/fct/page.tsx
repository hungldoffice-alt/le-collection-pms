import { AddSheet } from '@/components/pms/add-sheet';
import { fmtDate } from '@lc/shared';
import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import type { Me, Property } from '@/lib/api';
import { money } from '@/lib/format';
import { api } from '@/lib/server-api';
import { AgentFctRow, FctInvoiceForm, type FctAgent } from './fct-client';

type Group = { agent: string; agentCode: string; propertyId: string; entries: number; commission: string; citBase: string; cit: string; vatBase: string; vat: string; total: string };
type Entry = { id: string; sourceRef: string; propertyId: string; postingDate: string; commission: string; cit: string; vat: string; grossUp: boolean; agent: { code: string } };
type Schedule = { month: string; rows: Group[]; totals: { commission: string; cit: string; vat: string; total: string }; entries: Entry[] };

/** Phase 59: thuế nhà thầu nước ngoài (VAT + TNDN) trên hoa hồng OTA không có pháp nhân tại Việt Nam */
export default async function FctPage(props0: { searchParams: Promise<{ month?: string }> }) {
  const searchParams = await props0.searchParams;
  const month = searchParams.month && /^\d{4}-\d{2}$/.test(searchParams.month) ? searchParams.month : new Date().toISOString().slice(0, 7);
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  const global = me.roles.some((r) => r.propertyId === null);
  const fin = props.filter((p) => global || me.roles.some((r) => r.propertyId === p.id && ['ACCOUNTANT', 'MANAGER'].includes(r.role)));
  if (fin.length === 0) return <EmptyState title="Phần này dành cho kế toán và quản lý" />;
  const [sch, agents] = await Promise.all([api<Schedule>(`/fct/schedule?month=${month}`), api<FctAgent[]>('/sales/agents')]);
  const name = (id: string) => props.find((p) => p.id === id)?.name ?? id;
  const [y, m] = month.split('-').map(Number);
  const prev = new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 7);
  const next = new Date(Date.UTC(y, m, 1)).toISOString().slice(0, 7);
  const label = (ym: string) => `${ym.slice(5)}/${ym.slice(0, 4)}`;
  return (
    <div className="space-y-4">
      <Link href="/accounting" className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground lg:min-h-0 hover:text-foreground"><ChevronLeft className="size-4" />Kế toán</Link>
      <PageHeader title="Thuế nhà thầu" description="Hoa hồng trả cho OTA nước ngoài (không có pháp nhân tại Việt Nam) chịu thuế nhà thầu: VAT 5% (Nợ 1331 / Có 33311) và TNDN 5% (Nợ 6417 / Có 3338). Khi gộp thuế, cơ sở tính = hoa hồng ÷ (1 − tỷ lệ). Hệ thống ghi tự động khi trích hoa hồng hoặc ghi hoá đơn; bảng dưới dùng để lập tờ khai 01/NTNN." />
      <div className="flex items-center gap-2 text-sm">
        <Link className="rounded-md border border-border px-3 py-1" href={`/accounting/fct?month=${prev}`}>Tháng {label(prev)}</Link>
        <span className="font-medium">Tháng {label(month)}</span>
        <Link className="rounded-md border border-border px-3 py-1" href={`/accounting/fct?month=${next}`}>Tháng {label(next)}</Link>
      </div>
      <section className="space-y-2">
        <h2 className="font-medium">Bảng kê theo đối tác và cơ sở</h2>
        {sch.rows.length === 0 ? <EmptyState title="Không có khoản thuế nhà thầu trong tháng" /> : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="text-left text-muted-foreground"><tr><th className="py-1 max-lg:min-w-[9rem]">Đối tác</th><th>Cơ sở</th><th className="text-right">Số bút toán</th><th className="text-right">Hoa hồng</th><th className="text-right">Cơ sở TNDN</th><th className="text-right">TNDN</th><th className="text-right">Cơ sở VAT</th><th className="text-right">VAT</th><th className="text-right">Phải nộp</th></tr></thead>
              <tbody>
                {sch.rows.map((g) => (
                  <tr key={g.agentCode + g.propertyId} className="border-t border-border tabular-nums">
                    <td className="py-2">{g.agentCode}<div className="text-xs text-muted-foreground">{g.agent}</div></td>
                    <td>{name(g.propertyId)}</td>
                    <td className="text-right">{g.entries}</td>
                    <td className="text-right">{money(g.commission)}</td>
                    <td className="text-right">{money(g.citBase)}</td>
                    <td className="text-right">{money(g.cit)}</td>
                    <td className="text-right">{money(g.vatBase)}</td>
                    <td className="text-right">{money(g.vat)}</td>
                    <td className="text-right font-medium">{money(g.total)}</td>
                  </tr>
                ))}
                <tr className="border-t-2 border-border font-semibold tabular-nums">
                  <td className="py-2" colSpan={3}>Cộng</td>
                  <td className="text-right">{money(sch.totals.commission)}</td><td /><td className="text-right">{money(sch.totals.cit)}</td><td /><td className="text-right">{money(sch.totals.vat)}</td><td className="text-right">{money(sch.totals.total)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        )}
        {sch.entries.length > 0 && (
          <details className="text-xs">
            <summary className="cursor-pointer text-muted-foreground">Chi tiết {sch.entries.length} bút toán</summary>
            <ul className="mt-1 space-y-0.5">{sch.entries.map((e) => <li key={e.id} className="tabular-nums">{fmtDate(e.postingDate)} · {e.agent.code} · {name(e.propertyId)} · {e.sourceRef} · hoa hồng {money(e.commission)} · TNDN {money(e.cit)} · VAT {money(e.vat)}</li>)}</ul>
          </details>
        )}
      </section>
      <section className="space-y-2">
        <h2 className="font-medium">Ghi hoá đơn hoa hồng</h2>
        <p className="text-xs text-muted-foreground">Dùng khi OTA gửi hoá đơn hoa hồng tháng (không trích theo từng đặt phòng). Mỗi số hoá đơn chỉ ghi một lần.</p>
        <AddSheet label="Ghi hoá đơn hoa hồng"><FctInvoiceForm agents={agents.filter((a) => a.isForeign)} properties={fin.map((p) => ({ id: p.id, name: p.name }))} /></AddSheet>
      </section>
      <section className="space-y-2">
        <h2 className="font-medium">Đối tác nước ngoài</h2>
        <p className="text-xs text-muted-foreground">Chỉ đối tác được đánh dấu nước ngoài mới tính thuế nhà thầu. Tỷ lệ mặc định VAT 5%, TNDN 5% cho dịch vụ; kế toán kiểm lại theo hợp đồng.</p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="py-1">Đối tác</th><th><span className="sr-only">Thao tác</span></th><th>VAT %</th><th>TNDN %</th><th><span className="sr-only">Thao tác</span></th><th><span className="sr-only">Thao tác</span></th></tr></thead>
            <tbody>{agents.map((a) => <AgentFctRow key={a.id} a={a} />)}</tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
