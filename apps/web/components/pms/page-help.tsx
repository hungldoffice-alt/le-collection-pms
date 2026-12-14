'use client';
import * as React from 'react';
import { usePathname } from 'next/navigation';
import Link from 'next/link';
import { CircleHelp, GraduationCap } from 'lucide-react';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { helpFor } from '@/lib/help';
import { lessonsFor } from '@/lib/getting-started';

/** Nút "?" cạnh tiêu đề trang: mở hướng dẫn ngắn của đúng màn hình đang xem (phím tắt Shift+?) */
export function PageHelpButton() {
  const pathname = usePathname();
  const help = helpFor(pathname ?? '/');
  const lessons = lessonsFor(pathname ?? '/');
  const [open, setOpen] = React.useState(false);
  React.useEffect(() => {
    if (!help) return;
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      if (e.key === '?' && !e.ctrlKey && !e.metaKey && !(t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)))) {
        e.preventDefault();
        setOpen(true);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [help]);
  if (!help) return null;
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <button type="button" className="inline-flex size-11 shrink-0 items-center justify-center rounded-full text-muted-foreground transition-colors hover:bg-muted hover:text-foreground print:hidden" aria-label={`Hướng dẫn: ${help.title}`} title="Hướng dẫn trang này (?)">
          <CircleHelp className="size-5" aria-hidden />
        </button>
      </DialogTrigger>
      <DialogContent className="max-h-[85vh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Hướng dẫn: {help.title}</DialogTitle>
          <DialogDescription>{help.intro}</DialogDescription>
        </DialogHeader>
        {help.steps?.length ? (
          <section className="space-y-2">
            <h3 className="text-sm font-medium">Các bước</h3>
            <ol className="list-decimal space-y-1.5 pl-5 text-[15px]">{help.steps.map((s) => <li key={s}>{s}</li>)}</ol>
          </section>
        ) : null}
        {help.tips?.length ? (
          <section className="space-y-2">
            <h3 className="text-sm font-medium">Lưu ý</h3>
            <ul className="list-disc space-y-1.5 pl-5 text-[15px] text-muted-foreground">{help.tips.map((s) => <li key={s}>{s}</li>)}</ul>
          </section>
        ) : null}
        {lessons.length ? (
          <section className="space-y-2 border-t pt-3">
            <h3 className="text-sm font-medium">Học bài này</h3>
            <ul className="space-y-1">
              {lessons.map((l) => (
                <li key={l.code}>
                  <Link href={`/start#${l.code}`} onClick={() => setOpen(false)} className="inline-flex min-h-11 items-center gap-2 text-[15px] font-medium text-primary underline-offset-4 hover:underline">
                    <GraduationCap className="size-4" aria-hidden />
                    Bài {l.code}: {l.title}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
