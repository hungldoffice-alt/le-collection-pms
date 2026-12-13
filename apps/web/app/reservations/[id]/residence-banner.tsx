'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { IdCard } from 'lucide-react';
import type { OccupantForm } from '@/lib/api';
import { Alert } from '@/components/ui/alert';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { Skeleton } from '@/components/ui/skeleton';
import { useCan } from '@/components/pms/access';
import { loadOccupants } from '@/app/residence/actions';
import { OccupantEditor } from '@/app/residence/residence-client';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';

/**
 * Rà giao diện 13/12: khách đang ở hoặc đã trả phòng mà còn thiếu quốc tịch / số giấy tờ (chưa khai báo lưu trú).
 * Đang ở: vàng (còn trong hạn khai báo); đã trả phòng: đỏ (khai báo trễ). Bấm là mở ngăn bổ sung giấy tờ ngay tại đây,
 * dùng cùng biểu mẫu Khai báo lưu trú (máy chủ kiểm quyền, ghi nhật ký, che số giấy tờ như ở màn hình Khai báo lưu trú).
 */
/** Ngăn nhập / quét giấy tờ của mọi người ở (khách chính và người ở cùng), dùng chung biểu mẫu Khai báo lưu trú */
function useOccupantSheet(resId: string) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState<OccupantForm | null>(null);
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  const show = () => {
    setOpen(true);
    setErr('');
    setForm(null);
    start(async () => {
      const r = await loadOccupants(resId);
      if (r.error) setErr(r.error);
      else setForm(r.data ?? null);
    });
  };
  const sheet = (
    <Sheet open={open} onOpenChange={setOpen}>
      <SheetContent wide>
        <SheetHeader>
          <SheetTitle>Giấy tờ khách, khai báo lưu trú</SheetTitle>
          <SheetDescription>Nhập hoặc quét CCCD / hộ chiếu của từng người ở. Lưu xong, danh sách khai báo lưu trú cập nhật ngay.</SheetDescription>
        </SheetHeader>
        {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
        {!form && !err && pending && (
          <div className="space-y-2" role="status" aria-label="Đang tải giấy tờ">
            {[0, 1, 2].map((i) => <Skeleton key={i} className="h-24 w-full" />)}
          </div>
        )}
        {form && (
          <OccupantEditor
            form={form}
            onDone={() => {
              setOpen(false);
              router.refresh();
            }}
          />
        )}
      </SheetContent>
    </Sheet>
  );
  return { show, sheet };
}

export function ResidenceBanner({ resId, late, missing }: { resId: string; late: boolean; missing: string[] }) {
  const { show, sheet } = useOccupantSheet(resId);
  return (
    <>
      <Alert variant={late ? 'destructive' : 'warning'} title={late ? 'Chưa khai báo lưu trú (đã trả phòng)' : 'Chưa khai báo lưu trú'}>
        <span className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <span>Còn thiếu {missing.join(', ')} của khách chính. {late ? 'Bổ sung ngay rồi khai báo trễ ở màn hình Khai báo lưu trú.' : 'Bổ sung để khai báo lưu trú đúng hạn.'}</span>
          <button type="button" className={cn(ui.small, 'gap-2')} onClick={show}><IdCard className="size-4" />Bổ sung giấy tờ</button>
        </span>
      </Alert>
      {sheet}
    </>
  );
}

/** Bộ AI: nút trên thẻ Khách của đặt phòng, mở ngăn giấy tờ (quét QR / MRZ tại máy, hoặc AI khi cơ sở bật) cho khách chính và người ở cùng */
export function OccupantSheetButton({ resId, propertyId }: { resId: string; propertyId: string }) {
  const can = useCan();
  const { show, sheet } = useOccupantSheet(resId);
  if (!can('FO.RESIDENCE', propertyId)) return null;
  return (
    <>
      <button type="button" className={cn(ui.small, 'gap-1.5')} onClick={show}><IdCard className="size-4" aria-hidden />Giấy tờ, khai báo lưu trú</button>
      {sheet}
    </>
  );
}
