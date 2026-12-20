import type { Metadata } from 'next';
import { parsePrintLang, printLabel as L, printLines, type PrintLangMode } from '@lc/shared';
import type { ReservationOverview } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { Alert } from '@/components/ui/alert';
import { PrintDocument } from '@/components/pms/print-document';
import { PrintLangSwitch } from '@/components/pms/print-lang';
import { guestOrigin, qrSvg } from '@/lib/guest-origin';

export const metadata: Metadata = { title: `${L('vi', 'stayPassTitle')} / ${L('en', 'stayPassTitle')} · Le Collection`, robots: { index: false, follow: false } };
const ERR_403 = 'Bạn không có quyền xem QR của đặt phòng này.'; // i18n-ok: thông báo cho nhân viên
const ERR_NONE = 'Đặt phòng chưa có QR dịch vụ phòng còn hiệu lực (cấp khi nhận phòng).'; // i18n-ok

type Pass = { id: string; room: string; token: string | null; path: string | null; revokedAt: string | null };

/** Phase 116: phiếu QR dịch vụ phòng theo lượt ở, đưa khách khi nhận phòng (mặc định song ngữ). Không in tên khách. */
export default async function StayPassPage(
  props: { params: Promise<{ id: string }>; searchParams: Promise<{ lang?: string }> }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  let r: ReservationOverview;
  let passes: Pass[];
  try {
    [r, { passes }] = await Promise.all([api<ReservationOverview>(`/reservations/${params.id}/overview`), api<{ passes: Pass[] }>(`/reservations/${params.id}/stay-passes`)]);
  } catch (e) {
    return <Alert variant="destructive">{e instanceof ApiError && e.status === 403 ? ERR_403 : ERR_NONE}</Alert>;
  }
  const active = passes.filter((p) => !p.revokedAt && p.token && p.path);
  if (!active.length) return <Alert>{ERR_NONE}</Alert>;
  const lang: PrintLangMode = parsePrintLang(searchParams.lang, 'both');
  const origin = await guestOrigin();
  const cards = await Promise.all(active.map(async (p) => ({ ...p, svg: await qrSvg(origin + p.path!) })));
  // Tiêu đề bản in luôn song ngữ Việt / Anh (rà UX 21/12), phần thân theo ngôn ngữ đã chọn
  const title = { title: L('vi', 'stayPassTitle'), titleEn: L('en', 'stayPassTitle') };
  return (
    <PrintDocument lang={lang} propertyId={r.property.id} {...title} docNo={r.code} date={r.checkIn} actions={<PrintLangSwitch base={`/reservations/${r.id}/stay-pass`} lang={lang} />}>
      <div className="grid gap-6 sm:grid-cols-2 print:grid-cols-2">
        {cards.map((c) => (
          <section key={c.id} className="flex break-inside-avoid flex-col items-center gap-3 rounded-xl border p-6 text-center">
            <p className="font-display text-3xl font-semibold">{L(lang, 'room')} {c.room}</p>
            <div className="w-56" dangerouslySetInnerHTML={{ __html: c.svg }} />
            {printLines(lang, 'stayPassScan').map((t) => <p key={t} className="text-sm leading-snug">{t}</p>)}
            {printLines(lang, 'stayPassValid').map((t) => <p key={t} className="text-xs text-muted-foreground">{t}</p>)}
            {printLines(lang, 'stayPassKeep').map((t) => <p key={t} className="text-xs font-medium">{t}</p>)}
          </section>
        ))}
      </div>
    </PrintDocument>
  );
}
