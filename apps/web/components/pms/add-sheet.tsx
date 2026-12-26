'use client';
import { Plus } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle, SheetTrigger } from '@/components/ui/sheet';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';

type Props = {
  /** Chữ trên nút, vd "Thêm xe" */
  label: string;
  /** Tiêu đề ngăn, mặc định giống chữ trên nút */
  title?: string;
  description?: string;
  /** primary: nút chính của trang; small: nút phụ trong một khối */
  variant?: 'primary' | 'small';
  /** Giữ ngăn mở sau khi lưu (form nhập liên tiếp nhiều dòng) */
  keepOpen?: boolean;
  /** Mở sẵn khi vào trang (vd tới từ một đường dẫn đã chọn sẵn nội dung cần thêm) */
  defaultOpen?: boolean;
  className?: string;
  children: React.ReactNode;
};

/**
 * Form thêm mới nằm trong ngăn bên phải (rà giao diện 26/12, C3): trang mở ra là thấy danh sách, form chỉ hiện khi bấm nút "Thêm…".
 * Trên điện thoại ngăn chiếm cả màn hình. Lưu xong (FeedbackProvider phát sự kiện lc:action-ok từ form) thì ngăn tự đóng;
 * lỗi thì giữ nguyên để sửa. Đóng ngăn là bỏ nội dung đang nhập dở.
 */
export function AddSheet({ label, title, description, variant = 'small', keepOpen, defaultOpen = false, className, children }: Props) {
  const [open, setOpen] = useState(defaultOpen);
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!el || keepOpen) return;
    const done = () => setOpen(false);
    el.addEventListener('lc:action-ok', done);
    return () => el.removeEventListener('lc:action-ok', done);
  }, [el, keepOpen]);
  return (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetTrigger asChild>
        <button type="button" className={cn(variant === 'primary' ? ui.primary : ui.small, 'inline-flex items-center gap-1.5', className)}><Plus className="size-4" aria-hidden />{label}</button>
      </SheetTrigger>
      <SheetContent ref={setEl} className="w-full overflow-y-auto sm:max-w-xl">
        <SheetHeader>
          <SheetTitle>{title ?? label}</SheetTitle>
          {description ? <SheetDescription>{description}</SheetDescription> : <SheetDescription className="sr-only">Điền thông tin rồi lưu. Đóng ngăn là bỏ nội dung đang nhập.</SheetDescription>}
        </SheetHeader>
        <div className="mt-4 text-sm">{children}</div>
      </SheetContent>
    </Sheet>
  );
}
