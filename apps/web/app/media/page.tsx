import { FilterForm, PropertyGate } from '@/components/pms/filter-form';
import { MEDIA_CATEGORY_LABEL, MEDIA_PRIVATE, type MediaCategoryCode } from '@lc/shared';
import type { Me, Property } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { hasPermAt } from '@/lib/perm';
import { MediaGrid, UploadForm, type MediaRow } from './media-client';

type MediaList = { rows: MediaRow[]; roomTypes: { id: string; code: string; name: string }[]; counts: Record<string, number> };
const STATUS = [['', 'Đang dùng + chờ duyệt'], ['PENDING', 'Chờ duyệt'], ['APPROVED', 'Đã duyệt'], ['REJECTED', 'Bị từ chối'], ['ARCHIVED', 'Đã lưu trữ']] as const;
const CATS = (Object.keys(MEDIA_CATEGORY_LABEL) as MediaCategoryCode[]).filter((c) => !MEDIA_PRIVATE.includes(c));

/** Phase 82: kho ảnh theo cơ sở, hạng phòng; ảnh chỉ ra trang đặt phòng khi đã duyệt */
export default async function MediaPage(props0: { searchParams: Promise<{ p?: string; property?: string; c?: string; s?: string }> }) {
  const searchParams = await props0.searchParams;
  const [me, props] = await Promise.all([api<Me>('/auth/me'), api<Property[]>('/properties').catch(() => [] as Property[])]);
  const mine = props.filter((p) => hasPermAt(me, 'SM.MEDIA', p.id));
  if (!mine.length) return <EmptyState title="Chỉ quản lý và kinh doanh dùng kho ảnh" />;
  const pid = mine.find((p) => p.id === (searchParams.property ?? searchParams.p))?.id ?? mine[0].id;
  const cat = CATS.find((c) => c === searchParams.c);
  const st = STATUS.find(([k]) => k && k === searchParams.s)?.[0];
  const q = new URLSearchParams({ ...(cat ? { category: cat } : {}), ...(st ? { status: st } : {}) });
  const data = await api<MediaList>(`/properties/${pid}/media?${q}`);
  const canApprove = hasPermAt(me, 'SM.MEDIA.APPROVE', pid);
  return (
    <div className="max-w-6xl space-y-6">
      <PageHeader title="Kho ảnh thương hiệu" description="Ảnh đại diện, ảnh hạng phòng, thực đơn spa, sơ đồ mặt bằng, bộ nhận diện của từng cơ sở. Ảnh mới ở trạng thái chờ duyệt; chỉ ảnh đã duyệt mới hiện trên trang đặt phòng." />
      <FilterForm className="flex flex-wrap items-center gap-2 text-sm">
        <PropertyGate name="property"><select name="property" aria-label="Cơ sở" defaultValue={pid} className="rounded-md border border-border bg-background px-2 py-1">{mine.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select></PropertyGate>
        <select name="c" aria-label="Danh mục" defaultValue={cat ?? ''} className="rounded-md border border-border bg-background px-2 py-1"><option value="">Mọi loại</option>{CATS.map((c) => <option key={c} value={c}>{MEDIA_CATEGORY_LABEL[c]}</option>)}</select>
        <select name="s" aria-label="Trạng thái" defaultValue={st ?? ''} className="rounded-md border border-border bg-background px-2 py-1">{STATUS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
        <span className="text-xs text-muted-foreground">Chờ duyệt {data.counts.PENDING ?? 0} · Đã duyệt {data.counts.APPROVED ?? 0}</span>
      </FilterForm>
      <section className="space-y-2 rounded-lg border border-border p-4">
        <h2 className="font-medium">Tải lên</h2>
        <UploadForm pid={pid} roomTypes={data.roomTypes} />
      </section>
      {data.rows.length ? <MediaGrid pid={pid} rows={data.rows} roomTypes={data.roomTypes} canApprove={canApprove} /> : <EmptyState title="Chưa có ảnh nào ở mục này" />}
    </div>
  );
}
