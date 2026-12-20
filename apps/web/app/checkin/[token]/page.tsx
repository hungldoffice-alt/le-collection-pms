import type { Metadata } from 'next';
import { BrandLogo } from '@/components/pms/brand';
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
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-3 px-6 text-center">
        <BrandLogo variant="light" className="mx-auto w-40" />
        <p className="text-muted-foreground">Liên kết nhận phòng trước không hợp lệ.</p>
        <p className="text-sm text-muted-foreground">This pre-check-in link is not valid.</p>
      </main>
    );
  }
  return <CheckinForm token={params.token} view={(await r.json()) as PrearrivalView} />;
}
