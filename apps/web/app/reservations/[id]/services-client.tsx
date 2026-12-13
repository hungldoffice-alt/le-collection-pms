'use client';
import { DateInput } from '@/components/pms/date-input';
import { Coffee } from 'lucide-react';
import { NumInput } from '@/components/ui/num-input';
import { useState, useTransition } from 'react';
import { MEAL_PLAN_VI, type MealPlan, type ReservationServiceRow, type SpecialService } from '@/lib/api';
import { Money } from '@/components/pms/layout';
import { dmy } from '@/lib/format';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { bookService, cancelService, completeService } from '../../guest-services/actions';
import { updateReservation } from '../actions';

const STATUS: Record<string, string> = { PENDING: 'Chờ chuẩn bị', DONE: 'Đã xong', CANCELLED: 'Đã huỷ' };

function useAct() {
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  const act = (fn: () => Promise<{ error?: string }>, done?: () => void) =>
    start(async () => {
      setErr('');
      const r = await fn();
      if (r.error) setErr(r.error);
      else done?.();
    });
  return { act, pending, err };
}

/** Dịch vụ đặc biệt đặt cho khách: hoa, bánh, trái cây… Buồng phòng thấy ở trang Dịch vụ khách theo ngày. */
export function ServicesPanel({ resId, list, catalog, from, to, canBook, checkedIn }: { resId: string; list: ReservationServiceRow[]; catalog: SpecialService[]; from: string; to: string; canBook: boolean; checkedIn: boolean }) {
  const [f, setF] = useState({ serviceId: catalog[0]?.id ?? '', serviceDate: from, quantity: 1, note: '' });
  const { act, pending, err } = useAct();
  return (
    <section className="space-y-3 rounded-xl border bg-card p-4">
      <h2 className="font-medium">Dịch vụ đặc biệt</h2>
      {list.length === 0 ? <p className="text-sm text-muted-foreground">Chưa đặt dịch vụ nào.</p> : (
        <ul className="divide-y text-sm">
          {list.map((x) => (
            <li key={x.id} className={cn('flex flex-wrap items-center justify-between gap-2 py-2', x.status === 'CANCELLED' && 'text-muted-foreground line-through')}>
              <span>{dmy(x.serviceDate)} · {x.quantity > 1 && `${x.quantity} × `}{x.service.name}{x.note && <span className="text-muted-foreground"> · {x.note}</span>}</span>
              <span className="flex items-center gap-3">
                {x.service.price !== '0' ? <Money value={(BigInt(x.service.price) * BigInt(x.quantity)).toString()} /> : <span className="text-xs text-muted-foreground">Tặng</span>}
                <span className="text-xs text-muted-foreground">{STATUS[x.status]}</span>
                {x.status === 'PENDING' && canBook && (
                  <>
                    {checkedIn && <button className="text-xs underline disabled:opacity-50" disabled={pending} onClick={() => act(() => completeService(x.id, resId))}>Xong</button>}
                    <button className="text-xs text-destructive underline disabled:opacity-50" disabled={pending} onClick={() => act(() => cancelService(x.id, resId))}>Huỷ</button>
                  </>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {canBook && catalog.length > 0 && (
        <div className="grid gap-2 border-t pt-3 sm:grid-cols-[1fr_10rem_5rem_1fr_auto]">
          <select className={ui.input} value={f.serviceId} onChange={(e) => setF({ ...f, serviceId: e.target.value })} aria-label="Dịch vụ">
            {catalog.map((s) => <option key={s.id} value={s.id}>{s.name}{s.price !== '0' ? ` · ${Number(s.price).toLocaleString('vi-VN')}` : ' · tặng'}</option>)}
          </select>
          <DateInput className={ui.input} min={from} max={to} value={f.serviceDate} onChange={(e) => setF({ ...f, serviceDate: e.target.value })} aria-label="Ngày" />
          <NumInput type="number" min={1} max={50} className={ui.input} value={f.quantity} onChange={(e) => setF({ ...f, quantity: Math.max(1, Number(e.target.value) || 1) })} aria-label="Số lượng" />
          <input className={ui.input} placeholder="Ghi chú (chữ trên bánh, giờ…)" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} aria-label="Ghi chú" />
          <button className={ui.primary} disabled={pending || !f.serviceId} onClick={() => act(() => bookService(resId, { serviceId: f.serviceId, serviceDate: f.serviceDate, quantity: f.quantity, note: f.note.trim() || undefined }), () => setF({ ...f, note: '', quantity: 1 }))}>Thêm</button>
        </div>
      )}
      <p className="text-2xs text-muted-foreground">Dịch vụ có giá được ghi vào folio khi đánh dấu xong (khách đã nhận phòng).</p>
      {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
    </section>
  );
}

/** Cờ No-Post: không cho ghi nợ F&B, spa vào phòng; các điểm bán phải thu tiền ngay. */
export function NoPostToggle({ resId, value, editable }: { resId: string; value: boolean; editable: boolean }) {
  const { act, pending, err } = useAct();
  return (
    <span className="inline-flex flex-col items-end gap-0.5">
      <label className="inline-flex items-center gap-2">
        <input type="checkbox" className="size-4" checked={value} disabled={!editable || pending} onChange={(e) => act(() => updateReservation(resId, { noPost: e.target.checked }))} />
        {value ? 'Không cho ghi nợ' : 'Cho ghi nợ'}
      </label>
      {err && <span role="alert" className="text-xs text-destructive">{err}</span>}
    </span>
  );
}

/** OTA thu hộ / công ty, đại lý trả tiền phòng (Expedia Collect, Agoda trả trước, khách đoàn công ty…): tiền phòng vào folio "OTA thu hộ" để chuyển công nợ */
export function OtaCollectToggle({ resId, value, editable }: { resId: string; value: boolean; editable: boolean }) {
  const { act, pending, err } = useAct();
  return (
    <span className="inline-flex flex-col items-end gap-0.5">
      <label className="inline-flex items-center gap-2">
        {/* Rà giao diện 13/12: nhãn cố định, tích = khách trả; bỏ tích = công ty / đại lý / OTA trả (tiền phòng vào folio riêng) */}
        <input type="checkbox" className="size-4" checked={!value} disabled={!editable || pending} onChange={(e) => act(() => updateReservation(resId, { otaCollect: !e.target.checked }))} />
        Khách trả tiền phòng
      </label>
      {value && <span className="text-xs text-muted-foreground">Công ty / đại lý trả: tiền phòng vào folio riêng</span>}
      {err && <span role="alert" className="text-xs text-destructive">{err}</span>}
    </span>
  );
}

/** Hạn mức ghi nợ vào phòng (F&B, spa): vượt thì điểm bán phải thu tiền ngay. Trống = không giới hạn. */
export function RoomChargeLimit({ resId, value, editable }: { resId: string; value: string | null; editable: boolean }) {
  const { act, pending, err } = useAct();
  const [v, setV] = useState(value ?? '');
  const changed = v !== (value ?? '');
  return (
    <span className="inline-flex flex-col items-end gap-0.5">
      <span className="inline-flex items-center gap-2">
        <input aria-label="Hạn mức ghi nợ vào phòng" inputMode="numeric" className={cn(ui.input, 'h-9 w-36 text-right')} placeholder="Không giới hạn" value={v} disabled={!editable || pending} onChange={(e) => setV(e.target.value.replace(/\D/g, ''))} />
        {changed && <button className={ui.small} disabled={pending} onClick={() => act(() => updateReservation(resId, { roomChargeLimit: v === '' ? null : v }))}>Lưu</button>}
      </span>
      {err && <span role="alert" className="text-xs text-destructive">{err}</span>}
    </span>
  );
}

/** Ăn sáng của đặt phòng: luôn hiện rõ; sửa được khi đặt phòng còn sửa được (danh sách ăn sáng nhà hàng lấy từ đây) */
export function MealPlanSelect({ resId, value, planMeal, editable }: { resId: string; value: MealPlan; planMeal: MealPlan | null; editable: boolean }) {
  const { act, pending, err } = useAct();
  return (
    <span className="inline-flex flex-col items-end gap-0.5">
      {editable ? (
        <select aria-label="Ăn sáng" className={cn(ui.input, 'h-11 w-48')} value={value} disabled={pending} onChange={(e) => act(() => updateReservation(resId, { mealPlan: e.target.value }))}>
          {(Object.keys(MEAL_PLAN_VI) as MealPlan[]).map((m) => <option key={m} value={m}>{MEAL_PLAN_VI[m]}</option>)}
        </select>
      ) : (
        <MealBadge plan={value} />
      )}
      {planMeal && planMeal !== value && <span className="text-xs text-muted-foreground">Khác mã giá ({MEAL_PLAN_VI[planMeal]})</span>}
      {err && <span role="alert" className="text-xs text-destructive">{err}</span>}
    </span>
  );
}

export function MealBadge({ plan, className }: { plan: MealPlan; className?: string }) {
  const yes = plan !== 'RO';
  return (
    <span className={cn('inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset', yes ? 'bg-module-fnb-soft text-module-fnb ring-border' : 'bg-muted text-muted-foreground ring-border', className)}>
      {yes && <Coffee className="mr-1 size-3.5" aria-hidden />}{MEAL_PLAN_VI[plan]}
    </span>
  );
}
