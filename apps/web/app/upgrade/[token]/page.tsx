import type { Metadata } from 'next';
import { BrandLogo } from '@/components/pms/brand';
import { API_URL } from '@/lib/api';
import { UpgradeForm, type UpgradeView } from './upgrade-form';

export const metadata: Metadata = { title: 'Le Collection · Nâng hạng phòng', robots: { index: false, follow: false } };

/** Phase 55: lời mời nâng hạng phòng trước khi đến. Không cần đăng nhập, không hiện thông tin cá nhân. */
export default async function UpgradePage(props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const ok = /^[A-Za-z0-9_-]{32}$/.test(params.token);
  const r = ok ? await fetch(`${API_URL}/upgrade/${params.token}`, { cache: 'no-store' }).catch(() => null) : null;
  if (!r?.ok) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-3 px-6 text-center">
        <BrandLogo variant="light" className="mx-auto w-40" />
        <p className="text-muted-foreground">Liên kết nâng hạng không hợp lệ.</p>
        <p className="text-sm text-muted-foreground">This upgrade link is not valid.</p>
      </main>
    );
  }
  return <UpgradeForm token={params.token} view={(await r.json()) as UpgradeView} />;
}
