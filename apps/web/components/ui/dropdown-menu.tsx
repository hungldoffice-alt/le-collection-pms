'use client';
import * as React from 'react';
import * as Menu from '@radix-ui/react-dropdown-menu';
import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

export const DropdownMenu = Menu.Root;
export const DropdownMenuTrigger = Menu.Trigger;
export const DropdownMenuGroup = Menu.Group;
export const DropdownMenuRadioGroup = Menu.RadioGroup;
/** Mục chọn một trong nhóm: mục đang chọn có dấu tích bên phải; chọn xong menu vẫn mở để thấy kết quả */
export const DropdownMenuRadioItem = React.forwardRef<React.ElementRef<typeof Menu.RadioItem>, React.ComponentPropsWithoutRef<typeof Menu.RadioItem>>(({ className, children, onSelect, ...props }, ref) => (
  <Menu.RadioItem ref={ref} onSelect={(e) => { e.preventDefault(); onSelect?.(e); }} className={cn('relative flex cursor-default select-none items-center gap-2 rounded-md py-1.5 pl-2 pr-8 text-sm outline-none data-[disabled]:pointer-events-none data-[highlighted]:bg-accent data-[state=checked]:font-medium data-[disabled]:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0', className)} {...props}>
    {children}
    <Menu.ItemIndicator className="absolute right-2 inline-flex items-center text-primary"><Check aria-hidden /></Menu.ItemIndicator>
  </Menu.RadioItem>
));
DropdownMenuRadioItem.displayName = 'DropdownMenuRadioItem';

/**
 * Menu không vượt màn hình (kiểm toán giao diện 27/12): cao hơn chỗ còn trống thì cuộn trong menu (trước đây phần dưới bị cắt, không bấm tới được
 * khi điện thoại xoay ngang), rộng hơn màn hình thì chữ trong mục xuống dòng (điện thoại 320px).
 */
export const DropdownMenuContent = React.forwardRef<React.ElementRef<typeof Menu.Content>, React.ComponentPropsWithoutRef<typeof Menu.Content>>(({ className, sideOffset = 6, ...props }, ref) => (
  <Menu.Portal>
    <Menu.Content ref={ref} sideOffset={sideOffset} className={cn('z-50 max-h-[var(--radix-dropdown-menu-content-available-height)] min-w-44 max-w-[calc(100vw-1rem)] overflow-y-auto overflow-x-hidden rounded-lg border bg-popover p-1 text-popover-foreground shadow-float data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-[0.98] data-[state=open]:duration-overlay data-[state=open]:ease-brand data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:duration-exit data-[state=closed]:ease-exit', className)} {...props} />
  </Menu.Portal>
));
DropdownMenuContent.displayName = 'DropdownMenuContent';
export const DropdownMenuItem = React.forwardRef<React.ElementRef<typeof Menu.Item>, React.ComponentPropsWithoutRef<typeof Menu.Item> & { destructive?: boolean }>(({ className, destructive, ...props }, ref) => (
  <Menu.Item ref={ref} className={cn('relative flex cursor-default select-none items-center gap-2 rounded-md px-2 py-1.5 text-sm outline-none data-[disabled]:pointer-events-none data-[highlighted]:bg-accent data-[disabled]:opacity-50 [&_svg]:size-4', destructive && 'text-destructive data-[highlighted]:bg-destructive/10', className)} {...props} />
));
DropdownMenuItem.displayName = 'DropdownMenuItem';
export const DropdownMenuLabel = ({ className, ...props }: React.ComponentPropsWithoutRef<typeof Menu.Label>) => <Menu.Label className={cn('px-2 py-1.5 text-xs text-muted-foreground', className)} {...props} />;
export const DropdownMenuSeparator = ({ className, ...props }: React.ComponentPropsWithoutRef<typeof Menu.Separator>) => <Menu.Separator className={cn('-mx-1 my-1 h-px bg-border', className)} {...props} />;
