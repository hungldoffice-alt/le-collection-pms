'use client';
import { useState } from 'react';
import { cn } from '@/lib/utils';

/**
 * Mô tả dưới tiêu đề trang. Trên điện thoại chỉ một dòng để dữ liệu lên trước (rà giao diện 26/12, mã C4); chạm vào dòng mô tả
 * để đọc hết, chạm lần nữa để thu lại. Từ sm trở lên hiện đủ. Trình đọc màn hình luôn đọc đủ.
 */
export function PageDescription({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <p className={cn('max-w-prose text-sm text-muted-foreground', !open && 'line-clamp-1 sm:line-clamp-none')} onClick={() => setOpen((o) => !o)}>
      {children}
    </p>
  );
}
