import Link from 'next/link';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { DuplicateCluster } from '@/lib/api';
import { api } from '@/lib/server-api';
import { FilterForm } from '@/components/pms/filter-form';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { PageNav, pageOf } from '@/components/pms/page-nav';
import { foldText } from '@/lib/front-desk';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { REASON_LABEL, dmy } from '../ui';

const PAGE = 25;

/**
 * Rà soát hồ sơ nghi trùng toàn chuỗi. Mỗi nhóm trùng một dòng (rà giao diện 26/12): tên khách, số hồ sơ, lý do nghi trùng;
 * bấm vào dòng mới mở danh sách hồ sơ. Mở hồ sơ muốn giữ lại (thường là hồ sơ ở nhiều nhất) để gộp các hồ sơ còn lại.
 */
export default async function DuplicatesPage(props: { searchParams: Promise<{ q?: string; page?: string }> }) {
  const searchParams = await props.searchParams;
  const groups = await api<DuplicateCluster[]>('/guests/duplicates').catch(() => null);
  const find = (searchParams.q ?? '').trim();
  const key = foldText(find);
  const found = !groups ? [] : key ? groups.filter((gr) => gr.guests.some((g) => foldText(`${g.fullName} ${g.phone ?? ''} ${g.email ?? ''}`).includes(key))) : groups;
  const page = pageOf(searchParams.page, found.length, PAGE);
  const rows = found.slice((page - 1) * PAGE, page * PAGE);
  const files = found.reduce((a, gr) => a + gr.guests.length, 0);
  return (
    <div className="mx-auto max-w-4xl space-y-4">
      <Link href="/guests" className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground lg:min-h-0 hover:text-foreground"><ChevronLeft className="size-4" />Khách hàng</Link>
      <PageHeader title="Hồ sơ trùng" description="Bấm vào một nhóm để xem các hồ sơ nghi trùng. Mở hồ sơ muốn giữ lại rồi gộp các hồ sơ còn lại vào." />
      {!groups ? <p className="text-destructive">Không tải được dữ liệu.</p> : groups.length === 0 ? <EmptyState title="Không có hồ sơ nghi trùng" /> : (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2">
            {groups.length > 6 ? (
              <FilterForm className="flex flex-wrap items-center gap-2">
                <input type="search" name="q" defaultValue={find} aria-label="Tìm trong hồ sơ trùng" placeholder="Tìm tên, điện thoại, email" className="h-11 w-72 max-w-full rounded-md border border-input bg-card px-3 text-sm" />
              </FilterForm>
            ) : <span />}
            <p className="text-sm text-muted-foreground">{found.length.toLocaleString('vi-VN')} nhóm, {files.toLocaleString('vi-VN')} hồ sơ{key ? ` khớp "${find}"` : ''}</p>
          </div>
          {found.length === 0 ? <EmptyState title={`Không có nhóm nào khớp "${find}"`} description="Thử số điện thoại hoặc một phần tên khác." /> : (
            <ul className="divide-y rounded-xl border bg-card">
              {rows.map((gr) => {
                const keep = gr.guests[0];
                const names = [...new Set(gr.guests.map((g) => g.fullName))];
                return (
                  <li key={gr.guests.map((g) => g.id).join()}>
                    <details className="group">
                      <summary className="flex min-h-12 cursor-pointer list-none items-center gap-3 px-3 py-2.5 hover:bg-muted/60 [&::-webkit-details-marker]:hidden">
                        <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform duration-fast group-open:rotate-90" aria-hidden />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{names.slice(0, 2).join(', ')}{names.length > 2 ? ` và ${names.length - 2} tên khác` : ''}</span>
                          <span className="block text-xs text-muted-foreground">{gr.reasons.map((r) => REASON_LABEL[r]).join(', ')}</span>
                        </span>
                        <span className="shrink-0 rounded-full bg-warning/15 px-2.5 py-1 text-xs font-medium tabular-nums">{gr.guests.length} hồ sơ</span>
                      </summary>
                      <ul className="divide-y border-t border-dashed bg-muted/40 pl-10 pr-3">
                        {gr.guests.map((g) => (
                          <li key={g.id} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2 text-sm">
                            <span className="min-w-0">
                              <span className="font-medium">{g.fullName}</span>
                              {g.id === keep.id && <span className="ml-2 rounded-full bg-success/15 px-2 py-0.5 text-xs font-medium">nên giữ</span>}
                              <span className="block text-xs text-muted-foreground">{[g.nationality, g.phone, g.email].filter(Boolean).join(', ') || 'Không có liên hệ'}</span>
                            </span>
                            <span className="flex items-center gap-3">
                              <span className="text-xs tabular-nums text-muted-foreground">{g.stays} lần ở{g.lastStay ? `, lần cuối ${dmy(g.lastStay)}` : ''}</span>
                              <Link href={`/guests/${g.id}`} className={cn(ui.link, 'whitespace-nowrap')}>{g.id === keep.id ? 'Mở để gộp' : 'Mở hồ sơ'}</Link>
                            </span>
                          </li>
                        ))}
                      </ul>
                    </details>
                  </li>
                );
              })}
            </ul>
          )}
          <PageNav total={found.length} page={page} size={PAGE} href={(n) => `/guests/duplicates?${new URLSearchParams({ ...(find ? { q: find } : {}), page: String(n) })}`} unit="nhóm" />
        </>
      )}
    </div>
  );
}
