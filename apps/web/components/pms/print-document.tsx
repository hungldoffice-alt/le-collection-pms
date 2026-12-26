import { brandPhone, fmtDate, fmtDateTime, printLabel, type PrintLangMode } from '@lc/shared';
import type { ReactNode } from 'react';
import { api } from '@/lib/server-api';
import { cn } from '@/lib/utils';
import { propertyLogo } from './brand';
import { PrintButton } from './print-button';

export interface PrintHeaderData {
  company: { name: string; nameEn?: string | null; taxCode: string; address: string; phone?: string | null; email?: string | null; website?: string | null };
  property: { id: string; name: string; address?: string | null } | null;
}

export const loadPrintHeader = (propertyId?: string | null) =>
  api<PrintHeaderData>(`/print-header${propertyId ? `?propertyId=${encodeURIComponent(propertyId)}` : ''}`).catch(
    () => ({ company: { name: 'Le Collection', taxCode: '', address: '' }, property: null }) as PrintHeaderData,
  );

/** Tiêu đề chuẩn (logo cơ sở, tên công ty, MST, địa chỉ, tên cơ sở) cho bản in. Dùng được ở trang không đăng nhập khi truyền sẵn data. */
export function PrintLetterhead({ data, propertyId, lang = 'vi' }: { data: PrintHeaderData; propertyId?: string | null; lang?: PrintLangMode }) {
  const pid = propertyId ?? data.property?.id ?? null;
  // Bản in dùng logo đứng trong suốt (giấy trắng), không tô nền. Logo cao bằng khối chữ bên cạnh (5 dòng) nên tiêu đề không cao thêm
  const logo = propertyLogo(pid).light;
  const c = data.company;
  return (
    // Kẻ Teal dưới tiêu đề kèm một đường Vàng mảnh; một số điện thoại chung, số cũ in nhầm không bao giờ in ra
    // print:!mt-0: hàng nút phía trên ẩn khi in nhưng vẫn là phần tử anh em, space-y sẽ đẩy tiêu đề xuống thêm một khoảng
    <header className="lc-print-keep flex items-center gap-4 border-b-2 print:!mt-0 border-[#0A4C4B] pb-3 shadow-[0_3px_0_0_#C9A24A]" style={{ printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={logo.src} alt="" width={logo.w} height={logo.h} className="h-20 w-auto max-w-[7rem] shrink-0 object-contain print:h-[18mm] print:max-w-[30mm]" style={{ printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }} />
      {/* Gọn cho bản in: MST, điện thoại, email, web chung một dòng; tên cơ sở bên phải hẹp hơn để tên công ty dài, tên tiếng Anh,
          địa chỉ thật không xuống dòng nhiều (phiếu song ngữ trên máy chủ từng lố 1 trang vì tiêu đề 9 dòng) */}
      <div className="min-w-0 flex-1 text-xs leading-snug print:leading-tight">
        <p className="text-sm font-semibold uppercase tracking-wide text-[#0A4C4B] print:text-xs">{lang === 'en' && c.nameEn ? c.nameEn : c.name}</p>
        {lang === 'both' && c.nameEn && <p className="text-2xs uppercase text-muted-foreground">{c.nameEn}</p>}
        {c.address && <p>{c.address}</p>}
        <p>{[c.taxCode && `${printLabel(lang, 'taxCode')}: ${c.taxCode}`, `${printLabel(lang, 'phone')}: ${brandPhone(c.phone)}`, c.email, c.website].filter(Boolean).join(' · ')}</p>
      </div>
      {data.property && (
        <div className="max-w-[32%] text-right text-xs leading-snug print:leading-tight">
          <p className="font-semibold">{data.property.name}</p>
          {data.property.address && <p className="text-muted-foreground">{data.property.address}</p>}
        </div>
      )}
    </header>
  );
}

/** Chữ ký cuối bản in: mỗi ô một chức danh, "(Ký, ghi rõ họ tên)" theo ngôn ngữ bản in. */
export function SignatureBlock({ roles, lang = 'vi' }: { roles: string[]; lang?: PrintLangMode }) {
  if (!roles.length) return null;
  return (
    <section className="lc-print-keep mt-8 grid gap-4 text-center text-sm print:mt-4" style={{ gridTemplateColumns: `repeat(${roles.length}, minmax(0, 1fr))` }}>
      {roles.map((r) => (
        <div key={r} className="space-y-1">
          <p className="font-semibold">{r}</p>
          <p className="text-2xs italic text-muted-foreground">{printLabel(lang, 'signHint')}</p>
          <div className="h-16 print:h-12" />
        </div>
      ))}
    </section>
  );
}

/**
 * KHUNG IN CHUẨN cho mọi module: tiêu đề công ty/cơ sở + logo, tên chứng từ in hoa (song ngữ khi cần), số chứng từ, ngày
 * dd/mm/yyyy, nội dung, ô ký, chân trang "In lúc … · Trang x/y" (số trang do trình duyệt in, xem globals.css @page).
 */
export async function PrintDocument({
  propertyId, title, titleEn, docNo, date, meta, signatures = [], note, actions, children, className, header, lang = 'vi',
}: {
  propertyId?: string | null;
  title: string;
  titleEn?: string;
  docNo?: string;
  date?: string | Date | null;
  meta?: ReactNode;
  signatures?: string[];
  note?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  /** Truyền sẵn khi trang không có đăng nhập (vd hoá đơn công khai) */
  header?: PrintHeaderData;
  /** Phase 84: ngôn ngữ nhãn khung in (MST, Số, Ngày, ô ký, In lúc). Mặc định tiếng Việt; bản in cho khách truyền vi / en / both. */
  lang?: PrintLangMode;
}) {
  const data = header ?? (await loadPrintHeader(propertyId));
  return (
    <article className={cn('lc-print-doc lc-light mx-auto max-w-4xl space-y-5 rounded-xl bg-card p-6 text-sm shadow-card print:max-w-none print:space-y-3 print:rounded-none print:p-0 print:shadow-none', className)}>
      <div className="flex flex-wrap justify-end gap-2 print:hidden" data-print="hide">{actions}<PrintButton /></div>
      <PrintLetterhead data={data} propertyId={propertyId} lang={lang} />
      <div className="text-center">
        <h1 className="text-lg font-bold uppercase tracking-wide">{title}</h1>
        {titleEn && <p className="text-xs uppercase text-muted-foreground">{titleEn}</p>}
        {(docNo || date) && (
          <p className="mt-1 text-xs tabular-nums">
            {docNo && <>{printLabel(lang, 'docNo')}: <span className="font-medium">{docNo}</span></>}
            {docNo && date && ' · '}
            {date && <>{printLabel(lang, 'date')} {fmtDate(date)}</>}
          </p>
        )}
        {meta && <div className="mt-1 text-xs text-muted-foreground">{meta}</div>}
      </div>
      {children}
      {/* Ghi chú, ô ký, chân trang đi liền nhau và không đứng một mình đầu trang sau (globals.css .lc-print-tail) */}
      <div className="lc-print-tail space-y-5 print:space-y-3">
        {note && <div className="text-xs text-muted-foreground">{note}</div>}
        <SignatureBlock roles={signatures} lang={lang} />
        <footer className="border-t pt-2 text-2xs text-muted-foreground">{printLabel(lang, 'printedAt')} {fmtDateTime(new Date())} · {data.company.name}</footer>
      </div>
    </article>
  );
}
