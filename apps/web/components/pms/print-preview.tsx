'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ExternalLink, Printer } from 'lucide-react';
import type { PrintLangMode } from '@lc/shared';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';

/** Một bản in mở trong cửa sổ xem trước. href là trang in sẵn có (vẫn mở riêng được, Ctrl+P như cũ). */
export interface PrintDoc {
  title: string;
  href: string;
  /** Trang in nhận ?lang=vi|en|both: hiện nút đổi ngôn ngữ */
  langs?: boolean;
  /** Ngôn ngữ đang chọn khi mở (mặc định theo quốc tịch khách) */
  lang?: PrintLangMode;
  /** Bản in có giá, ẩn được (?price=0|1): hiện nút Hiện giá / Ẩn giá. Giá trị là lựa chọn lúc mở. */
  price?: boolean;
  /** Chọn folio (?f=): '' = tất cả folio, mỗi folio một trang */
  folios?: { id: string; label: string }[];
  folioId?: string;
}

const LANGS: [PrintLangMode, string][] = [['vi', 'Tiếng Việt'], ['en', 'English'], ['both', 'Song ngữ']];

function docUrl(doc: PrintDoc, lang: PrintLangMode | undefined, folio: string, price: boolean, embed: boolean) {
  const u = new URL(doc.href, 'http://pms.local');
  if (embed) u.searchParams.set('embed', '1');
  if (doc.langs && lang) u.searchParams.set('lang', lang);
  if (doc.price !== undefined) u.searchParams.set('price', price ? '1' : '0');
  if (doc.folios) {
    if (folio) u.searchParams.set('f', folio);
    else u.searchParams.delete('f');
  }
  return u.pathname + u.search;
}

/**
 * Xem trước bản in trong cửa sổ bật lên ngay trên trang đang làm (điện thoại: toàn màn hình), thay cho mở tab mới.
 * Trang in nạp trong khung cùng nguồn (?embed=1: layout bỏ thanh trên, menu). Nút In gọi in của khung, nên nhật ký in folio
 * (beforeprint) và dấu "Bản in lại" chạy như khi in ở trang riêng. In xong vẫn ở nguyên trang; Đóng hoặc Esc trả về chỗ cũ.
 */
export function PrintPreviewDialog({ doc, onClose }: { doc: PrintDoc | null; onClose: () => void }) {
  const [lang, setLang] = useState<PrintLangMode | undefined>(doc?.lang);
  const [folio, setFolio] = useState(doc?.folioId ?? '');
  const [price, setPrice] = useState(doc?.price ?? true);
  const [loading, setLoading] = useState(true);
  const frame = useRef<HTMLIFrameElement>(null);
  const printBtn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    setLang(doc?.lang);
    setFolio(doc?.folioId ?? '');
    setPrice(doc?.price ?? true);
  }, [doc]);
  const src = doc ? docUrl(doc, lang, folio, price, true) : '';
  useEffect(() => setLoading(true), [src]);
  const print = () => {
    const w = frame.current?.contentWindow;
    if (!w || loading) return;
    w.focus();
    w.print();
  };

  return (
    <Dialog open={!!doc} onOpenChange={(o) => !o && onClose()}>
      <DialogContent
        aria-describedby={undefined}
        // mở ra thì con trỏ ở nút In (Enter là in), không ở nút ngôn ngữ đầu tiên
        onOpenAutoFocus={(e) => { e.preventDefault(); printBtn.current?.focus(); }}
        className="inset-0 top-0 flex h-dvh max-h-dvh flex-col gap-0 rounded-none p-0 pb-[env(safe-area-inset-bottom)] sm:inset-auto sm:left-1/2 sm:top-1/2 sm:h-[92dvh] sm:max-h-[92dvh] sm:w-[calc(100%-2rem)] sm:max-w-5xl sm:rounded-2xl sm:pb-0"
      >
        {doc && (
          <>
            <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3 pr-14">
              <DialogTitle className="mr-auto text-base">{doc.title}</DialogTitle>
              {doc.folios && doc.folios.length > 1 && (
                <select className={cn(ui.input, 'h-9 w-auto py-0 text-sm')} value={folio} onChange={(e) => setFolio(e.target.value)} aria-label="Chọn folio">
                  {doc.folios.map((f) => <option key={f.id} value={f.id}>Folio {f.label}</option>)}
                  <option value="">Tất cả folio</option>
                </select>
              )}
              {doc.langs && (
                <span className="flex gap-1 text-xs" role="group" aria-label="Ngôn ngữ bản in">
                  {LANGS.map(([k, l]) => (
                    <button key={k} type="button" aria-pressed={k === lang} onClick={() => setLang(k)} className={cn('rounded-md border px-2 py-1.5', k === lang ? 'border-primary bg-primary/10 font-medium' : 'border-border hover:bg-accent')}>
                      {l}
                    </button>
                  ))}
                </span>
              )}
              {doc.price !== undefined && (
                <span className="flex gap-1 text-xs" role="group" aria-label="Giá trên bản in">
                  {([[true, 'Hiện giá'], [false, 'Ẩn giá']] as const).map(([k, l]) => (
                    <button key={l} type="button" aria-pressed={k === price} onClick={() => setPrice(k)} className={cn('rounded-md border px-2 py-1.5', k === price ? 'border-primary bg-primary/10 font-medium' : 'border-border hover:bg-accent')}>
                      {l}
                    </button>
                  ))}
                </span>
              )}
              <a href={docUrl(doc, lang, folio, price, false)} target="_blank" rel="noopener" className={cn(ui.ghost, 'gap-1 text-xs')} title="Mở bản in trong tab mới">
                <ExternalLink className="size-3.5" />Tab mới
              </a>
              <button ref={printBtn} type="button" className={cn(ui.primary, 'gap-2')} onClick={print} aria-disabled={loading}>
                <Printer className="size-4" />In
              </button>
            </div>
            <div className="relative min-h-0 flex-1 bg-muted/40">
              {loading && (
                <div className="absolute inset-0 mx-auto max-w-3xl space-y-3 p-6" role="status" aria-label="Đang tải bản in">
                  <Skeleton className="h-14 w-full" />
                  <Skeleton className="mx-auto h-6 w-1/2" />
                  {[0, 1, 2, 3, 4, 5].map((i) => <Skeleton key={i} className="h-7 w-full" />)}
                </div>
              )}
              <iframe ref={frame} key={src} src={src} title={doc.title} onLoad={() => setLoading(false)} className={cn('size-full border-0', loading && 'invisible')} />
            </div>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** Nút mở một bản in trong cửa sổ xem trước, dùng được trong trang máy chủ */
export function PrintPreviewButton({ doc, className, children }: { doc: PrintDoc; className?: string; children: ReactNode }) {
  const [open, setOpen] = useState<PrintDoc | null>(null);
  return (
    <>
      <button type="button" className={className} onClick={() => setOpen(doc)}>{children}</button>
      <PrintPreviewDialog doc={open} onClose={() => setOpen(null)} />
    </>
  );
}
