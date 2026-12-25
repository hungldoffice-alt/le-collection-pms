'use client';
import { useState, useTransition } from 'react';
import { useConfirm } from '@/components/pms/confirm';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { reopenWinback, runWinback, saveWinback } from './actions';
import { GuardButton } from '@/components/pms/guard-button';

type Promo = { id: string; code: string; name: string };

/** Bật chương trình, chọn mã khuyến mãi áp cho khách quay lại, số ngày mã còn dùng được */
export function WinbackSettings({ pid, enabled, promotionId, validDays, promotions }: { pid: string; enabled: boolean; promotionId: string | null; validDays: number; promotions: Promo[] }) {
  const ask = useConfirm();
  const [on, setOn] = useState(enabled);
  const [promo, setPromo] = useState(promotionId ?? '');
  const [days, setDays] = useState(validDays);
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap items-end gap-3 text-sm">
      <label className="inline-flex h-9 items-center gap-2"><input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} />Bật mời khách cũ quay lại</label>
      <label className="block space-y-1"><span className="text-xs text-muted-foreground">Mã khuyến mãi áp cho khách</span>
        <select className={cn(ui.input, 'block w-72')} value={promo} onChange={(e) => setPromo(e.target.value)}>
          <option value="">Chọn mã khuyến mãi</option>
          {promotions.map((x) => <option key={x.id} value={x.id}>{x.code} · {x.name}</option>)}
        </select></label>
      <label className="block space-y-1"><span className="text-xs text-muted-foreground">Mã dùng được (ngày)</span><input className={cn(ui.input, 'block w-24')} type="number" min={30} max={365} value={days} onChange={(e) => setDays(Number(e.target.value) || 60)} /></label>
      <GuardButton className={ui.primary} disabled={pending} missing={[on && !promo && 'mã khuyến mãi']} blocked={(days < 30 || days > 365) && 'Số ngày mã dùng được phải từ 30 đến 365.'} onClick={async () => {
        if (!(await ask({ action: 'sm.winback_save', subject: on ? `Mỗi ngày phát mã cho khách trả phòng cách đây 90 / 180 ngày, mã dùng trong ${days} ngày` : 'Tắt chương trình: không phát mã mới' }))) return;
        start(async () => setMsg((await saveWinback(pid, { enabled: on, promotionId: promo || null, validDays: days })).error ?? 'Đã lưu'));
      }}>Lưu</GuardButton>
      {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
      {!promotions.length && <span className="text-xs text-warning">Chưa có mã khuyến mãi đang dùng: tạo ở trang Giá phòng, khuyến mãi trước.</span>}
    </div>
  );
}

export function RunNow({ pid, disabled }: { pid: string; disabled: boolean }) {
  const ask = useConfirm();
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  return (
    <span className="inline-flex items-center gap-2">
      <GuardButton className={ui.ghost} disabled={pending} blocked={disabled && 'Chương trình mời khách cũ đang tắt. Bật và lưu ở khung bên trên rồi mới phát mã được.'} onClick={async () => {
        if (!(await ask({ action: 'sm.winback_run' }))) return;
        start(async () => {
          const r = await runWinback(pid);
          setMsg(r.error ?? `Đã phát ${r.data?.issued ?? 0} mã, xếp ${r.data?.queued ?? 0} tin (bỏ qua ${r.data?.skipped ?? 0} tin do thiếu mẫu tin hoặc liên hệ)`);
        });
      }}>Phát mã ngay</GuardButton>
      {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
    </span>
  );
}

export function Reopen({ id, code }: { id: string; code: string }) {
  const ask = useConfirm();
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  return (
    <span className="inline-flex items-center gap-2">
      <button className={ui.small} disabled={pending} onClick={async () => {
        const ok = await ask({ action: 'sm.winback_reopen', subject: `Mã ${code}: đặt phòng dùng mã đã huỷ hoặc không đến` });
        if (!ok) return;
        start(async () => setMsg((await reopenWinback(id)).error ?? ''));
      }}>Mở lại mã</button>
      {msg && <span className="text-xs text-destructive">{msg}</span>}
    </span>
  );
}
