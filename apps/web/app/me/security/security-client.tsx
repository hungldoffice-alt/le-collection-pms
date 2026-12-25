'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { ui } from '@/lib/ui';
import { mfaDisable, mfaEnable, mfaSetup } from './actions';

/** Bật xác thực 2 lớp: quét mã QR bằng ứng dụng xác thực, nhập một mã để xác nhận, cất mã khôi phục */
export function EnableMfa() {
  const router = useRouter();
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null);
  const [code, setCode] = useState('');
  const [codes, setCodes] = useState<string[] | null>(null);
  const [err, setErr] = useState('');
  const [busy, start] = useTransition();
  if (codes) return (
    <div className="space-y-2 rounded-lg border border-border p-4">
      <p className="font-medium">Đã bật xác thực 2 lớp.</p>
      <p className="text-sm">Chép hoặc in 8 mã khôi phục dưới đây và cất nơi an toàn. Mỗi mã dùng một lần khi mất điện thoại. Mã này chỉ hiện một lần.</p>
      <ul className="grid grid-cols-2 gap-1 font-mono text-sm">{codes.map((c) => <li key={c}>{c}</li>)}</ul>
      <button className={ui.ghost} onClick={() => router.refresh()}>Tôi đã cất mã</button>
    </div>
  );
  if (!setup) return (
    <div className="space-y-2">
      <button className={ui.primary} disabled={busy} onClick={() => start(async () => { const r = await mfaSetup(); if (r.error) return setErr(r.error); setSetup(r.data!); })}>Bắt đầu bật xác thực 2 lớp</button>
      {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
    </div>
  );
  return (
    <div className="space-y-3 rounded-lg border border-border p-4">
      <p className="text-sm">1. Mở ứng dụng xác thực trên điện thoại (Google Authenticator, Microsoft Authenticator…), chọn thêm tài khoản và quét mã:</p>
      <div className="w-48 rounded bg-white p-2" dangerouslySetInnerHTML={{ __html: setup.qr }} />
      <p className="text-xs text-muted-foreground">Không quét được: nhập khoá <span className="break-all font-mono">{setup.secret}</span></p>
      <p className="text-sm">2. Nhập mã 6 số đang hiện trong ứng dụng:</p>
      <div className="flex flex-wrap items-center gap-2">
        <input className={`${ui.input} w-36`} inputMode="numeric" autoComplete="one-time-code" maxLength={6} value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} aria-label="Mã 6 số" />
        <GuardButton className={ui.primary} disabled={busy} blocked={(code.length !== 6 && 'Nhập đủ mã 6 số.')} onClick={() => start(async () => { const r = await mfaEnable(code); if (r.error) return setErr(r.error); setCodes(r.data!.recoveryCodes); })}>Xác nhận và bật</GuardButton>
      </div>
      {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
    </div>
  );
}

export function DisableMfa({ required }: { required: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [pw, setPw] = useState('');
  const [code, setCode] = useState('');
  const [err, setErr] = useState('');
  const [busy, start] = useTransition();
  if (!open) return <button className={ui.ghost} onClick={() => setOpen(true)}>Tắt xác thực 2 lớp (đổi điện thoại)</button>;
  return (
    <div className="space-y-2 rounded-lg border border-border p-4">
      {required && <p className="text-sm text-destructive">Vai trò của bạn bắt buộc 2 lớp: tắt xong phải bật lại ngay mới làm việc được.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <input className={ui.input} type="password" autoComplete="current-password" placeholder="Mật khẩu" value={pw} onChange={(e) => setPw(e.target.value)} aria-label="Mật khẩu" />
        <input className={`${ui.input} w-36`} inputMode="numeric" maxLength={6} placeholder="Mã 6 số" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, ''))} aria-label="Mã 6 số" />
        <GuardButton className={ui.danger} disabled={busy || !pw} blocked={(code.length !== 6 && 'Nhập đủ mã 6 số.')} onClick={() => start(async () => { const r = await mfaDisable(pw, code); if (r.error) return setErr(r.error); setOpen(false); router.refresh(); })}>Tắt</GuardButton>
        <button className={ui.ghost} onClick={() => setOpen(false)}>Thôi</button>
      </div>
      {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
    </div>
  );
}
