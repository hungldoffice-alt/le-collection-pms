import * as React from 'react';
import { Slot } from '@radix-ui/react-slot';
import { cva, type VariantProps } from 'class-variance-authority';
import { cn } from '@/lib/utils';

/**
 * Nút. Một màn hình chỉ có một nút `default` (hành động chính). Hành động phụ dùng `outline`/`ghost`.
 * `destructive` cho thao tác không hoàn tác (huỷ đặt phòng, đảo chứng từ). `gold` chỉ cho trải nghiệm khách (đặt phòng, VIP).
 */
export const buttonVariants = cva(
  // Rà giao diện 13/12: đổi màu, viền, bóng mượt 200 ms; bấm thì lún nhẹ (0,985) để tay cảm nhận đã nhận lệnh
  'inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium transition-[color,background-color,border-color,box-shadow,transform] active:scale-[0.985] disabled:pointer-events-none disabled:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-primary-hover active:bg-primary-hover',
        outline: 'border border-input bg-card hover:bg-accent hover:text-accent-foreground',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/80',
        ghost: 'hover:bg-accent hover:text-accent-foreground',
        destructive: 'bg-destructive text-destructive-foreground hover:bg-destructive/90',
        gold: 'bg-gold text-lagoon-900 hover:bg-gold/90',
        link: 'h-auto px-0 text-primary underline-offset-4 hover:underline',
      },
      size: { default: 'h-11 px-4', sm: 'h-11 px-3', lg: 'h-12 px-6 text-base', icon: 'size-11', touch: 'h-12 px-5 text-base' },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

export const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(({ className, variant, size, asChild = false, ...props }, ref) => {
  const Comp = asChild ? Slot : 'button';
  return <Comp ref={ref} className={cn(buttonVariants({ variant, size }), className)} {...props} />;
});
Button.displayName = 'Button';
