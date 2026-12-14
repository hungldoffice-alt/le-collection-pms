import type { Metadata } from 'next';
import { api, ApiError } from '@/lib/server-api';
import { Alert } from '@/components/ui/alert';
import { BrandMark } from '@/components/pms/brand';
import { PrintButton } from '@/components/pms/print-button';
import { fmtDate } from '@lc/shared';

export const metadata: Metadata = { title: 'Phiếu ăn sáng · Le Collection', robots: { index: false, follow: false } };

interface Vouchers { code: string; property: string; guest: string; rooms: string[]; ratePlan: string | null; included: boolean; vouchers: { date: string; code: string; adults: number; children: number; used: boolean }[] }
const WD = ['Chủ nhật', 'Thứ hai', 'Thứ ba', 'Thứ tư', 'Thứ năm', 'Thứ sáu', 'Thứ bảy'];
const WD_EN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

/** Phiếu ăn sáng song ngữ, in cắt theo ô và đưa khách khi nhận phòng */
export default async function BreakfastVouchersPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  let v: Vouchers;
  try {
    v = await api<Vouchers>(`/reservations/${params.id}/breakfast-vouchers`);
  } catch (e) {
    return <Alert variant="destructive">{e instanceof ApiError && e.status === 403 ? 'Bạn không có quyền xem đặt phòng này.' : 'Không tải được đặt phòng.'}</Alert>;
  }
  return (
    <article className="mx-auto max-w-3xl space-y-4 p-6 print:max-w-none print:p-0">
      <div className="flex items-start justify-between gap-4 print:hidden">
        <div>
          <h1 className="font-display text-2xl font-semibold">Phiếu ăn sáng</h1>
          <p className="text-sm text-muted-foreground">{v.code} · phòng {v.rooms.join(', ')} · {v.guest}</p>
        </div>
        {v.vouchers.length > 0 && <PrintButton />}
      </div>
      {!v.included ? (
        <Alert>Mã giá {v.ratePlan ?? '(không có)'} không kèm ăn sáng. Nhà hàng sẽ tính tiền vào phòng nếu khách dùng bữa sáng.</Alert>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 print:grid-cols-2">
          {v.vouchers.map((x) => {
            const wd = new Date(x.date + 'T00:00:00Z').getUTCDay();
            return (
              <section key={x.date} className="break-inside-avoid space-y-2 rounded-xl border-2 border-dashed p-4">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="flex items-center gap-2 font-display text-lg font-semibold"><BrandMark className="h-8 print:[print-color-adjust:exact]" />{v.property}</h2>
                  <span className="text-xs tabular-nums text-muted-foreground">{x.code}</span>
                </div>
                <p className="text-sm">Phiếu ăn sáng · Breakfast voucher</p>
                <p className="text-2xl font-semibold tabular-nums">{fmtDate(x.date)}</p>
                <p className="text-sm text-muted-foreground">{WD[wd]} · {WD_EN[wd]}</p>
                <dl className="grid grid-cols-2 gap-1 text-sm">
                  <dt className="text-muted-foreground">Phòng / Room</dt><dd className="font-medium">{v.rooms.join(', ')}</dd>
                  <dt className="text-muted-foreground">Khách / Guests</dt><dd className="font-medium">{x.adults} người lớn{x.children ? `, ${x.children} trẻ em` : ''}</dd>
                </dl>
                {x.used && <p className="text-xs font-medium text-muted-foreground print:hidden">Đã dùng</p>}
              </section>
            );
          })}
        </div>
      )}
    </article>
  );
}
