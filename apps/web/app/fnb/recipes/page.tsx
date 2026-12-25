import { hasOutlets } from '@lc/shared';
import Link from 'next/link';
import type { FnbMenuItem, FnbOutlet, Me, Property, StockItem } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { PropertyChips } from '@/components/pms/property';
import { hasPermAt } from '@/lib/perm';
import { money } from '@/lib/format';
import { cn } from '@/lib/utils';
import { RecipeEditor } from './editor';
import { ui } from '@/lib/ui';

type Recipe = { menuItem: { id: string; name: string; price: string }; lines: { itemId: string; qty: string }[] };

/** Phase 44: định mức nguyên liệu (BOM) theo món, dùng cho báo cáo chênh lệch food cost lý thuyết và thực tế */
export default async function RecipesPage(
  props0: { searchParams: Promise<{ property?: string; outlet?: string; item?: string }> }
) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties')]);
  const ok = (pid: string) => me.roles.some((r) => ['ADMIN', 'MANAGER', 'FNB'].includes(r.role) && (r.propertyId === null || r.propertyId === pid));
  const mine = props.filter((p) => hasOutlets(p.kind) && ok(p.id));
  const pid = mine.find((p) => p.id === searchParams.property)?.id ?? mine[0]?.id;
  if (!pid) return <EmptyState title="Chỉ quản lý, bộ phận F&B xem được định mức món" />;
  const outlets = await api<FnbOutlet[]>(`/properties/${pid}/fnb/outlets`);
  const outlet = outlets.find((o) => o.id === searchParams.outlet) ?? outlets[0];
  if (!outlet) return <EmptyState title="Cơ sở này chưa có điểm bán F&B" />;
  const [menu, stock] = await Promise.all([api<FnbMenuItem[]>(`/fnb-outlets/${outlet.id}/menu`), api<StockItem[]>('/stock-items').catch(() => [] as StockItem[])]);
  const sel = menu.find((m) => m.id === searchParams.item);
  const recipe = sel ? await api<Recipe>(`/fnb-items/${sel.id}/recipe`) : null;
  const canEdit = me.roles.some((r) => ['ADMIN', 'MANAGER'].includes(r.role) && (r.propertyId === null || r.propertyId === pid)) && (me.roles.some((r) => r.role === 'ADMIN') || hasPermAt(me, 'POS.MENU', pid));
  const href = (q: Record<string, string>) => `/fnb/recipes?${new URLSearchParams({ property: pid, outlet: outlet.id, ...q })}`;
  return (
    <div className="max-w-5xl space-y-4">
      <PageHeader title="Định mức món" description="Lượng nguyên liệu kho cho mỗi phần. Báo cáo Chênh lệch food cost so sánh lượng lẽ ra phải dùng (món đã bán × định mức) với lượng đã xuất kho cho bếp, bar." />
      {mine.length > 1 && <PropertyChips items={mine} active={pid} href={(id) => `/fnb/recipes?property=${id}`} />}
      {outlets.length > 1 && (
        <nav aria-label="Chọn điểm bán" className="flex flex-wrap gap-2 text-sm">{outlets.map((o) => <Link key={o.id} href={`/fnb/recipes?property=${pid}&outlet=${o.id}`} aria-current={o.id === outlet.id ? 'page' : undefined} className={ui.chip}>{o.name}</Link>)}</nav>
      )}
      <div className="grid gap-4 md:grid-cols-[18rem_1fr]">
        <ul className="max-h-[70vh] overflow-y-auto rounded-lg border border-border text-sm">
          {menu.map((m) => (
            <li key={m.id}><Link href={href({ item: m.id })} className={cn('flex justify-between gap-2 px-3 py-2 hover:bg-secondary', m.id === sel?.id && 'bg-secondary font-medium')}><span>{m.name}</span><span className="text-muted-foreground tabular-nums">{money(m.price)}</span></Link></li>
          ))}
        </ul>
        <div className="rounded-lg border border-border p-3">
          {!sel || !recipe ? <p className="text-sm text-muted-foreground">Chọn một món để xem hoặc khai báo định mức.</p> : (
            <div className="space-y-3">
              <div className="font-medium">{sel.name}</div>
              <RecipeEditor key={sel.id} menuItemId={sel.id} initial={recipe.lines.map((l) => ({ itemId: l.itemId, qty: String(Number(l.qty)) }))} items={stock.filter((s) => s.isActive)} canEdit={canEdit} />
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
