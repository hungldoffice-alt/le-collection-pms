import { cn } from '@/lib/utils';

/**
 * Khung chờ màu kem (rà giao diện 13/12): giữ đúng chỗ của nội dung sắp tải để trang không giật.
 * Dải sáng lướt qua chậm; máy bật giảm chuyển động thì đứng yên.
 */
export function Skeleton({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) {
  return (
    <div
      aria-hidden
      className={cn('animate-shimmer rounded-md bg-[linear-gradient(90deg,hsl(var(--secondary))_0%,hsl(var(--card))_50%,hsl(var(--secondary))_100%)] bg-[length:200%_100%] motion-reduce:animate-none', className)}
      {...props}
    />
  );
}
