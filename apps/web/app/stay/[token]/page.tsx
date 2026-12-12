import type { Metadata } from 'next';
import { BrandLogo } from '@/components/pms/brand';
import { API_URL } from '@/lib/api';
import { StayClient } from './stay-client';
import type { ConciergeView } from './types';

export const metadata: Metadata = { title: 'Le Collection · Concierge', robots: { index: false, follow: false } };

/** Trang khách quét QR trong phòng: gửi yêu cầu, xem trạng thái, đánh giá kỳ lưu trú. Không cần đăng nhập. */
export default async function StayPage({ params }: { params: { token: string } }) {
  const r = await fetch(`${API_URL}/concierge/${encodeURIComponent(params.token)}`, { cache: 'no-store' }).catch(() => null);
  if (!r?.ok) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-3 px-6 text-center">
        <BrandLogo className="mx-auto w-40" />
        <p className="text-muted-foreground">Mã QR này không còn hiệu lực. Quý khách vui lòng liên hệ lễ tân.</p>
        <p className="text-sm text-muted-foreground">This QR code is no longer valid. Please contact the front desk.</p>
      </main>
    );
  }
  const view = (await r.json()) as ConciergeView;
  return <StayClient token={params.token} initial={view} />;
}
