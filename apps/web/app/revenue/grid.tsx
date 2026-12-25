'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { fmtDate } from '@lc/shared';
import { DateInput } from '@/components/pms/date-input';
import { useState } from 'react';
import type { RateCalendar, SellRestrictionCell } from '@/lib/api';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ui } from '@/lib/ui';
import { cn, groupDigits } from '@/lib/utils';
import { useAct } from '../admin/admin-client';
import { setDailyPrice, setRestrictions } from '../rates/actions';

const WD = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
const wday = (d: string) => new Date(d + 'T00:00:00Z').getUTCDay();
const short = (v: string) => {
  const n = Number(v);
  if (n >= 1e6) return `${(n / 1e6).toLocaleString('vi-VN', { maximumFractionDigits: 2 })}tr`;
  return `${Math.round(n / 1e3).toLocaleString('vi-VN')}k`;
};
const money = (v: string) => Number(v).toLocaleString('vi-VN');

type Target = { typeIds: string[]; from: string; to: string; price?: string; r?: SellRestrictionCell | null };

function Badges({ r }: { r: SellRestrictionCell | null }) {
  if (!r) return null;
  return (
    <span className="flex flex-wrap justify-center gap-0.5 text-2xs font-medium leading-none">
      {r.closed && <span className="rounded bg-destructive px-1 py-0.5 text-destructive-foreground">Đóng</span>}
      {r.cta && <span className="rounded bg-warning/20 px-1 py-0.5 text-foreground">CTA</span>}
      {r.ctd && <span className="rounded bg-warning/20 px-1 py-0.5 text-foreground">CTD</span>}
      {r.minStay && <span className="rounded bg-muted px-1 py-0.5">≥{r.minStay}đ</span>}
      {r.maxStay && <span className="rounded bg-muted px-1 py-0.5">≤{r.maxStay}đ</span>}
    </span>
  );
}

export function RateGrid({ cal, canEdit }: { cal: RateCalendar; canEdit: boolean }) {
  const [target, setTarget] = useState<Target | null>(null);
  const plan = cal.ratePlans.find((p) => p.id === cal.ratePlanId);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
        <span>Mỗi ô: số phòng còn bán · giá một đêm{plan ? ` (${plan.code})` : ''} · giới hạn.</span>
        <span><b className="text-foreground">CTA</b> không nhận khách đến, <b className="text-foreground">CTD</b> không trả phòng, <b className="text-foreground">≥2đ</b> ở tối thiểu 2 đêm nếu đến ngày đó.</span>
        {canEdit && <button className={cn(ui.small, 'ml-auto')} onClick={() => setTarget({ typeIds: cal.roomTypes.map((t) => t.id), from: cal.dates[0], to: cal.dates[cal.dates.length - 1] })}>Cập nhật hàng loạt</button>}
      </div>
      <div className="overflow-x-auto rounded-xl border bg-card">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr className="text-xs text-muted-foreground">
              <th className="sticky left-0 z-10 min-w-40 bg-card p-2 text-left font-medium">Hạng phòng</th>
              {cal.dates.map((d) => (
                <th key={d} className={cn('min-w-16 border-l p-1 text-center font-medium', [0, 6].includes(wday(d)) && 'bg-muted/60', d === cal.businessDate && 'text-primary')}>
                  <div>{WD[wday(d)]}</div>
                  <div className="tabular-nums">{d.slice(8, 10)}/{d.slice(5, 7)}</div>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {cal.roomTypes.map((t) => (
              <tr key={t.id} className="border-t">
                <th className="sticky left-0 z-10 bg-card p-2 text-left align-top font-normal">
                  <div className="font-medium">{t.code}</div>
                  <div className="text-xs text-muted-foreground">{t.name} · {t.rooms} phòng</div>
                </th>
                {t.days.map((c) => {
                  const body = (
                    <>
                      <span className={cn('block text-base font-semibold tabular-nums', c.available === 0 && 'text-destructive')}>{c.available}</span>
                      <span className={cn('block text-2xs tabular-nums', c.seasonal ? 'text-foreground' : 'text-muted-foreground')}>{short(c.price)}</span>
                      <Badges r={c.restriction} />
                    </>
                  );
                  return (
                    <td key={c.date} className={cn('border-l p-0 text-center align-top', [0, 6].includes(wday(c.date)) && 'bg-muted/40', c.restriction?.closed && 'bg-destructive/10')}>
                      {canEdit ? (
                        <button
                          className="flex h-full min-h-16 w-full flex-col items-center gap-0.5 p-1 hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          aria-label={`${t.code} ngày ${fmtDate(c.date)}: còn ${c.available} phòng, giá ${money(c.price)}`}
                          onClick={() => setTarget({ typeIds: [t.id], from: c.date, to: c.date, price: c.price, r: c.restriction })}
                        >
                          {body}
                        </button>
                      ) : (
                        <div className="flex min-h-16 flex-col items-center gap-0.5 p-1">{body}</div>
                      )}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {target && <EditDialog key={`${target.typeIds.join()}|${target.from}`} cal={cal} target={target} onClose={() => setTarget(null)} />}
    </div>
  );
}

type Flag = 'keep' | 'on' | 'off';
const FLAGS: ['closed' | 'cta' | 'ctd', string][] = [['closed', 'Ngừng bán'], ['cta', 'Không nhận khách đến (CTA)'], ['ctd', 'Không trả phòng (CTD)']];

function EditDialog({ cal, target, onClose }: { cal: RateCalendar; target: Target; onClose: () => void }) {
  const { go, pending, note, setMsg } = useAct();
  const [types, setTypes] = useState<string[]>(target.typeIds);
  const [from, setFrom] = useState(target.from);
  const [to, setTo] = useState(target.to);
  const [wds, setWds] = useState<number[]>([]);
  const [price, setPrice] = useState(target.price ?? '');
  const [minStay, setMinStay] = useState(target.r?.minStay ? String(target.r.minStay) : '');
  const [maxStay, setMaxStay] = useState(target.r?.maxStay ? String(target.r.maxStay) : '');
  // Chỉ gửi mục người dùng đặt: cập nhật nhiều đêm không được âm thầm mở bán lại đêm đang đóng
  const keepOr = (on?: boolean): Flag => (on ? 'on' : 'keep');
  const [flags, setFlags] = useState<Record<'closed' | 'cta' | 'ctd', Flag>>({ closed: keepOr(target.r?.closed), cta: keepOr(target.r?.cta), ctd: keepOr(target.r?.ctd) });
  const nights = (v: string, had?: number | null) => (v === '' ? (had ? null : undefined) : Number(v) || null);
  const limits = {
    minStay: nights(minStay, target.r?.minStay),
    maxStay: nights(maxStay, target.r?.maxStay),
    ...Object.fromEntries(Object.entries(flags).filter(([, v]) => v !== 'keep').map(([k, v]) => [k, v === 'on'])),
  };
  const nothing = Object.values(limits).every((v) => v === undefined);
  const plan = cal.ratePlans.find((p) => p.id === cal.ratePlanId);
  const single = target.typeIds.length === 1 && target.from === target.to;
  const one = cal.roomTypes.find((t) => t.id === target.typeIds[0]);
  const body = { roomTypeIds: types, from, to, ...(wds.length ? { weekdays: wds } : {}) };

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>{single ? `${one?.code} · ${from.split('-').reverse().join('/')}` : 'Cập nhật hàng loạt'}</DialogTitle>
          <DialogDescription>Áp cho khoảng ngày và các thứ đã chọn. Đặt phòng đã có giữ nguyên giá.</DialogDescription>
        </DialogHeader>
        <div className="space-y-4">
          {!single && (
            <fieldset className="space-y-1">
              <legend className="text-xs text-muted-foreground">Hạng phòng</legend>
              <div className="flex flex-wrap gap-2">
                {cal.roomTypes.map((t) => (
                  <label key={t.id} className="flex items-center gap-1.5 rounded-md border px-2 py-1 text-sm">
                    <input type="checkbox" className="size-4" checked={types.includes(t.id)} onChange={(e) => setTypes((s) => (e.target.checked ? [...s, t.id] : s.filter((x) => x !== t.id)))} />
                    {t.code}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          <div className="grid grid-cols-2 gap-2">
            <label className="text-xs text-muted-foreground">Từ ngày<DateInput className={ui.input} value={from} onChange={(e) => { setFrom(e.target.value); if (to < e.target.value) setTo(e.target.value); }} /></label>
            <label className="text-xs text-muted-foreground">Đến ngày<DateInput className={ui.input} min={from} value={to} onChange={(e) => setTo(e.target.value)} /></label>
          </div>
          <fieldset className="space-y-1">
            <legend className="text-xs text-muted-foreground">Chỉ các thứ (bỏ trống = mọi ngày)</legend>
            <div className="flex flex-wrap gap-1">
              {[1, 2, 3, 4, 5, 6, 0].map((d) => (
                <button key={d} type="button" aria-pressed={wds.includes(d)} className={cn('h-11 w-10 rounded-md border text-sm', wds.includes(d) && 'border-primary bg-primary text-primary-foreground')} onClick={() => setWds((s) => (s.includes(d) ? s.filter((x) => x !== d) : [...s, d]))}>{WD[d]}</button>
              ))}
            </div>
          </fieldset>

          <section className="space-y-2 rounded-lg border p-3">
            <h3 className="text-sm font-medium">Giá mỗi đêm {plan ? `· ${plan.code}` : ''}</h3>
            {plan ? (
              <div className="flex items-end gap-2">
                <label className="flex-1 text-xs text-muted-foreground">VND, đã gồm phí và VAT<input inputMode="numeric" className={ui.input} value={groupDigits(price)} onChange={(e) => setPrice(e.target.value.replace(/\D/g, ''))} /></label>
                <GuardButton
                  className={ui.primary}
                  disabled={pending || wds.length > 0} missing={[!price && 'giá']} blocked={(types.length === 0 && 'Chưa chọn mục nào.')}
                  onClick={() => go(async () => {
                    for (const id of types) {
                      const r = await setDailyPrice(plan.id, { roomTypeId: id, from, to, price });
                      if (r.error) return r;
                    }
                    return { data: true };
                  }, () => setMsg('Đã lưu giá'))}
                >Lưu giá</GuardButton>
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">Chọn một mã giá ở bộ lọc phía trên để sửa giá theo ngày. Giá công bố sửa ở Cấu hình phòng.</p>
            )}
            {plan && wds.length > 0 && <p className="text-2xs text-muted-foreground">Giá áp cho cả khoảng ngày liên tục; bỏ chọn thứ để lưu giá.</p>}
          </section>

          <section className="space-y-2 rounded-lg border p-3">
            <h3 className="text-sm font-medium">Giới hạn bán</h3>
            <div className="grid grid-cols-2 gap-2">
              <label className="text-xs text-muted-foreground">Tối thiểu (đêm)<input inputMode="numeric" className={ui.input} placeholder="Giữ nguyên" value={minStay} onChange={(e) => setMinStay(e.target.value.replace(/\D/g, ''))} /></label>
              <label className="text-xs text-muted-foreground">Tối đa (đêm)<input inputMode="numeric" className={ui.input} placeholder="Giữ nguyên" value={maxStay} onChange={(e) => setMaxStay(e.target.value.replace(/\D/g, ''))} /></label>
            </div>
            <p className="text-xs text-muted-foreground">Mục Giữ nguyên không đổi giới hạn đang có. Nhập 0 để bỏ số đêm tối thiểu hoặc tối đa.</p>
            <div className="grid gap-2 sm:grid-cols-3">
              {FLAGS.map(([k, label]) => (
                <label key={k} className="flex flex-col justify-between gap-1 text-xs text-muted-foreground">
                  {label}
                  <select className={ui.input} value={flags[k]} onChange={(e) => setFlags((f) => ({ ...f, [k]: e.target.value as Flag }))}>
                    <option value="keep">Giữ nguyên</option>
                    <option value="on">Bật</option>
                    <option value="off">Tắt</option>
                  </select>
                </label>
              ))}
            </div>
            <div className="flex flex-wrap gap-2">
              <GuardButton
                className={ui.primary}
                disabled={pending || nothing} blocked={(types.length === 0 && 'Chưa chọn mục nào.')}
                onClick={() => go(() => setRestrictions(cal.propertyId, { ...body, ...limits }), (d) => setMsg(`Đã lưu giới hạn cho ${d.days} ngày`))}
              >Lưu giới hạn</GuardButton>
              <GuardButton className={ui.ghost} disabled={pending} blocked={(types.length === 0 && 'Chưa chọn mục nào.')} onClick={() => go(() => setRestrictions(cal.propertyId, { ...body, clear: true }), () => setMsg('Đã bỏ mọi giới hạn trong khoảng'))}>Bỏ giới hạn</GuardButton>
            </div>
          </section>
          {note}
        </div>
      </DialogContent>
    </Dialog>
  );
}
