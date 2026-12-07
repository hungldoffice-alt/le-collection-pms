import * as React from 'react';
import { cva, type VariantProps } from 'class-variance-authority';
import { AlertTriangle, CheckCircle2, Info, OctagonX } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Thông báo trong trang. Nói rõ chuyện gì xảy ra và cần làm gì, không xin lỗi, không chung chung. */
const alertVariants = cva('relative flex gap-3 rounded-lg border p-3 text-sm [&>svg]:mt-0.5 [&>svg]:size-4 [&>svg]:shrink-0', {
  variants: {
    variant: {
      info: 'border-info/25 bg-info/5 text-foreground [&>svg]:text-info',
      success: 'border-success/25 bg-success/5 text-foreground [&>svg]:text-success',
      warning: 'border-warning/30 bg-warning/5 text-foreground [&>svg]:text-warning',
      destructive: 'border-destructive/30 bg-destructive/5 text-foreground [&>svg]:text-destructive',
    },
  },
  defaultVariants: { variant: 'info' },
});
const ICON = { info: Info, success: CheckCircle2, warning: AlertTriangle, destructive: OctagonX };

export function Alert({ variant = 'info', title, children, className }: VariantProps<typeof alertVariants> & { title?: string; children?: React.ReactNode; className?: string }) {
  const Icon = ICON[variant ?? 'info'];
  return (
    <div role={variant === 'destructive' ? 'alert' : 'status'} className={cn(alertVariants({ variant }), className)}>
      <Icon />
      <div className="grid gap-0.5">
        {title && <p className="font-medium">{title}</p>}
        {children && <div className="text-muted-foreground">{children}</div>}
      </div>
    </div>
  );
}
