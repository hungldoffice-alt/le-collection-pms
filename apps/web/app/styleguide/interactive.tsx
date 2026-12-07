'use client';
import { Button } from '@/components/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Tooltip, TooltipProvider } from '@/components/ui/tooltip';

export function DemoInteractive() {
  return (
    <TooltipProvider>
      <div className="flex flex-wrap items-center gap-2">
        <Dialog>
          <DialogTrigger asChild><Button variant="outline">Mở hộp thoại</Button></DialogTrigger>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>Huỷ đặt phòng LC-2412-0087?</DialogTitle>
              <DialogDescription>Tiền cọc 1.200.000 VND sẽ được giữ theo chính sách huỷ. Không hoàn tác được.</DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <DialogClose asChild><Button variant="outline">Giữ đặt phòng</Button></DialogClose>
              <Button variant="destructive">Huỷ đặt phòng</Button>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <DropdownMenu>
          <DropdownMenuTrigger asChild><Button variant="outline">Menu thao tác</Button></DropdownMenuTrigger>
          <DropdownMenuContent>
            <DropdownMenuItem>Đổi phòng</DropdownMenuItem>
            <DropdownMenuItem>Gia hạn</DropdownMenuItem>
            <DropdownMenuItem>In phiếu đăng ký</DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <Tooltip content="Doanh thu phòng bình quân trên mỗi phòng có sẵn"><Button variant="ghost">RevPAR là gì?</Button></Tooltip>
      </div>
      <Tabs defaultValue="a" className="mt-3">
        <TabsList><TabsTrigger value="a">Đang ở</TabsTrigger><TabsTrigger value="b">Đến hôm nay</TabsTrigger><TabsTrigger value="c">Đi hôm nay</TabsTrigger></TabsList>
        <TabsContent value="a" className="text-sm text-muted-foreground">12 phòng có khách.</TabsContent>
        <TabsContent value="b" className="text-sm text-muted-foreground">5 khách đến.</TabsContent>
        <TabsContent value="c" className="text-sm text-muted-foreground">3 khách trả phòng.</TabsContent>
      </Tabs>
    </TooltipProvider>
  );
}
