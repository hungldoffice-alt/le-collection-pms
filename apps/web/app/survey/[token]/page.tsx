import type { Metadata } from 'next';
import { GuestNotFound } from '@/components/pms/guest-not-found';
import { API_URL } from '@/lib/api';
import { SurveyForm, type SurveyView } from './survey-form';

export const metadata: Metadata = { title: 'Le Collection · Khảo sát', robots: { index: false, follow: false } };

/** Khảo sát sau lưu trú: link trong tin cảm ơn (ZNS, WhatsApp, email). Không cần đăng nhập. */
export default async function SurveyPage(props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const r = await fetch(`${API_URL}/survey/${encodeURIComponent(params.token)}`, { cache: 'no-store' }).catch(() => null);
  if (!r?.ok) {
    return <GuestNotFound title="Liên kết khảo sát không hợp lệ" titleEn="This survey link is not valid" message="Xin lỗi quý khách, liên kết đã hết hạn hoặc đã được dùng. Mọi góp ý xin gọi trực tiếp cho chúng tôi." messageEn="We are sorry, the link has expired or was already used. We would love to hear from you by phone." />;
  }
  return <SurveyForm token={params.token} view={(await r.json()) as SurveyView} />;
}
