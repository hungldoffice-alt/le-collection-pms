import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import type { UserRow } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { EmptyState, PageHeader } from '@/components/pms/layout';
import type { SessionRow } from '@/components/pms/session-list';
import { UserSessions } from './sessions-client';

/** Phase 70: thiết bị đang đăng nhập của một tài khoản; thu hồi máy bị mất / máy dùng chung quên đăng xuất */
export default async function UserSessionsPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  let rows: SessionRow[];
  try {
    rows = await api<SessionRow[]>(`/users/${encodeURIComponent(params.id)}/sessions`);
  } catch (e) {
    if (e instanceof ApiError && (e.status === 403 || e.status === 404)) return <EmptyState title="Không xem được thiết bị của tài khoản này" description={e.message} />;
    throw e;
  }
  const users = await api<UserRow[]>('/users').catch(() => [] as UserRow[]);
  const u = users.find((x) => x.id === params.id);
  const owner = u ? `${u.fullName} (${u.username})` : 'Tài khoản';
  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <Link href="/admin/users" className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground lg:min-h-0 hover:text-foreground"><ChevronLeft className="size-4" />Tài khoản</Link>
      <PageHeader title={`Thiết bị đăng nhập · ${owner}`} description="Mỗi lần đăng nhập là một phiên trên một máy. Thu hồi một máy (mất điện thoại, máy quầy dùng chung) thì máy đó phải đăng nhập lại; các máy khác không bị ảnh hưởng. Nghỉ việc / khoá tài khoản thì mọi phiên bị thu hồi tự động." />
      <UserSessions userId={params.id} rows={rows} owner={owner} />
    </div>
  );
}
