import Link from 'next/link';
import { Button } from '@/components/ui/button';

/** Rà UX 21/12: đường dẫn sai hoặc bản ghi không còn (đặt phòng, sự kiện, chứng từ đã xoá) có thông báo riêng, không lẫn với lỗi quyền. */
export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-md flex-col items-center gap-3 rounded-xl border border-dashed px-6 py-10 text-center">
      <h1 className="text-lg font-semibold">Không tìm thấy trang hoặc dữ liệu</h1>
      <p className="text-sm text-muted-foreground">
        Đường dẫn có thể đã cũ, gõ sai, hoặc bản ghi (đặt phòng, sự kiện, chứng từ) không còn. Kiểm tra lại đường dẫn, hoặc tìm bằng ô tìm kiếm (Ctrl+K).
      </p>
      <Button asChild className="mt-2"><Link href="/">Về màn hình chính</Link></Button>
    </div>
  );
}
