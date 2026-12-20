import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import { fmtDate, fmtDateTime } from '@lc/shared';
import { EmptyState, Money, PageHeader, Stat } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { Badge } from '@/components/ui/badge';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { CreateForm, RowActions, ScanButton } from './client';
import type { Agent, ContractLite, EContractList, EContractRow, Supplier } from './types';

const STATE_VARIANT: Record<EContractRow['state'], 'outline' | 'info' | 'warning' | 'success' | 'secondary' | 'destructive'> = {
  DRAFT: 'outline', PENDING_COUNTERPARTY_SIGN: 'info', PENDING_INTERNAL_CA_SIGN: 'warning', FULLY_SIGNED: 'success', EXPIRED: 'secondary', VOID: 'secondary',
};
const shortHash = (h: string | null) => (h ? `${h.slice(0, 10)}…` : '');

/** Phase 155: hợp đồng điện tử ký số từ xa: nháp → đối tác ký → công ty ký số → có hiệu lực → hết hạn */
export default async function EContractsPage(props0: { searchParams: Promise<{ property?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const isAdmin = me.roles.some((r) => r.role === 'ADMIN');
  const global = me.roles.some((r) => r.propertyId === null);
  const mine = props.filter((p) => p.status !== 'CLOSED' && (global || me.roles.some((r) => r.propertyId === p.id)));
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0]?.id;
  if (!pid) return <EmptyState title="Tài khoản chưa được gán cơ sở nào" />;
  const at = (roles: string[]) => isAdmin || me.roles.some((r) => roles.includes(r.role) && (r.propertyId === null || r.propertyId === pid));
  const perm = (code: string) => isAdmin || !!me.perms?.some((x) => (x.propertyId === null || x.propertyId === pid) && x.codes.includes(code));
  const canEdit = at(['SALES', 'MANAGER']) && perm('SM.ECONTRACT');
  const canSign = at(['MANAGER']) && perm('SM.ECONTRACT.SIGN');
  const [list, agents, suppliers, contracts] = await Promise.all([
    api<EContractList>(`/econtracts?propertyId=${pid}`),
    canEdit ? api<Agent[]>('/sales/agents').catch(() => [] as Agent[]) : Promise.resolve([] as Agent[]),
    canEdit ? api<Supplier[]>('/suppliers').catch(() => [] as Supplier[]) : Promise.resolve([] as Supplier[]),
    canEdit ? api<ContractLite[]>(`/properties/${pid}/contracts`).catch(() => [] as ContractLite[]) : Promise.resolve([] as ContractLite[]),
  ]);
  const s = list.summary;
  const pending = list.pendingSalesContracts.filter((c) => c.propertyId === pid);
  return (
    <div className="space-y-4">
      <Link href={`/sales?property=${pid}`} className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground lg:min-h-0 hover:text-foreground"><ChevronLeft className="size-4" />Đại lý, hợp đồng</Link>
      <PageHeader
        title="Hợp đồng điện tử"
        description={list.guard ? 'Đang bật kiểm soát: hợp đồng giá mới chỉ có hiệu lực, hạn mức công nợ chỉ tăng khi hợp đồng điện tử đã ký đủ và còn hạn.' : 'Kiểm soát hợp đồng điện tử đang tắt (ECONTRACT_GUARD=off): chỉ lưu và theo dõi hợp đồng.'}
        actions={canSign ? <ScanButton /> : undefined}
      />
      {mine.length > 1 && <PropertyChips items={mine} active={pid} href={(id) => `/sales/econtracts?property=${id}`} />}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-6">
        <Stat label="Nháp" value={s.draft} />
        <Stat label="Chờ đối tác ký" value={s.waitingCounterparty} />
        <Stat label="Chờ công ty ký số" value={s.waitingInternal} />
        <Stat label="Đang hiệu lực" value={s.signed} />
        <Stat label={`Hết hạn trong ${list.warnDays} ngày`} value={<span className={s.expiringSoon ? 'text-warning' : ''}>{s.expiringSoon}</span>} />
        <Stat label="Đã hết hạn" value={s.expired} />
      </div>
      {pending.length > 0 && (
        <section className="space-y-1 rounded-lg border border-warning/40 bg-warning/5 p-3 text-sm">
          <h2 className="font-medium">Hợp đồng giá chờ hợp đồng điện tử ký đủ</h2>
          <ul className="space-y-0.5">
            {pending.map((c) => <li key={c.id}>{c.code} · {c.agent.name} · {fmtDate(c.validFrom)} đến {fmtDate(c.validTo)}{c.eContracts.length ? ` · ${c.eContracts.map((e) => `${e.contractNo} (${e.state === 'VOID' ? 'đã huỷ' : e.state === 'EXPIRED' ? 'hết hạn' : 'đang ký'})`).join(', ')}` : ' · chưa lập hợp đồng điện tử'}</li>)}
          </ul>
        </section>
      )}
      {canEdit && (
        <details className="rounded-lg border border-border p-3" open={list.rows.length === 0}>
          <summary className="cursor-pointer text-sm font-medium">Lập hợp đồng điện tử</summary>
          <div className="mt-2"><CreateForm pid={pid} agents={agents} suppliers={suppliers} contracts={contracts} /></div>
        </details>
      )}
      {list.rows.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có hợp đồng điện tử ở cơ sở này.</p> : (
        <ul className="divide-y divide-border rounded-lg border border-border">
          {list.rows.map((c) => (
            <li key={c.id} className="space-y-1.5 p-3 text-sm">
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <span className="font-medium">{c.contractNo} · {c.title}</span>
                <span className="inline-flex items-center gap-2">
                  {c.expiringSoon && <Badge variant="warning">Còn {c.daysLeft} ngày</Badge>}
                  <Badge variant={STATE_VARIANT[c.state]}>{c.stateLabel}</Badge>
                </span>
              </div>
              <div className="text-xs text-muted-foreground">
                {c.kindLabel} · {c.counterparty ?? '-'} · hiệu lực {fmtDate(c.effectiveFrom)} đến {fmtDate(c.effectiveTo)}
                {c.creditLimit ? <> · hạn mức <Money value={c.creditLimit} />{c.paymentTermDays !== null ? `, trả trong ${c.paymentTermDays} ngày` : ''}{c.creditAppliedAt ? ' (đã áp)' : ''}</> : null}
                {c.salesContract ? ` · hợp đồng giá ${c.salesContract.code}${c.salesContract.isActive ? ' (đang hiệu lực)' : ''}` : ''}
                {c.caProviderLabel ? ` · ${c.caProviderLabel}` : ''}
              </div>
              <div className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs">
                {c.draftSha256 && <a className="underline" href={`/sales/econtracts/file?id=${c.id}&step=draft`}>Bản nháp ({shortHash(c.draftSha256)})</a>}
                {c.counterpartySha256 && <a className="underline" href={`/sales/econtracts/file?id=${c.id}&step=counterparty`}>Đối tác đã ký: {c.counterpartySignatures} chữ ký{c.counterpartySignedAt ? `, ký lúc ${fmtDateTime(c.counterpartySignedAt)}` : ''}{c.counterpartySignerName ? `, ${c.counterpartySignerName}` : ''} ({shortHash(c.counterpartySha256)})</a>}
                {c.internalSha256 && <a className="underline" href={`/sales/econtracts/file?id=${c.id}&step=internal`}>Bản ký đủ: {c.internalSignatures} chữ ký{c.internalSignedAt ? `, ký số lúc ${fmtDateTime(c.internalSignedAt)}` : ''}{c.internalSignerName ? `, ${c.internalSignerName}` : ''} ({shortHash(c.internalSha256)})</a>}
                {c.voidReason && <span className="text-muted-foreground">Huỷ: {c.voidReason}</span>}
              </div>
              <RowActions c={c} canEdit={canEdit} canSign={canSign} />
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-muted-foreground">Hệ thống đếm chữ ký số, đọc giờ ký trong tệp PDF và kiểm bản sau là bản ký tiếp đúng bản trước (không bị thay nội dung); xác thực chứng thư số do phần mềm của nhà cung cấp chữ ký số (VNPT, Viettel, FPT…) thực hiện. Mỗi lần tải tệp đều được ghi nhật ký.</p>
    </div>
  );
}
