import Link from 'next/link';
import { BRAND_SPEC_CATEGORIES, BRAND_SPEC_CATEGORY_LABEL, fmtDate, fmtDateTime, SPEC_STATUS_LABEL, type SpecStatus } from '@lc/shared';
import type { Me } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { hasPermAt } from '@/lib/perm';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { propertyShort } from '@/components/pms/property';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { LinkTabs } from '@/components/ui/link-tabs';
import { CreateSpecForm, MapItemForm, SpecActions } from './client';
import { ui } from '@/lib/ui';

type Spec = {
  id: string; code: string; version: number; category: string; name: string; specText: string; attributes: { key: string; value: string }[]; approvedSuppliers: string | null;
  status: 'ACTIVE' | 'RETIRED'; supersedesId: string | null; createdBy: string; createdAt: string; retiredAt: string | null; retiredBy: string | null; retiredReason: string | null;
  items: { id: string; code: string; name: string; unit: string }[];
};
type Compliance = {
  items: { id: string; code: string; name: string; unit: string; brandSpecCode: string | null; specCategory: string | null; status: SpecStatus }[];
  offSpecLines: { id: string; qty: string; item: { code: string; name: string } | null; request: { id: string; requestNo: string; propertyId: string; status: string; createdAt: string; offSpecReason: string | null; offSpecWaivedBy: string | null; capexProject: { code: string; name: string } | null } }[];
};
type Item = { id: string; code: string; name: string; isActive: boolean; brandSpecCode?: string | null; specCategory?: string | null };

const VIEW = ['STOREKEEPER', 'ACCOUNTANT', 'MANAGER', 'HOUSEKEEPING', 'FNB', 'SPA'];
const catLabel = (c: string | null) => (c ? BRAND_SPEC_CATEGORY_LABEL[c as keyof typeof BRAND_SPEC_CATEGORY_LABEL] ?? c : '');
const STATUS_VARIANT: Record<SpecStatus, 'success' | 'warning' | 'outline'> = { ON_SPEC: 'success', OFF_SPEC: 'warning', NOT_GOVERNED: 'outline' };

/**
 * Phase 147: danh mục quy chuẩn thương hiệu chung chuỗi (đồ vải, nội thất, vật liệu hoàn thiện, điều hoà, thiết bị vệ sinh, đèn, cây cảnh, đồ dùng phòng).
 * Mặt hàng kho gắn mã quy chuẩn; yêu cầu mua cho dự án cải tạo có mặt hàng lệch chuẩn phải ghi lý do và chờ người có quyền duyệt lệch.
 */
export default async function BrandSpecsPage(props: { searchParams: Promise<{ tab?: string; category?: string }> }) {
  const searchParams = await props.searchParams;
  const me = await api<Me>('/auth/me');
  const admin = me.roles.some((r) => r.role === 'ADMIN');
  if (!admin && !me.roles.some((r) => VIEW.includes(r.role))) return <EmptyState title="Danh mục quy chuẩn dành cho kho, kế toán, quản lý và các bộ phận dùng hàng" />;
  const canEdit = admin || (me.roles.some((r) => r.propertyId === null) && hasPermAt(me, 'PC.SPEC', null));
  const tab = searchParams.tab === 'compliance' || searchParams.tab === 'history' ? searchParams.tab : 'catalog';
  const category = BRAND_SPEC_CATEGORIES.includes(searchParams.category as (typeof BRAND_SPEC_CATEGORIES)[number]) ? searchParams.category : undefined;
  let specs: Spec[] = [];
  let comp: Compliance | null = null;
  let items: Item[] = [];
  try {
    if (tab === 'compliance') comp = await api<Compliance>('/brand-specs/compliance');
    else specs = await api<Spec[]>(`/brand-specs?${new URLSearchParams({ status: tab === 'history' ? 'ALL' : 'ACTIVE', ...(category ? { category } : {}) })}`);
    if (canEdit && tab === 'catalog') items = (await api<Item[]>('/stock-items').catch(() => [] as Item[])).filter((i) => i.isActive);
  } catch (e) {
    return <Alert variant="destructive">{e instanceof ApiError ? e.message : 'Không tải được danh mục quy chuẩn.'}</Alert>;
  }
  const byCat = BRAND_SPEC_CATEGORIES.map((c) => [c, specs.filter((s) => s.category === c)] as const).filter(([, l]) => l.length);
  const base = (t: string) => `/inventory/brand-specs?tab=${t}`;

  return (
    <div className="max-w-6xl space-y-5">
      <PageHeader title="Quy chuẩn thương hiệu" description="Quy chuẩn chung cả chuỗi để các cơ sở mua cùng loại đồ vải, nội thất, vật liệu, thiết bị và cây cảnh, giữ đồng bộ thẩm mỹ và phụ tùng thay thế. Yêu cầu mua cho dự án cải tạo có mặt hàng lệch chuẩn phải ghi lý do và được duyệt lệch." />
      <LinkTabs items={[{ key: 'catalog', label: 'Quy chuẩn đang áp dụng', href: base('catalog') }, { key: 'compliance', label: 'Mặt hàng, mua lệch chuẩn', href: base('compliance') }, { key: 'history', label: 'Lịch sử phiên bản', href: base('history') }]} active={tab} />

      {tab !== 'compliance' && (
        <div className={canEdit && tab === 'catalog' ? 'grid gap-6 lg:grid-cols-[minmax(0,1fr)_20rem]' : ''}>
          <div className="space-y-4">
            <nav aria-label="Chọn nhóm" className="flex flex-wrap gap-2">
              <Link aria-current={!category ? 'page' : undefined} className={ui.chip} href={base(tab)}>Tất cả</Link>
              {BRAND_SPEC_CATEGORIES.map((c) => <Link key={c} aria-current={category === c ? 'page' : undefined} className={ui.chip} href={`${base(tab)}&category=${c}`}>{catLabel(c)}</Link>)}
            </nav>
            {byCat.length === 0 && <EmptyState title="Chưa có quy chuẩn nào" description={canEdit ? 'Thêm quy chuẩn ở khung bên phải.' : 'Quản trị hoặc tài khoản cấp chuỗi được giao việc quy chuẩn thêm quy chuẩn.'} />}
            {byCat.map(([c, list]) => (
              <section key={c} className="space-y-2">
                <h2 className="font-semibold">{catLabel(c)}</h2>
                <ul className="space-y-2">
                  {list.map((s) => (
                    <li key={s.id} className="space-y-1 rounded-xl border bg-card p-3 text-sm">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs">{s.code}</span>
                        <Badge variant={s.status === 'ACTIVE' ? 'success' : 'secondary'}>{s.status === 'ACTIVE' ? 'Đang áp dụng' : 'Đã ngừng'}</Badge>
                        <span className="text-xs text-muted-foreground">phiên bản {s.version} · {s.createdBy} {fmtDate(s.createdAt)}</span>
                      </div>
                      <div className="font-medium">{s.name}</div>
                      <p className="whitespace-pre-line">{s.specText}</p>
                      {s.attributes.length > 0 && (
                        <dl className="grid grid-cols-[auto_1fr] gap-x-3 text-xs">{s.attributes.flatMap((a) => [<dt key={`k${a.key}`} className="text-muted-foreground">{a.key}</dt>, <dd key={`v${a.key}`}>{a.value}</dd>])}</dl>
                      )}
                      {s.approvedSuppliers && <p className="text-xs text-muted-foreground">Nhà cung cấp được duyệt: {s.approvedSuppliers}</p>}
                      {s.status === 'ACTIVE' && <p className="text-xs">{s.items.length ? `Mặt hàng kho: ${s.items.map((i) => `${i.code} ${i.name}`).join(', ')}` : <span className="text-muted-foreground">Chưa gắn mặt hàng kho nào</span>}</p>}
                      {s.retiredAt && <p className="text-xs text-muted-foreground">Ngừng {fmtDateTime(s.retiredAt)} ({s.retiredBy}): {s.retiredReason}</p>}
                      {canEdit && s.status === 'ACTIVE' && <SpecActions spec={{ id: s.id, code: s.code, version: s.version, name: s.name, specText: s.specText, attributes: s.attributes, approvedSuppliers: s.approvedSuppliers, items: s.items.length }} />}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
          {canEdit && tab === 'catalog' && (
            <div className="space-y-4">
              <CreateSpecForm />
              <MapItemForm items={items.map((i) => ({ id: i.id, code: i.code, name: i.name, brandSpecCode: i.brandSpecCode ?? null, specCategory: i.specCategory ?? null }))} specs={specs.map((s) => ({ code: s.code, name: s.name, category: s.category }))} />
            </div>
          )}
        </div>
      )}

      {comp && (
        <div className="space-y-5">
          <section className="space-y-2">
            <h2 className="font-semibold">Mặt hàng kho thuộc danh mục</h2>
            {comp.items.length === 0 ? <p className={ui.empty}>Chưa gắn mặt hàng nào với quy chuẩn hoặc nhóm quy chuẩn.</p> : (
              <div className="overflow-x-auto rounded-xl border bg-card">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 text-left text-xs text-muted-foreground"><tr><th className="px-3 py-2">Mặt hàng</th><th className="px-3 py-2">Nhóm</th><th className="px-3 py-2">Mã quy chuẩn</th><th className="px-3 py-2">Trạng thái</th></tr></thead>
                  <tbody>
                    {[...comp.items].sort((a, b) => (a.status === 'OFF_SPEC' ? 0 : 1) - (b.status === 'OFF_SPEC' ? 0 : 1)).map((i) => (
                      <tr key={i.id} className="border-t border-border">
                        <td className="px-3 py-2"><span className="font-mono text-xs">{i.code}</span> {i.name}</td>
                        <td className="px-3 py-2">{catLabel(i.specCategory)}</td>
                        <td className="px-3 py-2 font-mono text-xs">{i.brandSpecCode ?? '–'}</td>
                        <td className="px-3 py-2"><Badge variant={STATUS_VARIANT[i.status]}>{SPEC_STATUS_LABEL[i.status]}</Badge></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
          <section className="space-y-2">
            <h2 className="font-semibold">Yêu cầu mua lệch quy chuẩn 90 ngày gần nhất</h2>
            {comp.offSpecLines.length === 0 ? <p className={ui.empty}>Không có dòng nào lệch quy chuẩn.</p> : (
              <div className="overflow-x-auto rounded-xl border bg-card">
                <table className="w-full text-sm">
                  <thead className="bg-muted/50 text-left text-xs text-muted-foreground"><tr><th className="px-3 py-2">Yêu cầu</th><th className="px-3 py-2">Mặt hàng</th><th className="px-3 py-2 text-right">Số lượng</th><th className="px-3 py-2">Dự án</th><th className="px-3 py-2">Lý do, duyệt lệch</th></tr></thead>
                  <tbody>
                    {comp.offSpecLines.map((l) => (
                      <tr key={l.id} className="border-t border-border">
                        <td className="px-3 py-2"><span className="font-mono text-xs">{l.request.requestNo}</span><div className="text-xs text-muted-foreground">{propertyShort(l.request.propertyId)} · {fmtDate(l.request.createdAt)}</div></td>
                        <td className="px-3 py-2">{l.item ? `${l.item.code} ${l.item.name}` : ''}</td>
                        <td className="px-3 py-2 text-right tabular-nums">{Number(l.qty).toLocaleString('vi-VN')}</td>
                        <td className="px-3 py-2">{l.request.capexProject ? `${l.request.capexProject.code} ${l.request.capexProject.name}` : <span className="text-muted-foreground">Mua thường</span>}</td>
                        <td className="px-3 py-2 text-xs">{l.request.offSpecReason ?? ''}{l.request.offSpecWaivedBy ? ` · duyệt lệch: ${l.request.offSpecWaivedBy}` : l.request.capexProject ? ' · chờ duyệt lệch' : ''}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
