import type { Metadata } from 'next';
import { BrandLogo } from '@/components/pms/brand';
import { API_URL } from '@/lib/api';
import { StayClient } from './stay-client';
import type { ConciergeView } from './types';

export const metadata: Metadata = { title: 'Le Collection · Concierge', robots: { index: false, follow: false } };

/** Trang khách quét QR (phiếu nhận phòng theo lượt ở, hoặc QR in sẵn nếu cơ sở bật): gửi yêu cầu, xem trạng thái, đánh giá kỳ lưu trú. Không cần đăng nhập. */
export default async function StayPage(props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const r = await fetch(`${API_URL}/concierge/${encodeURIComponent(params.token)}`, { cache: 'no-store' }).catch(() => null);
  if (!r?.ok) {
    // Phase 116: QR in sẵn trong phòng đã tắt; khách dùng QR trên phiếu nhận phòng (theo lượt ở)
    const code = r ? ((await r.json().catch(() => ({}))) as { code?: string }).code : undefined;
    const legacy = code === 'ROOM_QR_DISABLED';
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-3 px-6 text-center">
        <BrandLogo variant="light" className="mx-auto w-40" />
        <p className="text-muted-foreground">{legacy ? 'Mã QR dán trong phòng không còn dùng. Quý khách vui lòng quét mã QR trên phiếu nhận phòng, hoặc liên hệ lễ tân.' : 'Mã QR này không còn hiệu lực. Quý khách vui lòng liên hệ lễ tân.'}</p>
        <p className="text-sm text-muted-foreground">{legacy ? 'The in-room QR code is no longer in use. Please scan the QR code on your check-in card, or contact the front desk.' : 'This QR code is no longer valid. Please contact the front desk.'}</p>
      </main>
    );
  }
  const view = (await r.json()) as ConciergeView;
  return <StayClient token={params.token} initial={view} />;
}
