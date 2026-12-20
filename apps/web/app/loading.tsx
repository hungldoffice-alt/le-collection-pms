import { Skeleton } from '@/components/ui/skeleton';

/** Rà UX 21/12: hiện khung chờ ngay khi chuyển trang (trước đây màn hình đứng yên tới khi máy chủ trả xong dữ liệu). */
export default function Loading() {
  return (
    <div role="status" aria-live="polite" className="space-y-4">
      <span className="sr-only">Đang tải trang…</span>
      <Skeleton className="h-8 w-64 max-w-full" />
      <Skeleton className="h-4 w-96 max-w-full" />
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-24" />)}
      </div>
      <Skeleton className="h-64" />
    </div>
  );
}
