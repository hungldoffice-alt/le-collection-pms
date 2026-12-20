import type { Metadata } from 'next';
import { BrandLogo } from '@/components/pms/brand';
import { API_URL } from '@/lib/api';
import { SurveyForm, type SurveyView } from './survey-form';

export const metadata: Metadata = { title: 'Le Collection · Khảo sát', robots: { index: false, follow: false } };

/** Khảo sát sau lưu trú: link trong tin cảm ơn (ZNS, WhatsApp, email). Không cần đăng nhập. */
export default async function SurveyPage(props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const r = await fetch(`${API_URL}/survey/${encodeURIComponent(params.token)}`, { cache: 'no-store' }).catch(() => null);
  if (!r?.ok) {
    return (
      <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-3 px-6 text-center">
        <BrandLogo variant="light" className="mx-auto w-40" />
        <p className="text-muted-foreground">Liên kết khảo sát không hợp lệ.</p>
        <p className="text-sm text-muted-foreground">This survey link is not valid.</p>
      </main>
    );
  }
  return <SurveyForm token={params.token} view={(await r.json()) as SurveyView} />;
}
