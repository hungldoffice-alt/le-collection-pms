'use client';
import * as React from 'react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Ngăn trượt từ cạnh phải (rà giao diện 13/12): xem nhanh folio, bổ sung giấy tờ khách mà không rời màn hình.
 * Trượt vào 220 ms theo đường cong chung của hệ thống; máy bật "giảm chuyển động" thì hiện ngay (globals.css).
 * Điện thoại: chiếm gần hết màn hình, vẫn chừa mép trái để thấy đang ở trang nào.
 */
export const Sheet = DialogPrimitive.Root;
export const SheetTrigger = DialogPrimitive.Trigger;
export const SheetClose = DialogPrimitive.Close;

export const SheetContent = React.forwardRef<
  React.ElementRef<typeof DialogPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof DialogPrimitive.Content> & { wide?: boolean }
>(({ className, children, wide, ...props }, ref) => (
  <DialogPrimitive.Portal>
    <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-foreground/20 backdrop-blur-[2px] data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:duration-exit data-[state=closed]:ease-exit data-[state=open]:duration-200" />
    <DialogPrimitive.Content
      ref={ref}
      className={cn(
        'fixed inset-y-0 right-0 z-50 flex w-[min(100%-1.5rem,28rem)] flex-col gap-4 overflow-y-auto border-l bg-card p-5 pb-[calc(1.25rem+env(safe-area-inset-bottom))] shadow-sheet',
        'data-[state=open]:animate-in data-[state=open]:slide-in-from-right data-[state=open]:duration-overlay data-[state=open]:ease-brand',
        'data-[state=closed]:animate-out data-[state=closed]:slide-out-to-right data-[state=closed]:duration-exit data-[state=closed]:ease-exit',
        wide && 'w-[min(100%-1.5rem,44rem)]',
        className,
      )}
      {...props}
    >
      {children}
      <DialogPrimitive.Close className="absolute right-2 top-2 grid size-11 place-items-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground sm:size-9" aria-label="Đóng">
        <X className="size-4" />
      </DialogPrimitive.Close>
    </DialogPrimitive.Content>
  </DialogPrimitive.Portal>
));
SheetContent.displayName = 'SheetContent';

export const SheetHeader = ({ className, ...props }: React.HTMLAttributes<HTMLDivElement>) => <div className={cn('grid gap-1 pr-10', className)} {...props} />;
export const SheetTitle = React.forwardRef<React.ElementRef<typeof DialogPrimitive.Title>, React.ComponentPropsWithoutRef<typeof DialogPrimitive.Title>>(({ className, ...props }, ref) => (
  <DialogPrimitive.Title ref={ref} className={cn('font-display text-xl font-semibold', className)} {...props} />
));
SheetTitle.displayName = 'SheetTitle';
export const SheetDescription = React.forwardRef<React.ElementRef<typeof DialogPrimitive.Description>, React.ComponentPropsWithoutRef<typeof DialogPrimitive.Description>>(({ className, ...props }, ref) => (
  <DialogPrimitive.Description ref={ref} className={cn('text-sm text-muted-foreground', className)} {...props} />
));
SheetDescription.displayName = 'SheetDescription';
