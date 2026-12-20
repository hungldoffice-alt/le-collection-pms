import type { Metadata } from 'next';
import { GuestNotFound } from '@/components/pms/guest-not-found';
import { API_URL } from '@/lib/api';
import { CheckinForm } from './checkin-form';
import type { PrearrivalView } from './types';

export const metadata: Metadata = { title: 'Le Collection · Nhận phòng trước', robots: { index: false, follow: false } };

/** Phase 167: trang nhận phòng trước của khách (liên kết riêng gửi 48 giờ trước ngày đến). Không cần đăng nhập, không trả lại số giấy tờ đã khai. */
export default async function CheckinPage(props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const ok = /^[A-Za-z0-9_-]{32}$/.test(params.token);
  const r = ok ? await fetch(`${API_URL}/prearrival/${params.token}`, { cache: 'no-store' }).catch(() => null) : null;
  if (!r?.ok) {
    return <GuestNotFound title="Liên kết nhận phòng trước không hợp lệ" titleEn="This pre-check-in link is not valid" message="Xin lỗi quý khách, liên kết đã hết hạn hoặc chưa đúng. Quý khách vẫn có thể làm thủ tục tại quầy lễ tân, hoặc gọi để chúng tôi gửi lại liên kết." messageEn="We are sorry, the link has expired or is not correct. You can still check in at the front desk, or call us for a new link." />;
  }
  return <CheckinForm token={params.token} view={(await r.json()) as PrearrivalView} />;
}
