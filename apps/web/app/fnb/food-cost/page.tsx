import { ChipsGate } from '@/components/pms/chips-gate';
import Link from 'next/link';
import { fmtDate, fmtDateTime } from '@lc/shared';
import { vnd, type Me, type Property } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { hasPermAt } from '@/lib/perm';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { Alert } from '@/components/ui/alert';
import { cn } from '@/lib/utils';
import { ExplainForm, ReviewWeekButton } from './client';

type Top = { code: string; name: string; unit: string; theoQty: string; actQty: string; theoAmt: string; actAmt: string; varAmt: string; varPct: number | null; noRecipe: boolean };
type Review = { id: string; propertyId: string; propertyName: string; weekFrom: string; weekTo: string; theoAmount: string; actAmount: string; varianceAmount: string; variancePct: number | null; thresholdPct: number; flagged: boolean; topItems: Top[]; noRecipeItems: number; explanation: string | null; explainedBy: string | null; explainedAt: string | null; createdBy: string; needsExplanation: boolean };
type List = { threshold: number; lastWeek?: { from: string; to: string }; reviews: Review[] };

const qty = (q: string) => Number(q).toLocaleString('vi-VN', { maximumFractionDigits: 3 });
const pct = (n: number | null) => (n === null ? '—' : `${n > 0 ? '+' : ''}${n.toLocaleString('vi-VN')}%`);

/**
 * Phase 126: mỗi thứ Hai máy so giá vốn thực xuất kho của nhà hàng / bar với giá vốn theo công thức món đã bán của tuần trước.
 * Lệch quá ngưỡng (cả thừa lẫn thiếu) thì gắn cờ, báo bếp trưởng và quản lý; bếp trưởng giải trình một lần.
 */
export default async function FoodCostPage(props0: { searchParams: Promise<{ property?: string; id?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => hasPermAt(me, 'POS.FOODCOST', p.id));
  if (!mine.length) return <EmptyState title="Cần quyền rà giá vốn món ăn (bếp trưởng, quản lý, kế toán)" />;
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? '';
  let list: List;
  try {
    list = await api<List>(`/food-cost/reviews${pid ? `?propertyId=${pid}` : ''}`);
  } catch (e) {
    return <Alert variant="destructive">{e instanceof ApiError ? e.message : 'Không tải được kết quả rà giá vốn.'}</Alert>;
  }
  const open = list.reviews.find((r) => r.id === searchParams.id) ?? list.reviews.find((r) => r.needsExplanation) ?? list.reviews[0];
  const lw = list.lastWeek;
  const missing = lw ? mine.filter((p) => (!pid || p.id === pid) && !list.reviews.some((r) => r.propertyId === p.id && r.weekFrom === lw.from)) : [];
  const href = (q: Record<string, string>) => `/fnb/food-cost?${new URLSearchParams({ ...(pid ? { property: pid } : {}), ...q })}`;

  return (
    <div className="max-w-6xl space-y-5">
      <PageHeader title="Giá vốn món ăn" description={`So giá vốn thực xuất kho cho nhà hàng, bar với giá vốn theo công thức của món đã bán. Lệch quá ${list.threshold.toLocaleString('vi-VN')}% (thừa hoặc thiếu) thì gắn cờ và cần bếp trưởng giải trình. Máy tự rà tuần trước vào sáng thứ Hai.`} />
      {mine.length > 1 && (
        <ChipsGate sample="?property=x"><nav aria-label="Chọn cơ sở" className="flex flex-wrap gap-2 text-sm">
          <Link className={cn('rounded-full border px-3 py-1', !pid ? 'border-brand bg-brand text-brand-fg' : 'border-border')} href="/fnb/food-cost">Mọi cơ sở</Link>
          {mine.map((p) => <Link key={p.id} className={cn('rounded-full border px-3 py-1', pid === p.id ? 'border-brand bg-brand text-brand-fg' : 'border-border')} href={`/fnb/food-cost?property=${p.id}`}>{p.name}</Link>)}
        </nav></ChipsGate>
      )}
      {lw && missing.length > 0 && (
        <div className="flex flex-wrap items-center gap-3 rounded-lg border border-border p-3 text-sm">
          <span>Tuần {fmtDate(lw.from)} – {fmtDate(lw.to)} chưa rà:</span>
          {missing.map((p) => <ReviewWeekButton key={p.id} propertyId={p.id} weekFrom={lw.from} label={`Rà ${p.name}`} />)}
        </div>
      )}

      {list.reviews.length === 0 ? <EmptyState title="Chưa có tuần nào được rà" /> : (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          <div className="overflow-x-auto self-start"><table className="w-full text-sm">
            <thead className="text-left text-muted-foreground"><tr><th className="py-1">Tuần</th><th>Cơ sở</th><th className="text-right">Lệch</th><th><span className="sr-only">Thao tác</span></th></tr></thead>
            <tbody>
              {list.reviews.map((r) => (
                <tr key={r.id} className={cn('border-t border-border', open?.id === r.id && 'bg-muted')}>
                  <td className="py-1.5 tabular-nums"><Link className="underline" href={href({ id: r.id })}>{fmtDate(r.weekFrom)}</Link></td>
                  <td>{r.propertyName}</td>
                  <td className={cn('text-right tabular-nums', r.flagged && 'font-medium text-destructive')}>{pct(r.variancePct)}</td>
                  <td className="text-xs">{r.needsExplanation ? <span className="text-warning">Chờ giải trình</span> : r.flagged ? 'Đã giải trình' : 'Trong ngưỡng'}</td>
                </tr>
              ))}
            </tbody>
          </table></div>

          {open && (
            <section className="space-y-3 rounded-lg border border-border p-4">
              <div>
                <h2 className="font-semibold">{open.propertyName} · {fmtDate(open.weekFrom)} – {fmtDate(open.weekTo)}</h2>
                <p className="text-sm text-muted-foreground">Theo công thức {vnd(open.theoAmount)} ₫ · thực xuất {vnd(open.actAmount)} ₫ · lệch <b className={cn(open.flagged && 'text-destructive')}>{vnd(open.varianceAmount)} ₫ ({pct(open.variancePct)})</b> · ngưỡng {open.thresholdPct.toLocaleString('vi-VN')}%</p>
                {open.noRecipeItems > 0 && <p className="text-sm text-warning">{open.noRecipeItems} nguyên liệu có xuất kho nhưng không nằm trong công thức món nào: bổ sung ở <Link className="underline" href="/fnb/recipes">Công thức món</Link>.</p>}
              </div>
              <div className="overflow-x-auto"><table className="w-full text-sm">
                <thead className="text-left text-muted-foreground"><tr><th className="py-1">Nguyên liệu lệch nhiều nhất</th><th className="text-right">Theo công thức</th><th className="text-right">Thực xuất</th><th className="text-right">Lệch</th></tr></thead>
                <tbody>
                  {open.topItems.map((t) => (
                    <tr key={t.code} className="border-t border-border">
                      <td className="py-1">{t.name}{t.noRecipe && <span className="ml-1 text-xs text-warning">ngoài công thức</span>}</td>
                      <td className="text-right tabular-nums">{qty(t.theoQty)} {t.unit}</td>
                      <td className="text-right tabular-nums">{qty(t.actQty)} {t.unit}</td>
                      <td className="text-right tabular-nums">{vnd(t.varAmt)} ₫</td>
                    </tr>
                  ))}
                </tbody>
              </table></div>
              {open.explanation ? (
                <div className="rounded-md bg-muted p-3 text-sm">
                  <div className="text-xs text-muted-foreground">Giải trình của {open.explainedBy} lúc {fmtDateTime(open.explainedAt)}</div>
                  <p className="whitespace-pre-wrap">{open.explanation}</p>
                </div>
              ) : open.flagged ? <ExplainForm id={open.id} /> : <p className="text-sm text-success">Trong ngưỡng, không cần giải trình.</p>}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
