import { AddSheet } from '@/components/pms/add-sheet';
import { fmtDate, RISK_DOMAIN_LABEL, RISK_LEVEL_LABEL, riskLevel, type RiskDomain, type RiskLevel } from '@lc/shared';
import Link from 'next/link';
import { EmptyState, PageHeader, Stat } from '@/components/pms/layout';
import { Badge } from '@/components/ui/badge';
import type { Me } from '@/lib/api';
import { api } from '@/lib/server-api';
import { cn } from '@/lib/utils';
import { RiskForm, RiskReview } from './client';
import type { Indicator, RiskView, Summary } from './types';
import { ui } from '@/lib/ui';

const LEVEL_BG: Record<RiskLevel, string> = { LOW: 'bg-success/15', MEDIUM: 'bg-warning/20', HIGH: 'bg-warning/45', CRITICAL: 'bg-destructive/30' };
const LEVEL_BADGE = { LOW: 'success', MEDIUM: 'secondary', HIGH: 'warning', CRITICAL: 'destructive' } as const;
const LEVELS: RiskLevel[] = ['LOW', 'MEDIUM', 'HIGH', 'CRITICAL'];
const SCALE = [1, 2, 3, 4, 5];

/** Lưới 5×5: cột là khả năng (1 → 5), hàng là mức ảnh hưởng (5 ở trên); màu theo vùng điểm, số trong ô là số rủi ro */
function HeatMap({ s }: { s: Summary }) {
  const at = (impact: number, likelihood: number) => s.indicators.filter((x) => x.impact === impact && x.likelihood === likelihood);
  return (
    <figure className="space-y-2">
      <div className="flex items-stretch gap-2">
        <div className="flex w-5 items-center justify-center"><span className="-rotate-90 whitespace-nowrap text-xs text-muted-foreground">Mức ảnh hưởng</span></div>
        <div className="min-w-0 flex-1">
          <div className="grid grid-cols-[1.5rem_repeat(5,minmax(0,1fr))] gap-0.5">
            {[...SCALE].reverse().map((imp) => (
              <div key={imp} className="contents">
                <div className="flex items-center justify-center text-xs tabular-nums text-muted-foreground">{imp}</div>
                {SCALE.map((lik) => {
                  const items = at(imp, lik);
                  const lvl = riskLevel(imp * lik);
                  return (
                    <div key={lik} title={items.length ? items.map((x) => `${x.label} (${x.score})`).join('\n') : `${RISK_LEVEL_LABEL[lvl]}, điểm ${imp * lik}`} className={cn('flex aspect-[2/1] items-center justify-center rounded-sm text-sm tabular-nums sm:aspect-[3/1]', LEVEL_BG[lvl], items.length ? 'font-semibold' : 'text-transparent')}>
                      {items.length || '0'}
                    </div>
                  );
                })}
              </div>
            ))}
            <div />
            {SCALE.map((lik) => <div key={lik} className="text-center text-xs tabular-nums text-muted-foreground">{lik}</div>)}
          </div>
          <div className="mt-0.5 text-center text-xs text-muted-foreground">Khả năng xảy ra</div>
        </div>
      </div>
      <figcaption className="flex flex-wrap gap-3 text-xs text-muted-foreground">
        {LEVELS.map((l) => <span key={l} className="inline-flex items-center gap-1"><span className={cn('inline-block h-3 w-3 rounded-sm', LEVEL_BG[l])} />{RISK_LEVEL_LABEL[l]}</span>)}
        <span>Số trong ô là số rủi ro, rê chuột để xem tên</span>
      </figcaption>
    </figure>
  );
}

function IndicatorTable({ items }: { items: Indicator[] }) {
  if (!items.length) return <p className={ui.empty}>Không có rủi ro nào đang mở trong phạm vi này.</p>;
  return (
    <div className="overflow-x-auto"><table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
      <thead className="text-left text-xs text-muted-foreground"><tr><th className="max-lg:min-w-[14rem] py-1">Rủi ro</th><th>Nhóm</th><th className="text-right">Khả năng</th><th className="text-right">Ảnh hưởng</th><th className="text-right">Điểm</th><th>Mức</th></tr></thead>
      <tbody>
        {items.map((x, k) => (
          <tr key={`${x.code}${k}`} className="border-t border-border align-top">
            <td className="py-1 whitespace-normal max-w-[22rem]">{x.link ? <Link className="underline-offset-2 hover:underline" href={x.link}>{x.label}</Link> : x.label}<div className="text-xs text-muted-foreground">{x.source === 'MANUAL' ? `${x.code}, ` : ''}{x.detail}</div></td>
            <td className="whitespace-nowrap">{RISK_DOMAIN_LABEL[x.domain as RiskDomain] ?? x.domain}</td>
            <td className="text-right tabular-nums">{x.likelihood}</td>
            <td className="text-right tabular-nums">{x.impact}</td>
            <td className="text-right font-medium tabular-nums">{x.score}</td>
            <td><Badge variant={LEVEL_BADGE[x.level]}>{RISK_LEVEL_LABEL[x.level]}</Badge></td>
          </tr>
        ))}
      </tbody>
    </table></div>
  );
}

/** Phase 160: sổ rủi ro doanh nghiệp, bản đồ nhiệt theo cơ sở, pháp nhân và toàn chuỗi */
export default async function RiskPage(props: { searchParams: Promise<{ scope?: string }> }) {
  const searchParams = await props.searchParams;
  const me = await api<Me>('/auth/me');
  const view = await api<RiskView>('/governance/risk').catch(() => null);
  if (!view) return <EmptyState title="Chỉ quản lý và kế toán có quyền sổ rủi ro (GOV.RISK) xem được trang này" />;
  const isAdmin = me.roles.some((r) => r.role === 'ADMIN');
  const editAt = (pid: string) => isAdmin || (me.roles.some((r) => r.role === 'MANAGER' && (r.propertyId === null || r.propertyId === pid)) && !!me.perms?.some((x) => (x.propertyId === null || x.propertyId === pid) && x.codes.includes('GOV.RISK.EDIT')));
  const scopes = [
    ...view.properties.map((p) => ({ key: `p:${p.propertyId}`, label: p.name, s: p as Summary })),
    ...view.entities.map((e) => ({ key: `e:${e.entityKey}`, label: `Pháp nhân ${e.name}`, s: e as Summary })),
    ...(view.chain ? [{ key: 'chain', label: 'Rủi ro toàn chuỗi', s: view.chain }] : []),
  ];
  const cur = scopes.find((x) => x.key === searchParams.scope) ?? scopes[0];
  const editProps = view.properties.filter((p) => editAt(p.propertyId)).map((p) => ({ id: p.propertyId, name: p.name }));
  const pname = new Map(view.properties.map((p) => [p.propertyId, p.name]));
  const overdue = view.entries.filter((e) => e.overdue).length;
  return (
    <div className="max-w-6xl space-y-5">
      <PageHeader title="Sổ rủi ro" description="Chỉ báo sống đọc thẳng từ các sổ kiểm soát (cảnh báo an ninh, ngoại lệ sau kiểm toán đêm, công nợ quá hạn, giấy phép sắp hết hạn, nước thải vượt chuẩn, lỗi khoá cửa, thiếu người dự phòng, lô nước không đạt hoặc đang thu hồi, nghĩa vụ thuế quá hạn), cộng với rủi ro ghi tay có người chịu trách nhiệm và hạn rà soát. Điểm bằng khả năng nhân mức ảnh hưởng, thang 1 đến 5." />
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {view.properties.map((p) => (
          <Link key={p.propertyId} href={`/governance/risk?scope=p:${p.propertyId}`} className="block">
            <Stat label={p.name} value={p.level ? <span>{p.maxScore} <span className="text-sm font-normal text-muted-foreground">{RISK_LEVEL_LABEL[p.level].toLowerCase()}</span></span> : 'Không có'} sub={`${p.indicators.length} rủi ro đang mở`} className={cn(cur.key === `p:${p.propertyId}` && 'ring-2 ring-primary')} />
          </Link>
        ))}
      </div>
      <nav aria-label="Phạm vi" className="flex flex-wrap gap-1 text-sm">
        {scopes.map((x) => <Link key={x.key} href={`/governance/risk?scope=${x.key}`} aria-current={x.key === cur.key ? 'page' : undefined} className={cn('rounded-full border border-border px-3 py-1', x.key === cur.key ? 'bg-secondary font-medium' : 'text-muted-foreground')}>{x.label}</Link>)}
      </nav>
      <section className="grid gap-5 lg:grid-cols-[minmax(0,22rem)_1fr]">
        <div className="min-w-0 space-y-3">
          <h2 className="font-medium">Bản đồ nhiệt: {cur.label}</h2>
          <HeatMap s={cur.s} />
          <div className="overflow-x-auto"><table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Nhóm</th><th className="text-right">Số rủi ro</th><th className="text-right">Cao nhất</th></tr></thead>
            <tbody>{cur.s.byDomain.map((d) => <tr key={d.domain} className="border-t border-border"><td className="py-1">{d.label}</td><td className="text-right tabular-nums">{d.count}</td><td className="text-right">{d.level ? <Badge variant={LEVEL_BADGE[d.level]}>{d.maxScore}</Badge> : ''}</td></tr>)}</tbody>
          </table></div>
        </div>
        <div className="min-w-0 space-y-2">
          <h2 className="font-medium">Rủi ro xếp theo điểm</h2>
          <IndicatorTable items={cur.s.indicators} />
        </div>
      </section>
      <section className="space-y-2">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="font-medium">Rủi ro ghi tay</h2>
          {overdue > 0 && <span className="text-sm text-destructive">{overdue} rủi ro quá hạn rà soát</span>}
        </div>
        {(editProps.length > 0 || view.chainEditable) && <AddSheet label="Thêm rủi ro"><RiskForm properties={editProps} chainEditable={view.chainEditable} today={view.today} /></AddSheet>}
        {view.entries.length === 0 ? <p className={ui.empty}>Chưa có rủi ro ghi tay nào.</p> : (
          <div className="overflow-x-auto"><table className="w-full text-sm [&_td]:px-2 [&_th]:px-2">
            <thead className="text-left text-xs text-muted-foreground"><tr><th className="py-1">Mã</th><th className="max-lg:min-w-[14rem]">Rủi ro</th><th>Phạm vi</th><th className="text-right">Điểm</th><th>Người chịu trách nhiệm</th><th>Hạn rà soát</th><th>Trạng thái</th></tr></thead>
            <tbody>
              {view.entries.map((e) => (
                <tr key={e.id} className="border-t border-border align-top">
                  <td className="py-1 whitespace-nowrap">{e.code}</td>
                  <td className="whitespace-normal max-w-[24rem]">{e.title}<div className="text-xs text-muted-foreground">{RISK_DOMAIN_LABEL[e.domain as RiskDomain] ?? e.domain}: {e.mitigation}</div>{(e.propertyId ? editAt(e.propertyId) : view.chainEditable) && <RiskReview e={e} today={view.today} />}</td>
                  <td>{e.propertyId ? pname.get(e.propertyId) ?? e.propertyId : 'Toàn chuỗi'}</td>
                  <td className="text-right"><Badge variant={LEVEL_BADGE[e.level]}>{e.score}</Badge></td>
                  <td>{e.owner}</td>
                  <td className={cn('whitespace-nowrap', e.overdue && 'text-destructive')}>{fmtDate(e.reviewDue)}</td>
                  <td>{e.statusLabel}</td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
      </section>
    </div>
  );
}
