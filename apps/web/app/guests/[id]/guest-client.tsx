'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { DateInput } from '@/components/pms/date-input';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import type { GuestDetail } from '@/lib/api';
import { Alert } from '@/components/ui/alert';
import { useConfirm } from '@/components/pms/confirm';
import { IdScanButton } from '@/components/pms/id-scan';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { mergeGuests, revealGuestPii, updateGuest } from '../actions';
import { REASON_LABEL, VIP_LABEL } from '../ui';

/** Sửa hồ sơ khách: liên hệ, giấy tờ, hạng VIP, nhãn, sở thích, ghi chú nội bộ, danh sách không nhận. */
export function EditGuest({ g }: { g: GuestDetail }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  const init = {
    fullName: g.fullName, phone: g.phone ?? '', email: g.email ?? '', nationality: g.nationality ?? '', dateOfBirth: g.dateOfBirth ?? '', gender: g.gender ?? '',
    idType: g.idType ?? '', idNumber: g.idNumber ?? '', address: g.address ?? '', vip: g.vip ?? '', tags: g.tags.join(', '), preferences: g.preferences ?? '', notes: g.notes ?? '',
    blacklisted: g.blacklisted, blacklistReason: g.blacklistReason ?? '',
  };
  const [f, setF] = useState(init);
  const set = (k: keyof typeof init) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const save = () =>
    start(async () => {
      setErr('');
      const body: Record<string, unknown> = {};
      for (const k of Object.keys(init) as (keyof typeof init)[]) {
        if (f[k] === init[k]) continue;
        if (k === 'tags') body.tags = f.tags.split(',').map((t) => t.trim()).filter(Boolean);
        else if (typeof f[k] === 'string' && f[k] === '' && k !== 'vip' && k !== 'preferences' && k !== 'notes') continue;
        else body[k] = f[k];
      }
      if (f.blacklisted && !init.blacklisted) body.blacklistReason = f.blacklistReason;
      const r = await updateGuest(g.id, body);
      if (r.error) return setErr(r.error);
      setOpen(false);
      router.refresh();
    });
  const L = 'text-xs text-muted-foreground';
  return (
    <>
      <button className={ui.small} onClick={() => { setF(init); setOpen(true); }}>Sửa hồ sơ</button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader><DialogTitle>Sửa hồ sơ khách</DialogTitle><DialogDescription>Thay đổi được ghi nhật ký. Sở thích hiện cho lễ tân khi khách đặt và nhận phòng.</DialogDescription></DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="flex flex-wrap items-center gap-2 sm:col-span-2">
              <IdScanButton
                label="Quét CCCD, hộ chiếu"
                onResult={(x) => setF((cur) => ({ ...cur, fullName: x.fullName || cur.fullName, idType: x.idType, idNumber: x.idNumber, dateOfBirth: x.dateOfBirth ?? cur.dateOfBirth, gender: x.gender ?? cur.gender, nationality: x.nationality || cur.nationality, address: x.address ?? cur.address }))}
              />
              <span className="text-xs text-muted-foreground">Điền từ giấy tờ, kiểm tra lại rồi bấm Lưu hồ sơ. Ảnh không gửi đi đâu.</span>
            </div>
            <label className={cn(L, 'sm:col-span-2')}>Họ tên<input className={ui.input} value={f.fullName} onChange={set('fullName')} /></label>
            <label className={L}>Điện thoại<input className={ui.input} inputMode="tel" value={f.phone} onChange={set('phone')} /></label>
            <label className={L}>Email<input className={ui.input} type="email" value={f.email} onChange={set('email')} /></label>
            <label className={L}>Quốc tịch<input className={ui.input} value={f.nationality} onChange={(e) => setF({ ...f, nationality: e.target.value.toUpperCase() })} /></label>
            <label className={L}>Ngày sinh<DateInput className={ui.input} value={f.dateOfBirth} onChange={set('dateOfBirth')} /></label>
            <label className={L}>Giới tính<select className={ui.input} value={f.gender} onChange={set('gender')}><option value="">Chưa rõ</option><option value="MALE">Nam</option><option value="FEMALE">Nữ</option><option value="OTHER">Khác</option></select></label>
            <div className="grid grid-cols-2 gap-2">
              <label className={L}>Giấy tờ<select className={ui.input} value={f.idType} onChange={set('idType')}><option value="">Chưa có</option><option value="CCCD">CCCD</option><option value="PASSPORT">Hộ chiếu</option><option value="OTHER">Khác</option></select></label>
              <label className={L}>Số giấy tờ{g.idMasked && <span className="text-xs text-muted-foreground"> (đang che, nhập số mới để thay)</span>}<input className={ui.input} value={f.idNumber} onChange={set('idNumber')} onFocus={(e) => g.idMasked && f.idNumber === init.idNumber && e.target.select()} /></label>
              {g.idMasked && g.canRevealPii && <RevealPii id={g.id} />}
            </div>
            <label className={cn(L, 'sm:col-span-2')}>Địa chỉ<input className={ui.input} value={f.address} onChange={set('address')} /></label>
            <label className={L}>Hạng khách<select className={ui.input} value={f.vip} onChange={set('vip')}><option value="">Thường</option>{Object.entries(VIP_LABEL).map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
            <label className={L}>Nhãn (cách nhau bằng dấu phẩy)<input className={ui.input} placeholder="Trăng mật, Doanh nhân" value={f.tags} onChange={set('tags')} /></label>
            <label className={cn(L, 'sm:col-span-2')}>Sở thích<textarea className={cn(ui.input, 'h-20 py-2 sm:h-20')} placeholder="Tầng cao, gối mềm, không ăn hành" value={f.preferences} onChange={set('preferences')} /></label>
            <label className={cn(L, 'sm:col-span-2')}>Ghi chú nội bộ<textarea className={cn(ui.input, 'h-20 py-2 sm:h-20')} value={f.notes} onChange={set('notes')} /></label>
            <label className="flex min-h-11 items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" className="size-4" checked={f.blacklisted} onChange={(e) => setF({ ...f, blacklisted: e.target.checked })} />Không nhận khách này (blacklist)</label>
            {f.blacklisted && <label className={cn(L, 'sm:col-span-2')}>Lý do<input className={ui.input} value={f.blacklistReason} onChange={set('blacklistReason')} /></label>}
          </div>
          {err && <Alert variant="destructive">{err}</Alert>}
          <DialogFooter><GuardButton className={ui.primary} disabled={pending || (f.blacklisted && f.blacklistReason.trim().length < 3)} missing={[f.fullName.trim().length < 2 && 'họ tên (ít nhất 2 ký tự)']} onClick={save}>Lưu hồ sơ</GuardButton></DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Hồ sơ nghi trùng: chọn và gộp vào hồ sơ đang xem. */
export function MergePanel({ id, items }: { id: string; items: GuestDetail['duplicates'] }) {
  const router = useRouter();
  const [sel, setSel] = useState<string[]>([]);
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const [pending, start] = useTransition();
  const ask = useConfirm();
  const merge = async () => {
    const picked = items.filter((d) => sel.includes(d.id));
    const c = await ask({
      action: 'fo.guest_merge',
      subject: `Gộp ${sel.length} hồ sơ vào hồ sơ này`,
      details: [...picked.map((d) => d.fullName), 'Mọi đặt phòng chuyển sang hồ sơ này; trường trống được điền từ hồ sơ trùng.'],
      confirmLabel: 'Gộp hồ sơ',
    });
    if (!c) return;
    start(async () => {
      setErr('');
      const r = await mergeGuests(id, sel, c.reason);
      if (r.error) return setErr(r.error);
      setOk(`Đã gộp ${r.data?.merged} hồ sơ, chuyển ${r.data?.reservationsMoved} đặt phòng`);
      setSel([]);
      router.refresh();
    });
  };
  return (
    <div className="space-y-2">
      <ul className="divide-y rounded-lg border">
        {items.map((d) => (
          <li key={d.id}>
            <label className="flex min-h-11 cursor-pointer items-start gap-3 p-3">
              <input type="checkbox" className="mt-1 size-4" checked={sel.includes(d.id)} onChange={(e) => setSel(e.target.checked ? [...sel, d.id] : sel.filter((x) => x !== d.id))} />
              <span className="min-w-0 text-sm">
                <a href={`/guests/${d.id}`} className="font-medium underline-offset-2 hover:underline">{d.fullName}</a>
                <span className="block text-xs text-muted-foreground">{[d.phone, d.email, d.reservations.join(', ')].filter(Boolean).join(' · ') || 'Không có liên hệ'}</span>
                <span className="block text-xs text-warning">{d.reasons.map((r) => REASON_LABEL[r]).join(', ')}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      {err && <Alert variant="destructive">{err}</Alert>}
      {ok && <Alert variant="success">{ok}</Alert>}
      <button className={ui.primary} disabled={pending || sel.length === 0} onClick={merge}>Gộp {sel.length || ''} hồ sơ vào hồ sơ này</button>
    </div>
  );
}

/** Phase 62: xem đầy đủ số giấy tờ khi thật cần (đối chiếu, khai báo lưu trú): ghi lý do, mỗi lần xem có nhật ký */
function RevealPii({ id }: { id: string }) {
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [shown, setShown] = useState<string | null>(null);
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  if (shown !== null) return <p className="col-span-2 text-sm">Số giấy tờ: <span className="font-mono">{shown || '—'}</span> <span className="text-xs text-muted-foreground">(đã ghi nhật ký)</span></p>;
  if (!open) return <button type="button" className={cn(ui.small, 'col-span-2 justify-self-start')} onClick={() => setOpen(true)}>Xem số giấy tờ đầy đủ</button>;
  return (
    <div className="col-span-2 flex flex-wrap items-center gap-2">
      <input className={cn(ui.input, 'min-w-48 flex-1')} placeholder="Lý do (ví dụ: đối chiếu khai báo lưu trú)" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Lý do xem giấy tờ" />
      <GuardButton type="button" className={ui.small} disabled={pending} missing={[reason.trim().length < 5 && 'lý do (ít nhất 5 ký tự)']} onClick={() => start(async () => { const r = await revealGuestPii(id, reason.trim()); if (r.error) return setErr(r.error); setShown(r.data?.idNumber ?? ''); })}>Xem</GuardButton>
      {err && <span role="alert" className="text-xs text-destructive">{err}</span>}
    </div>
  );
}
