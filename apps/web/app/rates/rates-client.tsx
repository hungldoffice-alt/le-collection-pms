'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { CROSS_PROPERTY_DEPARTMENTS, PROMO_REDEMPTION_RULE_LABEL, PROMO_REDEMPTION_RULES } from '@lc/shared';
import { DateInput } from '@/components/pms/date-input';
import { useState, useTransition } from 'react';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { addPrice, createPlan, createPromotion, createService, deletePrice, setExchangeRate, setPackages, updatePlan, updatePromotion, updateService } from './actions';
import { MEAL_PLAN, PKG_DEPTS, SERVICE_DEPTS } from './labels';

function useAct() {
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  const act = (fn: () => Promise<{ error?: string }>, ok: string, done?: () => void) =>
    start(async () => {
      setErr('');
      setMsg('');
      const r = await fn();
      if (r.error) setErr(r.error);
      else {
        setMsg(ok);
        done?.();
      }
    });
  const note = (err || msg) && <p role={err ? 'alert' : undefined} className={cn('text-xs', err ? 'text-destructive' : 'text-success')}>{err || msg}</p>;
  return { act, pending, note };
}
const digits = (v: string) => v.replace(/\D/g, '');

export function PlanForm({ propertyId }: { propertyId: string }) {
  const [f, setF] = useState({ code: '', name: '', mealPlan: 'RO', refundable: true, description: '' });
  const { act, pending, note } = useAct();
  const ok = /^[A-Z0-9_-]{2,20}$/.test(f.code) && f.name.trim().length >= 2;
  return (
    <div className="h-fit space-y-2 rounded-xl border bg-card p-4 text-sm">
      <div className="font-medium">Thêm mã giá</div>
      <input className={ui.input} placeholder="Mã (VD: BB, NRF, HONEY)" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} aria-label="Mã giá" />
      <input className={ui.input} placeholder="Tên hiển thị" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} aria-label="Tên mã giá" />
      <select className={ui.input} value={f.mealPlan} onChange={(e) => setF({ ...f, mealPlan: e.target.value })} aria-label="Bữa ăn">
        {Object.entries(MEAL_PLAN).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
      </select>
      <label className="flex items-center gap-2"><input type="checkbox" className="size-4" checked={!f.refundable} onChange={(e) => setF({ ...f, refundable: !e.target.checked })} />Không hoàn huỷ</label>
      <input className={ui.input} placeholder="Ghi chú điều kiện (tuỳ chọn)" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} aria-label="Điều kiện" />
      <GuardButton className={cn(ui.primary, 'w-full')} disabled={pending} missing={[!ok]} onClick={() => act(() => createPlan(propertyId, { ...f, name: f.name.trim(), description: f.description.trim() || undefined }), 'Đã thêm mã giá', () => setF({ code: '', name: '', mealPlan: 'RO', refundable: true, description: '' }))}>Thêm mã giá</GuardButton>
      <p className="text-2xs text-muted-foreground">Sau khi thêm, nhập giá theo hạng phòng và khoảng ngày. Gói ăn sáng nhập ở phần Gói kèm theo.</p>
      {note}
    </div>
  );
}

/**
 * Ngừng bán = lưu trữ (Phase 35). Còn đặt phòng chưa đến dùng mã này thì máy chủ từ chối: chọn mã giá để chuyển
 * các đặt phòng đó sang (giữ nguyên giá từng đêm đã báo khách) rồi ngừng bán.
 */
export function PlanToggle({ id, active, others = [] }: { id: string; active: boolean; others?: { id: string; label: string }[] }) {
  const [blocked, setBlocked] = useState('');
  const [to, setTo] = useState(others[0]?.id ?? '');
  const [pending, start] = useTransition();
  const run = (body: Record<string, unknown>) =>
    start(async () => {
      const r = await updatePlan(id, body);
      setBlocked(r.error && /đặt phòng chưa đến/.test(r.error) ? r.error : r.error ?? '');
    });
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <button className="underline disabled:opacity-50" disabled={pending} onClick={() => run({ isActive: !active })}>{active ? 'Ngừng bán' : 'Bán lại'}</button>
      {blocked && (
        <span role="alert" className="max-w-xs space-y-1 text-right text-destructive">
          <span className="block">{blocked}</span>
          {/đặt phòng chưa đến/.test(blocked) && others.length > 0 && (
            <span className="flex items-center gap-1">
              <select className={cn(ui.input, 'h-9 text-xs')} value={to} onChange={(e) => setTo(e.target.value)} aria-label="Chuyển đặt phòng sang mã giá">{others.map((o) => <option key={o.id} value={o.id}>{o.label}</option>)}</select>
              <button className={ui.small} disabled={pending || !to} onClick={() => run({ isActive: false, migrateToRatePlanId: to })}>Chuyển và ngừng bán</button>
            </span>
          )}
        </span>
      )}
    </span>
  );
}

export function PromotionForm({ propertyId, others = [] }: { propertyId: string; others?: { id: string; name: string }[] }) {
  const empty = { code: '', name: '', kind: 'PERCENT', pct: '', amount: '', stackable: false, priority: '100', stayFrom: '', stayTo: '', minNights: '1', redemptionRule: 'UNLIMITED', validFrom: '', validTo: '', also: [] as string[] };
  const [f, setF] = useState(empty);
  const { act, pending, note } = useAct();
  const ok = /^[A-Z0-9_-]{2,20}$/.test(f.code) && f.name.trim().length >= 2 && (f.kind === 'PERCENT' ? Number(f.pct) > 0 && Number(f.pct) <= 100 : /^\d+$/.test(f.amount) && f.amount !== '0');
  return (
    <div className="h-fit space-y-2 rounded-xl border bg-card p-4 text-sm">
      <div className="font-medium">Thêm mã khuyến mãi</div>
      <input className={ui.input} placeholder="Mã (VD: EARLY20)" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} aria-label="Mã khuyến mãi" />
      <input className={ui.input} placeholder="Tên (VD: Đặt sớm 30 ngày)" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} aria-label="Tên khuyến mãi" />
      <div className="grid grid-cols-2 gap-2">
        <select className={ui.input} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })} aria-label="Kiểu giảm"><option value="PERCENT">Giảm %</option><option value="AMOUNT">Giảm số tiền / đêm</option></select>
        {f.kind === 'PERCENT'
          ? <input className={ui.input} inputMode="decimal" placeholder="% giảm" value={f.pct} onChange={(e) => setF({ ...f, pct: e.target.value.replace(/[^\d.]/g, '') })} aria-label="Phần trăm giảm" />
          : <input className={ui.input} inputMode="numeric" placeholder="VND mỗi đêm" value={f.amount} onChange={(e) => setF({ ...f, amount: digits(e.target.value) })} aria-label="Số tiền giảm" />}
      </div>
      <label className="flex items-center gap-2"><input type="checkbox" className="size-4" checked={f.stackable} onChange={(e) => setF({ ...f, stackable: e.target.checked })} />Cộng dồn được với mã khác</label>
      <label className="block text-xs text-muted-foreground">Giới hạn lượt dùng
        <select className={cn(ui.input, 'block')} value={f.redemptionRule} onChange={(e) => setF({ ...f, redemptionRule: e.target.value })}>
          {PROMO_REDEMPTION_RULES.map((r) => <option key={r} value={r}>{PROMO_REDEMPTION_RULE_LABEL[r]}</option>)}
        </select></label>
      {f.redemptionRule !== 'UNLIMITED' && <p className="text-2xs text-muted-foreground">Đối chiếu số điện thoại và số giấy tờ của khách với mọi lần ở trước ở tất cả cơ sở; đặt phòng phải có số điện thoại hoặc giấy tờ. Lúc nhận phòng, giấy tờ đã quét được kiểm lại.</p>}
      <label className="block text-xs text-muted-foreground">Thứ tự áp (nhỏ áp trước)<input className={ui.input} inputMode="numeric" value={f.priority} onChange={(e) => setF({ ...f, priority: digits(e.target.value) })} /></label>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-muted-foreground">Đêm ở từ<DateInput className={ui.input} value={f.stayFrom} onChange={(e) => setF({ ...f, stayFrom: e.target.value })} /></label>
        <label className="text-xs text-muted-foreground">Đến<DateInput className={ui.input} min={f.stayFrom || undefined} value={f.stayTo} onChange={(e) => setF({ ...f, stayTo: e.target.value })} /></label>
      </div>
      <label className="block text-xs text-muted-foreground">Số đêm tối thiểu<input className={ui.input} inputMode="numeric" value={f.minNights} onChange={(e) => setF({ ...f, minNights: digits(e.target.value) })} /></label>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-muted-foreground">Được nhập mã từ<DateInput className={ui.input} value={f.validFrom} onChange={(e) => setF({ ...f, validFrom: e.target.value })} /></label>
        <label className="text-xs text-muted-foreground">Đến hết ngày<DateInput className={ui.input} min={f.validFrom || undefined} value={f.validTo} onChange={(e) => setF({ ...f, validTo: e.target.value })} /></label>
      </div>
      {others.length > 0 && (
        <fieldset className="space-y-1 text-xs text-muted-foreground">
          <legend>Áp thêm cho cơ sở khác</legend>
          {others.map((o) => (
            <label key={o.id} className="flex items-center gap-2"><input type="checkbox" className="size-4" checked={f.also.includes(o.id)} onChange={(e) => setF({ ...f, also: e.target.checked ? [...f.also, o.id] : f.also.filter((x) => x !== o.id) })} />{o.name}</label>
          ))}
        </fieldset>
      )}
      <GuardButton className={cn(ui.primary, 'w-full')} disabled={pending} missing={[!ok]} onClick={() => act(() => createPromotion(propertyId, {
        code: f.code, name: f.name.trim(), kind: f.kind, stackable: f.stackable, priority: Number(f.priority || 100), minNights: Number(f.minNights || 1), redemptionRule: f.redemptionRule,
        ...(f.kind === 'PERCENT' ? { valueBp: Math.round(Number(f.pct) * 100) } : { amount: f.amount }),
        ...(f.stayFrom ? { stayFrom: f.stayFrom } : {}), ...(f.stayTo ? { stayTo: f.stayTo } : {}),
        ...(f.validFrom ? { validFrom: `${f.validFrom}T00:00:00+07:00` } : {}), ...(f.validTo ? { validTo: `${f.validTo}T23:59:59+07:00` } : {}),
        ...(f.also.length ? { applicablePropertyIds: f.also } : {}),
      }), 'Đã thêm mã khuyến mãi', () => setF(empty))}>Thêm mã</GuardButton>
      <p className="text-2xs text-muted-foreground">Giá sau khuyến mãi không thấp hơn giá sàn của hạng phòng. Bán dưới sàn phải nhập giá tay và quản lý duyệt.</p>
      {note}
    </div>
  );
}

export function PromotionToggle({ id, active }: { id: string; active: boolean }) {
  const { act, pending, note } = useAct();
  return <span className="inline-flex flex-col items-end"><button className="text-xs underline disabled:opacity-50" disabled={pending} onClick={() => act(() => updatePromotion(id, { isActive: !active }), '')}>{active ? 'Lưu trữ' : 'Dùng lại'}</button>{note}</span>;
}

export function PriceForm({ planId, types, bd }: { planId: string; types: { id: string; name: string; baseRate: string }[]; bd: string }) {
  const [f, setF] = useState({ roomTypeId: types[0]?.id ?? '', fromDate: bd, toDate: bd, price: '' });
  const { act, pending, note } = useAct();
  const base = types.find((t) => t.id === f.roomTypeId)?.baseRate;
  return (
    <div className="space-y-2 rounded-lg border p-3">
      <div className="text-sm font-medium">Thêm giá theo mùa</div>
      <select className={ui.input} value={f.roomTypeId} onChange={(e) => setF({ ...f, roomTypeId: e.target.value })} aria-label="Hạng phòng">
        {types.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
      </select>
      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-muted-foreground">Từ ngày<DateInput className={ui.input} value={f.fromDate} onChange={(e) => setF({ ...f, fromDate: e.target.value, toDate: f.toDate < e.target.value ? e.target.value : f.toDate })} /></label>
        <label className="text-xs text-muted-foreground">Đến ngày<DateInput className={ui.input} min={f.fromDate} value={f.toDate} onChange={(e) => setF({ ...f, toDate: e.target.value })} /></label>
      </div>
      <input className={ui.input} inputMode="numeric" placeholder={base ? `Giá/đêm (giá công bố ${Number(base).toLocaleString('vi-VN')})` : 'Giá/đêm'} value={f.price} onChange={(e) => setF({ ...f, price: digits(e.target.value) })} aria-label="Giá mỗi đêm" />
      <GuardButton className={cn(ui.primary, 'w-full')} disabled={pending} missing={[!f.price && 'giá', !f.roomTypeId && 'hạng phòng']} onClick={() => act(() => addPrice(planId, f), 'Đã thêm giá', () => setF({ ...f, price: '' }))}>Thêm giá</GuardButton>
      <p className="text-2xs text-muted-foreground">Khoảng ngày không được chồng lên khoảng đã có của cùng hạng phòng: xoá khoảng cũ trước nếu muốn đổi.</p>
      {note}
    </div>
  );
}

export function PriceDelete({ id }: { id: string }) {
  const { act, pending, note } = useAct();
  return <span className="inline-flex flex-col items-end"><button className="text-xs text-destructive underline disabled:opacity-50" disabled={pending} onClick={() => act(() => deletePrice(id), '')}>Xoá</button>{note}</span>;
}

type Pkg = { department: string; name: string; adultAmount: string; childAmount: string; perStay: boolean; deliveryPropertyId: string; entitlementQty: string };
export function PackagesEditor({ planId, initial, sisters = [] }: { planId: string; initial: Pkg[]; sisters?: { id: string; name: string }[] }) {
  const [rows, setRows] = useState<Pkg[]>(initial);
  const { act, pending, note } = useAct();
  const set = (i: number, p: Partial<Pkg>) => setRows((r) => r.map((x, j) => (j === i ? { ...x, ...p } : x)));
  const cross = (d: string) => (CROSS_PROPERTY_DEPARTMENTS as readonly string[]).includes(d);
  const ok = rows.every((r) => r.name.trim().length >= 2 && /^\d+$/.test(r.adultAmount) && /^\d*$/.test(r.childAmount) && (!r.deliveryPropertyId || (cross(r.department) && Number(r.entitlementQty) >= 1 && Number(r.entitlementQty) <= 20)));
  return (
    <div className="space-y-2 rounded-lg border p-3">
      <div className="text-sm font-medium">Gói kèm theo</div>
      {rows.map((r, i) => (
        <div key={i} className="space-y-1.5 border-b pb-2 last:border-0">
          <div className="flex gap-2">
            <select className={ui.input} value={r.department} onChange={(e) => set(i, { department: e.target.value })} aria-label="Bộ phận doanh thu">{PKG_DEPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
            <button type="button" className={ui.small} onClick={() => setRows(rows.filter((_, j) => j !== i))}>Bỏ</button>
          </div>
          <input className={ui.input} placeholder="Tên (VD: Ăn sáng)" value={r.name} onChange={(e) => set(i, { name: e.target.value })} aria-label="Tên gói" />
          <div className="grid grid-cols-2 gap-2">
            <input className={ui.input} inputMode="numeric" placeholder="Mỗi người lớn" value={r.adultAmount} onChange={(e) => set(i, { adultAmount: digits(e.target.value) })} aria-label="Giá người lớn" />
            <input className={ui.input} inputMode="numeric" placeholder="Mỗi trẻ em" value={r.childAmount} onChange={(e) => set(i, { childAmount: digits(e.target.value) })} aria-label="Giá trẻ em" />
          </div>
          <label className="flex items-center gap-2 text-xs"><input type="checkbox" className="size-4" checked={r.perStay} onChange={(e) => set(i, { perStay: e.target.checked })} />Một lần cho cả kỳ ở (đưa đón…), ghi vào đêm đầu</label>
          {sisters.length > 0 && cross(r.department) && (
            <div className="grid grid-cols-[1fr_6rem] gap-2">
              <select className={ui.input} value={r.deliveryPropertyId} onChange={(e) => set(i, { deliveryPropertyId: e.target.value })} aria-label="Cơ sở phục vụ">
                <option value="">Cơ sở này phục vụ</option>
                {sisters.map((x) => <option key={x.id} value={x.id}>{x.name} phục vụ</option>)}
              </select>
              <input className={ui.input} inputMode="numeric" disabled={!r.deliveryPropertyId} value={r.entitlementQty} onChange={(e) => set(i, { entitlementQty: digits(e.target.value).slice(0, 2) })} aria-label="Số lượt dùng" title="Số lượt dùng mỗi lần ghi (mỗi đêm, hoặc cả kỳ ở)" />
            </div>
          )}
        </div>
      ))}
      <div className="flex gap-2">
        <button type="button" className={ui.ghost} onClick={() => setRows([...rows, { department: 'FB_FOOD', name: 'Ăn sáng', adultAmount: '', childAmount: '', perStay: false, deliveryPropertyId: '', entitlementQty: '1' }])}>Thêm dòng</button>
        <GuardButton
          className={cn(ui.primary, 'flex-1')}
          disabled={pending} missing={[!ok]}
          onClick={() => act(() => setPackages(planId, rows.map((r) => ({ department: r.department, name: r.name.trim(), adultAmount: r.adultAmount, childAmount: r.childAmount || '0', perStay: r.perStay, deliveryPropertyId: r.deliveryPropertyId && cross(r.department) ? r.deliveryPropertyId : null, entitlementQty: r.deliveryPropertyId ? Number(r.entitlementQty || 1) : 1 }))), 'Đã lưu gói')}
        >Lưu gói</GuardButton>
      </div>
      <p className="text-2xs text-muted-foreground">Kiểm toán đêm lấy giá đêm trừ đi tiền gói (theo số người lớn, trẻ em) và ghi phần gói vào bộ phận đã chọn, để doanh thu phòng không lẫn tiền ăn sáng. Spa, ăn uống, đưa đón, tour do cơ sở anh em cùng công ty phục vụ: hoá đơn vẫn xuất ở cơ sở này, khi cơ sở kia ghi đã phục vụ thì doanh thu phần đó chuyển sang cơ sở kia trên sổ quản trị.</p>
      {note}
    </div>
  );
}

export function ServiceForm({ propertyId }: { propertyId: string }) {
  const [f, setF] = useState({ code: '', name: '', price: '', department: 'MISC', forHousekeeping: true });
  const { act, pending, note } = useAct();
  const ok = /^[A-Z0-9_-]{2,20}$/.test(f.code) && f.name.trim().length >= 2;
  return (
    <div className="h-fit space-y-2 rounded-xl border bg-card p-4 text-sm">
      <div className="font-medium">Thêm dịch vụ đặc biệt</div>
      <input className={ui.input} placeholder="Mã (VD: CAKE)" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} aria-label="Mã dịch vụ" />
      <input className={ui.input} placeholder="Tên (VD: Bánh sinh nhật)" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} aria-label="Tên dịch vụ" />
      <input className={ui.input} inputMode="numeric" placeholder="Giá (để trống = tặng)" value={f.price} onChange={(e) => setF({ ...f, price: digits(e.target.value) })} aria-label="Giá" />
      <select className={ui.input} value={f.department} onChange={(e) => setF({ ...f, department: e.target.value })} aria-label="Bộ phận doanh thu">{SERVICE_DEPTS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select>
      <label className="flex items-center gap-2"><input type="checkbox" className="size-4" checked={f.forHousekeeping} onChange={(e) => setF({ ...f, forHousekeeping: e.target.checked })} />Buồng phòng chuẩn bị trong phòng</label>
      <GuardButton className={cn(ui.primary, 'w-full')} disabled={pending} missing={[!ok]} onClick={() => act(() => createService(propertyId, { ...f, name: f.name.trim(), price: f.price || '0' }), 'Đã thêm dịch vụ', () => setF({ code: '', name: '', price: '', department: 'MISC', forHousekeeping: true }))}>Thêm dịch vụ</GuardButton>
      {note}
    </div>
  );
}

export function ServiceToggle({ id, active }: { id: string; active: boolean }) {
  const { act, pending } = useAct();
  return <button className="text-xs underline disabled:opacity-50" disabled={pending} onClick={() => act(() => updateService(id, { isActive: !active }), '')}>{active ? 'Ngừng dùng' : 'Dùng lại'}</button>;
}

export function FxForm({ bd, currencies }: { bd: string; currencies: string[] }) {
  const [f, setF] = useState({ currency: currencies[0], date: bd, rate: '' });
  const { act, pending, note } = useAct();
  return (
    <div className="h-fit space-y-2 rounded-xl border bg-card p-4 text-sm">
      <div className="font-medium">Nhập tỷ giá</div>
      <div className="grid grid-cols-2 gap-2">
        <select className={ui.input} value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })} aria-label="Ngoại tệ">{currencies.map((c) => <option key={c}>{c}</option>)}</select>
        <DateInput className={ui.input} value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} aria-label="Ngày áp dụng" />
      </div>
      <input className={ui.input} inputMode="decimal" placeholder="1 đơn vị = ? VND (VD: 25350)" value={f.rate} onChange={(e) => setF({ ...f, rate: e.target.value.replace(/[^\d.]/g, '') })} aria-label="Tỷ giá" />
      <GuardButton className={cn(ui.primary, 'w-full')} disabled={pending || !/^\d+(\.\d{1,4})?$/.test(f.rate)} missing={[Number(f.rate) <= 0 && 'giá']} onClick={() => act(() => setExchangeRate(f), `Đã lưu tỷ giá ${f.currency}`, () => setF({ ...f, rate: '' }))}>Lưu tỷ giá</GuardButton>
      <p className="text-2xs text-muted-foreground">Nhập lại cùng ngày thì ghi đè. Lễ tân quy đổi theo tỷ giá gần nhất trong 7 ngày trước ngày kinh doanh.</p>
      {note}
    </div>
  );
}

/** Chính sách huỷ / không đến của mã giá */
export function PolicyEditor({ id, refundable, value }: { id: string; refundable: boolean; value: { cancelFreeDays: number; cancelFeeNights: number; noShowFeeNights: number } }) {
  const [f, setF] = useState({ cancelFreeDays: String(value.cancelFreeDays), cancelFeeNights: String(value.cancelFeeNights), noShowFeeNights: String(value.noShowFeeNights) });
  const { act, pending, note } = useAct();
  const n = (s: string) => Number(s || '0');
  const changed = n(f.cancelFreeDays) !== value.cancelFreeDays || n(f.cancelFeeNights) !== value.cancelFeeNights || n(f.noShowFeeNights) !== value.noShowFeeNights;
  if (!refundable) return <p className="text-xs text-muted-foreground">Không hoàn huỷ: huỷ hoặc không đến đều thu toàn bộ tiền phòng.</p>;
  return (
    <div className="space-y-2 rounded-lg border p-3">
      <div className="text-sm font-medium">Chính sách huỷ, không đến</div>
      <div className="grid grid-cols-3 gap-2">
        <label className="text-xs text-muted-foreground">Huỷ miễn phí trước (ngày)<input inputMode="numeric" className={ui.input} value={f.cancelFreeDays} onChange={(e) => setF({ ...f, cancelFreeDays: digits(e.target.value) })} /></label>
        <label className="text-xs text-muted-foreground">Huỷ muộn thu (đêm)<input inputMode="numeric" className={ui.input} value={f.cancelFeeNights} onChange={(e) => setF({ ...f, cancelFeeNights: digits(e.target.value) })} /></label>
        <label className="text-xs text-muted-foreground">Không đến thu (đêm)<input inputMode="numeric" className={ui.input} value={f.noShowFeeNights} onChange={(e) => setF({ ...f, noShowFeeNights: digits(e.target.value) })} /></label>
      </div>
      <GuardButton className={ui.small} disabled={pending} blocked={(!changed && 'Chưa có thay đổi nào để lưu.')} onClick={() => act(() => updatePlan(id, { cancelFreeDays: n(f.cancelFreeDays), cancelFeeNights: n(f.cancelFeeNights), noShowFeeNights: n(f.noShowFeeNights) }), 'Đã lưu chính sách')}>Lưu chính sách</GuardButton>
      {note}
    </div>
  );
}
