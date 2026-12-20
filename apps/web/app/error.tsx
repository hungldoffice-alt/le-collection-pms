'use client';

import Link from 'next/link';
import { Button } from '@/components/ui/button';

/**
 * Kiểm toán 14/12/2026: trang nào ném lỗi khi tải (thường là API trả 403 vì tài khoản chưa có quyền xem trang đó)
 * thì hiện thông báo dễ hiểu kèm nút về màn hình chính, thay cho màn hình trắng "Application error" của Next.
 * Bản build production ẩn nội dung lỗi phía máy chủ, nên chỉ hiện mã lỗi (digest) để CNTT tra nhật ký.
 */
export default function PageError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-10 text-center">
      <h1 className="text-lg font-semibold">Không mở được trang này</h1>
      <p className="text-sm text-muted-foreground">
        Có thể tài khoản của bạn chưa được cấp quyền xem trang này tại cơ sở đang chọn, hoặc máy chủ đang bận. Thử lại sau ít phút; nếu vẫn lỗi, báo quản lý hoặc bộ phận CNTT.
      </p>
      {error.digest && <p className="text-xs text-muted-foreground">Mã lỗi: {error.digest}</p>}
      <div className="mt-2 flex gap-2">
        <Button variant="outline" onClick={() => reset()}>Thử lại</Button>
        <Button asChild><Link href="/">Về màn hình chính</Link></Button>
      </div>
    </div>
  );
}
