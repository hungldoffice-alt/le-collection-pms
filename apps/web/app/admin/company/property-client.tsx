'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState } from 'react';
import type { PropertySettings } from '@/lib/api';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { ui } from '@/lib/ui';
import { updatePropertySettings } from '../actions';
import { useAct } from '../admin-client';

const VATS = [0, 500, 800, 1000];

/** Sửa thông tin cơ sở. Phí phục vụ và thuế mặc định chỉ áp cho dòng ghi mới, không đổi dòng đã ghi. */
export function PropertyDialog({ p }: { p: PropertySettings }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(p.name);
  const [address, setAddress] = useState(p.address ?? '');
  const [sc, setSc] = useState(String(p.serviceChargeBp / 100));
  const [vat, setVat] = useState(String(p.effectiveVatBp));
  const { go, pending, note, setErr } = useAct();
  const scBp = Math.round(Number(sc) * 100);
  const valid = name.trim().length >= 2 && Number.isFinite(scBp) && scBp >= 0 && scBp <= 1000;
  const save = () => go(() => updatePropertySettings(p.id, { name: name.trim(), address: address.trim(), serviceChargeBp: scBp, defaultVatBp: Number(vat) }), () => setOpen(false));
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); setErr(''); }}>
      <DialogTrigger className={ui.small}>Sửa</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{p.name}</DialogTitle>
          <DialogDescription>Phí phục vụ và thuế mặc định chỉ áp dụng cho các khoản ghi từ bây giờ, không đổi các khoản đã ghi. Để 8% thì phần mềm tự chuyển sang 10% cho các ngày sau 31/12/2026.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <label className="space-y-1 sm:col-span-2">Tên cơ sở<input className={ui.input} value={name} onChange={(e) => setName(e.target.value)} maxLength={120} /></label>
          <label className="space-y-1 sm:col-span-2">Địa chỉ<input className={ui.input} value={address} onChange={(e) => setAddress(e.target.value)} maxLength={300} /></label>
          <label className="space-y-1">Phí phục vụ (%)<input type="number" min={0} max={10} step={0.5} inputMode="decimal" className={ui.input} value={sc} onChange={(e) => setSc(e.target.value)} /></label>
          <label className="space-y-1">Thuế GTGT mặc định
            <select className={ui.input} value={vat} onChange={(e) => setVat(e.target.value)}>
              {VATS.map((v) => <option key={v} value={v}>{v / 100}%</option>)}
            </select>
          </label>
        </div>
        {note}
        <GuardButton className={ui.primary} disabled={pending} missing={[!valid]} onClick={save}>Lưu cơ sở</GuardButton>
      </DialogContent>
    </Dialog>
  );
}
