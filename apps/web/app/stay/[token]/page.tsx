import type { Metadata } from 'next';
import { GuestNotFound } from '@/components/pms/guest-not-found';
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
    return legacy ? (
      <GuestNotFound title="Mã QR trong phòng không còn dùng" titleEn="This in-room QR code is no longer in use" message="Xin lỗi quý khách. Vui lòng quét mã QR trên phiếu nhận phòng, hoặc gọi lễ tân để được hỗ trợ." messageEn="We are sorry. Please scan the QR code on your check-in card, or call the front desk." />
    ) : (
      <GuestNotFound title="Mã QR không còn hiệu lực" titleEn="This QR code is not valid" message="Xin lỗi quý khách, mã này đã hết hạn hoặc không đúng. Vui lòng gọi lễ tân để được hỗ trợ." messageEn="We are sorry, this code has expired or is not correct. Please call the front desk." />
    );
  }
  const view = (await r.json()) as ConciergeView;
  return <StayClient token={params.token} initial={view} />;
}
