import { fmtDate } from '@lc/shared';
import { API_URL, type Me } from '@/lib/api';
import { itemsFor, RELEASE_NOTES } from '@/lib/release-notes';
import { api } from '@/lib/server-api';

export const metadata = { title: 'Có gì mới' };
const dmy = (s: string | null | undefined) => fmtDate(s);
/** Sơ đồ menu 21/12: trang dài ~30.000px. 5 lần cập nhật mới nhất mở sẵn, các lần trước thu gọn (bấm để xem). */
const OPEN = 5;

function Items({ items }: { items: ReturnType<typeof itemsFor> }) {
  return (
    <ul className="space-y-1.5 text-sm">
      {items.map((i, k) => (
        <li key={k} className="flex gap-2">
          <span className="w-14 shrink-0 text-xs font-medium text-muted-foreground">{i.kind}</span>
          <span className="min-w-0 break-words">{i.text}</span>
        </li>
      ))}
    </ul>
  );
}

/** Lịch sử cập nhật hệ thống; mặc định chỉ mục liên quan đến vai trò, ?all=1 xem hết */
export default async function WhatsNewPage(props: { searchParams: Promise<{ all?: string }> }) {
  const searchParams = await props.searchParams;
  const me = await api<Me>('/auth/me').catch(() => null);
  const all = searchParams.all === '1';
  const roles = all ? ['ADMIN'] : (me?.roles ?? []).map((r) => r.role);
  const notes = RELEASE_NOTES.map((n) => ({ n, items: itemsFor(n, roles) })).filter((x) => x.items.length > 0);
  const version = await fetch(`${API_URL}/health`, { cache: 'no-store' }).then((r) => r.json() as Promise<{ version?: string }>).catch(() => null);
  return (
    <div className="max-w-3xl space-y-6">
      <div className="space-y-1">
        <h1 className="font-display text-2xl font-semibold leading-tight sm:text-3xl">Có gì mới</h1>
        <p className="text-sm text-muted-foreground">
          Các lần cập nhật hệ thống, mới nhất ở trên. {all ? 'Đang xem mọi mục.' : 'Chỉ hiện mục liên quan đến công việc của anh/chị.'}{' '}
          <a className="underline" href={all ? '/whats-new' : '/whats-new?all=1'}>{all ? 'Chỉ mục của tôi' : 'Xem mọi mục'}</a>
          {version?.version ? <> Bản đang chạy: {version.version}.</> : null}
        </p>
      </div>
      {notes.slice(0, OPEN).map(({ n, items }) => (
        <section key={n.id} className="space-y-2 border-t border-border pt-4">
          <h2 className="text-base font-semibold">{n.title}</h2>
          <p className="text-xs text-muted-foreground">{dmy(n.date)}</p>
          <Items items={items} />
        </section>
      ))}
      {notes.length > OPEN && (
        <section className="space-y-2 border-t border-border pt-4" aria-labelledby="cu-hon">
          <h2 id="cu-hon" className="text-base font-semibold">Các lần cập nhật trước <span className="text-sm font-normal text-muted-foreground">({notes.length - OPEN})</span></h2>
          <p className="text-sm text-muted-foreground">Bấm vào từng lần để xem chi tiết.</p>
          <div className="divide-y rounded-xl border bg-card">
            {notes.slice(OPEN).map(({ n, items }) => (
              <details key={n.id} className="group px-4">
                <summary className="flex min-h-11 cursor-pointer list-none items-center gap-3 py-2 text-sm [&::-webkit-details-marker]:hidden">
                  <span className="w-20 shrink-0 text-xs tabular-nums text-muted-foreground">{dmy(n.date)}</span>
                  <span className="flex-1 font-medium">{n.title}</span>
                  <span className="text-xs text-muted-foreground">{items.length} mục</span>
                </summary>
                <div className="pb-3"><Items items={items} /></div>
              </details>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
