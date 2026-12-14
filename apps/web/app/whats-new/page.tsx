import { fmtDate } from '@lc/shared';
import { API_URL, type Me } from '@/lib/api';
import { itemsFor, RELEASE_NOTES } from '@/lib/release-notes';
import { api } from '@/lib/server-api';

export const metadata = { title: 'Có gì mới' };
const dmy = (s: string | null | undefined) => fmtDate(s);

/** Lịch sử cập nhật hệ thống; mặc định chỉ mục liên quan đến vai trò, ?all=1 xem hết */
export default async function WhatsNewPage(props: { searchParams: Promise<{ all?: string }> }) {
  const searchParams = await props.searchParams;
  const me = await api<Me>('/auth/me').catch(() => null);
  const all = searchParams.all === '1';
  const roles = all ? ['ADMIN'] : (me?.roles ?? []).map((r) => r.role);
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
      {RELEASE_NOTES.map((n) => {
        const items = itemsFor(n, roles);
        if (!items.length) return null;
        return (
          <section key={n.id} className="space-y-2 border-t border-border pt-4">
            <h2 className="text-base font-semibold">{n.title}</h2>
            <p className="text-xs text-muted-foreground">{dmy(n.date)}</p>
            <ul className="space-y-1.5 text-sm">
              {items.map((i, k) => (
                <li key={k} className="flex gap-2">
                  <span className="w-14 shrink-0 text-xs font-medium text-muted-foreground">{i.kind}</span>
                  <span>{i.text}</span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}
