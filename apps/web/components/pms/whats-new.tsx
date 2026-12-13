'use client';
import { fmtDate } from '@lc/shared';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { markReleaseSeenAction } from '@/app/shell-actions';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import type { ReleaseNote } from '@/lib/release-notes';
import { ui } from '@/lib/ui';

const dmy = (s: string | null | undefined) => fmtDate(s);
const SEEN_KEY = 'lc-whats-new-seen';

/** Hộp "Có gì mới": hiện một lần sau mỗi lần cập nhật máy, chỉ các mục liên quan đến vai trò của người dùng */
export function WhatsNew({ notes, latest }: { notes: ReleaseNote[]; latest: string }) {
  // Mở sau khi tải trang (không mở lúc dựng ở máy chủ). Đã bấm Đã hiểu cho bản này trong phiên thì không mở lại,
  // kể cả khi máy chủ chưa ghi nhận kịp (mất mạng, lỗi), để hộp không hiện lại ở mọi trang.
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!notes.length) return;
    let seen = '';
    try {
      seen = window.sessionStorage.getItem(SEEN_KEY) ?? '';
    } catch {
      seen = '';
    }
    if (seen !== latest) setOpen(true);
  }, [notes.length, latest]);
  const close = () => {
    setOpen(false);
    try {
      window.sessionStorage.setItem(SEEN_KEY, latest);
    } catch {
      /* trình duyệt chặn lưu trữ: vẫn dựa vào máy chủ */
    }
    void markReleaseSeenAction(latest);
  };
  if (!notes.length) return null;
  return (
    <Dialog open={open} onOpenChange={(o) => !o && close()}>
      <DialogContent className="lc-whats-new max-h-[85dvh] overflow-y-auto sm:max-w-lg print:hidden">
        <DialogHeader>
          <DialogTitle>Có gì mới</DialogTitle>
          <DialogDescription>Hệ thống vừa được cập nhật. Những thay đổi liên quan đến công việc của anh/chị:</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {notes.map((n) => (
            <section key={n.id} className="space-y-1.5">
              <h3 className="text-sm font-semibold">{n.title} <span className="font-normal text-muted-foreground">({dmy(n.date)})</span></h3>
              <ul className="space-y-1.5 text-sm">
                {n.items.map((i, k) => (
                  <li key={k} className="flex gap-2">
                    <span className={`mt-0.5 h-fit shrink-0 rounded px-1.5 text-2xs font-medium ${i.kind === 'Lưu ý' ? 'bg-warning/15 text-foreground' : i.kind === 'Mới' ? 'bg-primary/10 text-primary' : 'bg-muted text-muted-foreground'}`}>{i.kind}</span>
                    <span>{i.text}</span>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
        <DialogFooter>
          <Link href="/whats-new" className={ui.ghost} onClick={close}>Xem tất cả</Link>
          <button type="button" className={ui.primary} onClick={close}>Đã hiểu</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
