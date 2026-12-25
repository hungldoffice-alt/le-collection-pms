import Link from 'next/link';
import type { GuestRow } from '@/lib/api';
import { api } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import { PageNav } from '@/components/pms/page-nav';
import { money } from '@/lib/format';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { GuestFlags, dmy } from './ui';

const FILTERS = [['', 'Tất cả'], ['vip', 'VIP'], ['black', 'Không nhận']] as const;
const SORTS = [['', 'Hồ sơ mới tạo'], ['recent', 'Ở gần đây nhất']] as const;
const PAGE = 25;

/** Hồ sơ khách toàn chuỗi: tìm khách, xem số lần ở, chi tiêu, hạng VIP, danh sách không nhận. */
export default async function GuestsPage(
  props: { searchParams: Promise<{ q?: string; f?: string; s?: string; page?: string }> }
) {
  const searchParams = await props.searchParams;
  const q = searchParams.q?.trim() ?? '';
  const f = searchParams.f ?? '';
  const sort = searchParams.s === 'recent' ? 'recent' : '';
  const page = Math.max(1, Number(searchParams.page) || 1);
  const params = new URLSearchParams({ ...(q ? { q } : {}), ...(f === 'vip' ? { vip: 'VIP' } : f === 'black' ? { blacklisted: 'true' } : {}), ...(sort ? { sort } : {}), size: String(PAGE), page: String(page) });
  const data = await api<{ total: number; page: number; rows: GuestRow[] }>(`/guests?${params}`).catch(() => null);
  const href = (o: Record<string, string>) => `/guests?${new URLSearchParams({ ...(q ? { q } : {}), ...(f ? { f } : {}), ...(sort ? { s: sort } : {}), ...o })}`;

  return (
    <div className="space-y-4">
      <PageHeader title="Khách hàng" description="Hồ sơ khách toàn chuỗi: lịch sử lưu trú, chi tiêu, VIP, sở thích." actions={<Link href="/guests/duplicates" className={ui.small}>Hồ sơ trùng</Link>} />
      <form className="flex gap-2">
        {f && <input type="hidden" name="f" value={f} />}
        {sort && <input type="hidden" name="s" value={sort} />}
        <input name="q" defaultValue={q} className={cn(ui.input, 'mt-0 flex-1')} placeholder="Tên, điện thoại, email, số giấy tờ, mã đặt phòng, nhãn" aria-label="Tìm khách" />
        <button className={cn(ui.primary, 'shrink-0')}>Tìm</button>
      </form>
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <nav aria-label="Lọc khách" className="flex flex-wrap gap-2">
          {FILTERS.map(([k, label]) => (
            <Link key={k} href={`/guests?${new URLSearchParams({ ...(q ? { q } : {}), ...(k ? { f: k } : {}), ...(sort ? { s: sort } : {}) })}`} aria-current={f === k ? 'page' : undefined} className={cn(ui.chip, f === k && 'border-primary bg-primary text-primary-foreground')}>{label}</Link>
          ))}
        </nav>
        <nav aria-label="Sắp xếp" className="flex flex-wrap items-center gap-2 text-sm">
          <span className="text-muted-foreground">Xếp theo</span>
          {SORTS.map(([k, label]) => (
            <Link key={k} href={`/guests?${new URLSearchParams({ ...(q ? { q } : {}), ...(f ? { f } : {}), ...(k ? { s: k } : {}) })}`} aria-current={sort === k ? 'true' : undefined} className={cn(ui.chip, sort === k && 'border-primary bg-primary text-primary-foreground')}>{label}</Link>
          ))}
        </nav>
      </div>
      {!data ? <p className="text-destructive">Không tải được danh sách khách.</p> : data.rows.length === 0 ? (
        <EmptyState title={q ? 'Không tìm thấy khách' : 'Chưa có hồ sơ khách'} description={q ? 'Thử tìm bằng số điện thoại hoặc mã đặt phòng.' : undefined} />
      ) : (
        <>
          <ul className="divide-y rounded-xl border bg-card">
            {data.rows.map((g) => (
              <li key={g.id}>
                <Link href={`/guests/${g.id}`} className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-3 hover:bg-accent/40">
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-center gap-2 font-medium">{g.fullName}<GuestFlags vip={g.vip} blacklisted={g.blacklisted} /></span>
                    <span className="block text-xs text-muted-foreground">{[g.nationality, g.phone, g.email, ...g.tags].filter(Boolean).join(', ') || 'Chưa có liên hệ'}</span>
                  </span>
                  <span className="flex gap-4 text-right text-xs text-muted-foreground tabular-nums">
                    <span><span className="block text-sm text-foreground">{g.stays}</span>lần ở</span>
                    <span><span className="block text-sm text-foreground">{g.nights}</span>đêm</span>
                    <span><span className="block text-sm text-foreground">{money(g.revenue)}</span>{g.nextStay ? `sắp đến ${dmy(g.nextStay)}` : g.lastStay ? `lần cuối ${dmy(g.lastStay)}` : 'chưa ở'}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          <PageNav total={data.total} page={page} size={PAGE} href={(n) => href({ page: String(n) })} unit="hồ sơ" />
        </>
      )}
    </div>
  );
}
