import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

/** Nhãn ngắn (1–3 từ). Màu mang nghĩa: success xong/đã thu, warning chờ xử lý, destructive lỗi/quá hạn, info đang diễn ra. */
export const badgeVariants = cva('inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium transition-colors', {
  variants: {
    variant: {
      default: 'bg-primary text-primary-foreground',
      secondary: 'bg-secondary text-secondary-foreground',
      outline: 'border border-border text-foreground',
      success: 'bg-success/10 text-success ring-1 ring-inset ring-success/25',
      warning: 'bg-warning/10 text-warning ring-1 ring-inset ring-warning/25',
      destructive: 'bg-destructive/10 text-destructive ring-1 ring-inset ring-destructive/25',
      info: 'bg-info/10 text-info ring-1 ring-inset ring-info/25',
      gold: 'bg-gold-soft text-[#7A5A14] dark:text-gold-deep',
    },
  },
  defaultVariants: { variant: 'secondary' },
});

export interface BadgeProps extends React.HTMLAttributes<HTMLSpanElement>, VariantProps<typeof badgeVariants> {}

export function Badge({ className, variant, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ variant }), className)} {...props} />;
}
