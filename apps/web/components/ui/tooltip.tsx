'use client';
import * as React from 'react';
import * as T from '@radix-ui/react-tooltip';
import { cn } from '@/lib/utils';

/** Gợi ý ngắn khi rê chuột. Không đặt thông tin bắt buộc trong tooltip (máy tính bảng không rê chuột được). */
export const TooltipProvider = T.Provider;
export function Tooltip({ content, children, side = 'top' }: { content: React.ReactNode; children: React.ReactNode; side?: 'top' | 'bottom' | 'left' | 'right' }) {
  return (
    <T.Root delayDuration={250}>
      <T.Trigger asChild>{children}</T.Trigger>
      <T.Portal>
        <T.Content side={side} sideOffset={6} className={cn('z-50 max-w-xs rounded-md bg-lagoon-900 px-2.5 py-1.5 text-xs text-white shadow-float dark:bg-foreground dark:text-background data-[state=delayed-open]:animate-in data-[state=delayed-open]:fade-in-0')}>
          {content}
        </T.Content>
      </T.Portal>
    </T.Root>
  );
}
