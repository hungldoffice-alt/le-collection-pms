'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { propertyShort } from '@/components/pms/property';
import { DateInput } from '@/components/pms/date-input';
import { useState, useTransition } from 'react';
import { VOUCHER_KIND_LABEL, VOUCHER_KINDS } from '@lc/shared';
import { useConfirm } from '@/components/pms/confirm';
import type { GiftVoucher, GiftVoucherDetail } from '@/lib/api';
import { money } from '@/lib/format';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { lookupVoucher, reinstateVoucher, sellVoucher, voidVoucher } from './actions';
import { dmy, SALE_METHODS, STATUS_VI } from './labels';
import { CashShiftHint } from '@/components/pms/cash-shift-hint';

const Err = ({ msg }: { msg?: string }) => (msg ? <p className="text-sm text-destructive">{msg}</p> : null);

export function SellForm({ propertyId, outlets }: { propertyId: string; outlets: { id: string; name: string }[] }) {
  const [pending, start] = useTransition();
  const [err, setErr] = useState('');
  const [sold, setSold] = useState<GiftVoucher | null>(null);
  const blank = { faceValue: '', expiresOn: '', buyerName: '', recipient: '', note: '', method: 'CASH', reference: '', kind: 'STORED_VALUE' as (typeof VOUCHER_KINDS)[number], serviceName: '', outlets: [] as string[] };
  const [f, setF] = useState(blank);
  const pkg = f.kind === 'SERVICE_PACKAGE';
  const ok = /^\d+$/.test(f.faceValue) && Number(f.faceValue) >= 10000 && (!pkg || f.serviceName.trim().length >= 3);
  const others = outlets.filter((o) => o.id !== propertyId);
  const submit = () => start(async () => {
    setErr('');
    const r = await sellVoucher(propertyId, {
      faceValue: f.faceValue,
      expiresOn: f.expiresOn || undefined,
      buyerName: f.buyerName.trim() || undefined,
      recipient: f.recipient.trim() || undefined,
      note: f.note.trim() || undefined,
      payments: [{ method: f.method, amount: f.faceValue, ...(f.reference.trim() ? { reference: f.reference.trim() } : {}) }],
      kind: f.kind,
      ...(pkg ? { serviceName: f.serviceName.trim() } : {}),
      ...(f.outlets.length ? { participatingPropertyIds: [propertyId, ...f.outlets] } : {}),
    });
    if (r.error) return setErr(r.error);
    setSold(r.data!);
    setF(blank);
  });
  return (
    <div className="space-y-2 rounded-lg border border-border p-4">
      <h2 className="font-semibold">Bán phiếu mới</h2>
      <label className="flex flex-col gap-1 text-sm">Loại phiếu<select className={ui.input} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as (typeof VOUCHER_KINDS)[number] })}>{VOUCHER_KINDS.map((k) => <option key={k} value={k}>{VOUCHER_KIND_LABEL[k]}</option>)}</select></label>
      {pkg && <label className="flex flex-col gap-1 text-sm">Dịch vụ trong gói<input className={ui.input} value={f.serviceName} onChange={(e) => setF({ ...f, serviceName: e.target.value })} placeholder="VD: Massage đá nóng 90 phút cho 2 người" /><span className="text-xs text-muted-foreground">Gói dùng một lần, trừ hết mệnh giá khi khách dùng.</span></label>}
      <label className="flex flex-col gap-1 text-sm">{pkg ? 'Giá gói (VND)' : 'Mệnh giá (VND)'}<input className={ui.input} inputMode="numeric" value={f.faceValue} onChange={(e) => setF({ ...f, faceValue: e.target.value.replace(/\D/g, '') })} placeholder="500000" /></label>
      {ok && <p className="text-xs text-muted-foreground">{money(f.faceValue)} ₫</p>}
      <label className="flex flex-col gap-1 text-sm">Người mua<input className={ui.input} value={f.buyerName} onChange={(e) => setF({ ...f, buyerName: e.target.value })} /></label>
      <label className="flex flex-col gap-1 text-sm">Người nhận (in trên phiếu)<input className={ui.input} value={f.recipient} onChange={(e) => setF({ ...f, recipient: e.target.value })} /></label>
      <label className="flex flex-col gap-1 text-sm">Hạn dùng<DateInput className={ui.input} value={f.expiresOn} onChange={(e) => setF({ ...f, expiresOn: e.target.value })} /><span className="text-xs text-muted-foreground">Bỏ trống = 12 tháng kể từ ngày kinh doanh</span></label>
      <div className="grid grid-cols-2 gap-2">
        <label className="flex flex-col gap-1 text-sm">Thu bằng<select className={ui.input} value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>{SALE_METHODS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
        <label className="flex flex-col gap-1 text-sm">Mã giao dịch<input className={ui.input} value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} disabled={f.method === 'CASH'} /></label>
      </div>
      <CashShiftHint cash={f.method === 'CASH'} propertyId={propertyId} />
      {others.length > 0 && (
        <fieldset className="space-y-1 text-sm">
          <legend>Dùng được tại</legend>
          <p className="text-xs text-muted-foreground">Bỏ trống = mọi cơ sở cùng công ty. Chọn để giới hạn (luôn gồm cơ sở bán).</p>
          {others.map((o) => (
            <label key={o.id} className="flex min-h-9 items-center gap-2 text-xs"><input type="checkbox" className="size-5" checked={f.outlets.includes(o.id)} onChange={(e) => setF({ ...f, outlets: e.target.checked ? [...f.outlets, o.id] : f.outlets.filter((x) => x !== o.id) })} />{o.name}</label>
          ))}
        </fieldset>
      )}
      <label className="flex flex-col gap-1 text-sm">Ghi chú<input className={ui.input} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
      <GuardButton className={cn(ui.primary, 'w-full')} disabled={pending} missing={[!ok]} onClick={submit}>Thu {ok ? `${money(f.faceValue)} ₫` : 'tiền'} và phát hành phiếu</GuardButton>
      <Err msg={err} />
      {sold && (
        <div className="rounded-md bg-success/10 p-3 text-sm">
          Đã phát hành phiếu <span className="font-mono font-semibold">{sold.code}</span>, mệnh giá {money(sold.faceValue)} ₫, dùng đến {dmy(sold.expiresOn)}. Ghi mã này lên phiếu giao khách.
        </div>
      )}
    </div>
  );
}

export function LookupBox({ propertyId }: { propertyId: string }) {
  const [pending, start] = useTransition();
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [v, setV] = useState<GiftVoucherDetail | null>(null);
  return (
    <div className="space-y-2 rounded-lg border border-border p-4">
      <h2 className="font-semibold">Tra cứu phiếu</h2>
      <div className="flex gap-2">
        <input className={cn(ui.input, 'font-mono uppercase')} value={code} onChange={(e) => setCode(e.target.value)} placeholder="GV-…" aria-label="Mã phiếu" />
        <GuardButton className={ui.ghost} disabled={pending} missing={[code.trim().length < 4 && 'mã (ít nhất 4 ký tự)']} onClick={() => start(async () => { setErr(''); setV(null); const r = await lookupVoucher(propertyId, code); if (r.error) setErr(r.error); else setV(r.data!); })}>Tra</GuardButton>
      </div>
      <Err msg={err} />
      {v && (
        <div className="space-y-1 text-sm">
          <div className="flex justify-between"><span>Trạng thái</span><span>{STATUS_VI[v.status]}</span></div>
          <div className="flex justify-between"><span>Còn lại</span><span className="font-semibold tabular-nums">{money(v.balance)} / {money(v.faceValue)} ₫</span></div>
          <div className="flex justify-between"><span>Hạn dùng</span><span>{dmy(v.expiresOn)}</span></div>
          <div className="flex justify-between"><span>Bán tại</span><span>{propertyShort(v.propertyId)}</span></div>
          {v.redemptions.length > 0 && (
            <ul className="mt-2 space-y-0.5 border-t border-border pt-2 text-xs text-muted-foreground">
              {v.redemptions.map((r) => <li key={r.id} className="flex justify-between gap-2"><span>{dmy(r.businessDate)} · {propertyShort(r.propertyId)} · {r.folio}</span><span className="tabular-nums">{Number(r.amount) < 0 ? '+' : '−'}{money(String(r.amount).replace('-', ''))}</span></li>)}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

export function VoidButton({ propertyId, id, code }: { propertyId: string; id: string; code: string }) {
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');
  if (!open) return <button className="text-xs text-destructive" onClick={() => setOpen(true)}>Huỷ phiếu</button>;
  return (
    <div className="flex min-w-64 flex-col items-end gap-1">
      <input autoFocus className="w-full rounded border border-border px-2 py-1 text-xs" value={reason} onChange={(e) => setReason(e.target.value)} placeholder={`Lý do huỷ ${code} (hoàn tiền cho khách)`} />
      <div className="flex gap-2">
        <GuardButton className="rounded bg-destructive px-2 py-0.5 text-xs text-destructive-foreground disabled:opacity-50" disabled={pending} missing={[reason.trim().length < 3 && 'lý do (ít nhất 3 ký tự)']} onClick={() => start(async () => { const r = await voidVoucher(propertyId, id, reason.trim()); if (r.error) setErr(r.error); else setOpen(false); })}>Huỷ và hoàn tiền</GuardButton>
        <button className="text-xs" onClick={() => setOpen(false)}>Thôi</button>
      </div>
      {err && <p className="text-xs text-destructive">{err}</p>}
    </div>
  );
}

/** Phase 150: khôi phục phiếu đã hết hạn (đảo bút toán thu nhập), cần FIN.VOUCHER */
export function ReinstateButton({ propertyId, id, code, amount, minDate }: { propertyId: string; id: string; code: string; amount: string; minDate: string }) {
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [expiresOn, setExpiresOn] = useState('');
  const [err, setErr] = useState('');
  const ask = useConfirm();
  if (!open) return <button className="text-xs underline" onClick={() => setOpen(true)}>Khôi phục</button>;
  const go = async () => {
    const r = await ask({ action: 'fin.voucher_reinstate', subject: `Phiếu ${code}`, details: [`Đảo ${money(amount)} ₫ đã ghi thu nhập, trả lại số dư cho phiếu`, `Hạn mới ${dmy(expiresOn)}`] });
    if (!r?.reason) return;
    start(async () => {
      setErr('');
      const x = await reinstateVoucher(propertyId, id, { expiresOn, reason: r.reason! });
      if (x.error) setErr(x.error);
      else setOpen(false);
    });
  };
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="w-36"><DateInput className={ui.input} value={expiresOn} min={minDate} onChange={(e) => setExpiresOn(e.target.value)} aria-label="Hạn mới" /></div>
      <div className="flex gap-2">
        <button className={ui.small} disabled={pending || !expiresOn || expiresOn <= minDate} onClick={go}>Khôi phục</button>
        <button className="text-xs" onClick={() => setOpen(false)}>Thôi</button>
      </div>
      {err && <p className="text-xs text-destructive">{err}</p>}
    </div>
  );
}
