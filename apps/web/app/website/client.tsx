'use client';
import * as React from 'react';
import { ExternalLink, Loader2, RotateCw } from 'lucide-react';
import { useDiscardGuard, useUnsavedChanges } from '@/components/pms/unsaved';
import { ui } from '@/lib/ui';
import { canEmbedWebsite, websiteUrlFor } from '@/lib/website-frame';
import { openWebsiteAdmin } from './actions';

const WHAT = 'Nội dung website';

/**
 * Trang quản trị website ngay trong PMS (khung iframe), đăng nhập sẵn bằng tài khoản PMS qua vé một lần.
 * Khác site với PMS thì khung không giữ được đăng nhập: chỉ còn nút mở thẻ mới.
 */
export function WebsiteAdmin({ siteUrl }: { siteUrl: string }) {
  const frame = React.useRef<HTMLIFrameElement>(null);
  const asked = React.useRef(false);
  const [embed, setEmbed] = React.useState<boolean | null>(null);
  const [link, setLink] = React.useState(siteUrl);
  const [src, setSrc] = React.useState('');
  const [loaded, setLoaded] = React.useState(false);
  const [msg, setMsg] = React.useState('');
  const [dirty, setDirty] = React.useState(false);
  const [pending, start] = React.useTransition();
  const discard = useDiscardGuard();
  useUnsavedChanges(dirty, WHAT);

  const load = React.useCallback(() => {
    setMsg('');
    setLoaded(false);
    start(async () => {
      const r = await openWebsiteAdmin();
      if (r.url) { setDirty(false); setSrc(websiteUrlFor(r.url, window.location)); }
      else setMsg(r.error ?? 'Không mở được trang quản trị');
    });
  }, []);

  React.useEffect(() => {
    // Mỗi lần vào chỉ xin một vé (React chạy effect hai lần ở bản phát triển)
    if (asked.current) return;
    asked.current = true;
    const ok = canEmbedWebsite(siteUrl, window.location);
    setLink(websiteUrlFor(siteUrl, window.location));
    setEmbed(ok);
    if (ok) load();
  }, [siteUrl, load]);

  React.useEffect(() => {
    if (!src) return;
    const origin = new URL(src).origin;
    const onMessage = (e: MessageEvent) => {
      if (e.origin !== origin || e.source !== frame.current?.contentWindow) return;
      if (e.data?.type === 'lc-cms-activity') window.dispatchEvent(new Event('lc:activity'));
      if (e.data?.type === 'lc-cms-dirty') setDirty(e.data.dirty === true);
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [src]);

  const openTab = () => {
    // mở thẻ ngay trong lúc bấm để trình duyệt không chặn cửa sổ bật lên, rồi mới gán địa chỉ
    const tab = window.open('about:blank', '_blank');
    start(async () => {
      const r = await openWebsiteAdmin();
      if (r.url && tab) { tab.location.href = websiteUrlFor(r.url, window.location); setMsg(''); }
      else { tab?.close(); setMsg(r.error ?? 'Trình duyệt chặn thẻ mới. Cho phép cửa sổ bật lên rồi bấm lại.'); }
    });
  };

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {embed && (
          <button type="button" className={ui.ghost} disabled={pending} onClick={async () => { if (await discard(dirty, WHAT)) load(); }}>
            <RotateCw className="size-4" aria-hidden />Tải lại
          </button>
        )}
        <button type="button" className={embed === false ? ui.primary : ui.ghost} disabled={pending} onClick={openTab}>
          <ExternalLink className="size-4" aria-hidden />Mở trong thẻ mới
        </button>
        <a className="inline-flex h-touch items-center px-2 text-sm underline" href={link} target="_blank" rel="noreferrer">Xem website</a>
      </div>
      {msg && <p role="alert" className="text-sm text-destructive">{msg}</p>}
      {embed === false && <p className="max-w-prose text-sm text-muted-foreground">Địa chỉ PMS đang mở khác tên miền với website nên trình duyệt không cho đăng nhập ngay trong trang này. Bấm Mở trong thẻ mới để vào trang quản trị.</p>}
      {embed !== false && !msg && (
        <div className="relative h-[calc(100dvh-18.5rem)] min-h-[36rem] overflow-hidden rounded-xl border bg-card">
          {!loaded && (
            <p role="status" className="absolute inset-0 flex items-center justify-center gap-2 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden />Đang mở trang quản trị…
            </p>
          )}
          {src && <iframe key={src} ref={frame} src={src} title="Trang quản trị nội dung website" className="relative h-full w-full" onLoad={() => setLoaded(true)} />}
        </div>
      )}
    </div>
  );
}
