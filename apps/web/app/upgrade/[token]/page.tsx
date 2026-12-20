import type { Metadata } from 'next';
import { GuestNotFound } from '@/components/pms/guest-not-found';
import { API_URL } from '@/lib/api';
import { UpgradeForm, type UpgradeView } from './upgrade-form';

export const metadata: Metadata = { title: 'Le Collection · Nâng hạng phòng', robots: { index: false, follow: false } };

/** Phase 55: lời mời nâng hạng phòng trước khi đến. Không cần đăng nhập, không hiện thông tin cá nhân. */
export default async function UpgradePage(props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const ok = /^[A-Za-z0-9_-]{32}$/.test(params.token);
  const r = ok ? await fetch(`${API_URL}/upgrade/${params.token}`, { cache: 'no-store' }).catch(() => null) : null;
  if (!r?.ok) {
    return <GuestNotFound title="Liên kết nâng hạng không hợp lệ" titleEn="This upgrade link is not valid" message="Xin lỗi quý khách, ưu đãi đã hết hạn hoặc liên kết chưa đúng. Vui lòng gọi lễ tân để được tư vấn hạng phòng." messageEn="We are sorry, the offer has expired or the link is not correct. Please call the front desk for room options." />;
  }
  return <UpgradeForm token={params.token} view={(await r.json()) as UpgradeView} />;
}
