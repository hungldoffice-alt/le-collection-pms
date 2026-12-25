'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { DateInput } from '@/components/pms/date-input';
import { Button } from '@/components/ui/button';
import { Input, NativeSelect } from '@/components/ui/input';
import { Field } from '@/components/ui/label';
import { certifySop, revokeSop } from './actions';

export function CertifyForm({ codes, employees }: { codes: { code: string; label: string }[]; employees: { id: string; label: string }[] }) {
  const router = useRouter();
  const [f, setF] = useState({ employeeId: employees[0]?.id ?? '', sopCode: codes[0]?.code ?? '', certifiedAt: '', expiresAt: '', note: '' });
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="space-y-3 rounded-lg border p-3">
      <div className="font-medium">Cấp chứng chỉ</div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Field label="Nhân viên" htmlFor="sop-emp"><NativeSelect id="sop-emp" value={f.employeeId} onChange={(e) => setF({ ...f, employeeId: e.target.value })}>{employees.map((e) => <option key={e.id} value={e.id}>{e.label}</option>)}</NativeSelect></Field>
        <Field label="Quy trình" htmlFor="sop-code"><NativeSelect id="sop-code" value={f.sopCode} onChange={(e) => setF({ ...f, sopCode: e.target.value })}>{codes.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}</NativeSelect></Field>
        <Field label="Ngày cấp" htmlFor="sop-at" hint="Để trống: hôm nay"><DateInput id="sop-at" value={f.certifiedAt} onChange={(e) => setF({ ...f, certifiedAt: e.target.value })} /></Field>
        <Field label="Hết hạn" htmlFor="sop-exp" hint="Để trống: không hạn"><DateInput id="sop-exp" value={f.expiresAt} onChange={(e) => setF({ ...f, expiresAt: e.target.value })} /></Field>
        <Field label="Ghi chú" htmlFor="sop-note"><Input id="sop-note" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Kèm buổi kèm cặp, bài kiểm tra" /></Field>
      </div>
      <div className="flex flex-wrap items-center gap-3">
        <GuardButton as={Button} disabled={pending || !f.sopCode} missing={[!f.employeeId && 'nhân viên']} onClick={() => start(async () => {
          const r = await certifySop(f.employeeId, { sopCode: f.sopCode, certifiedAt: f.certifiedAt || undefined, expiresAt: f.expiresAt || undefined, note: f.note || undefined });
          setMsg(r.error ? { ok: false, text: r.error } : { ok: true, text: 'Đã cấp chứng chỉ' });
          if (!r.error) router.refresh();
        })}>Cấp chứng chỉ</GuardButton>
        {msg && <span role="status" className={msg.ok ? 'text-sm text-success' : 'text-sm text-destructive'}>{msg.text}</span>}
      </div>
    </div>
  );
}

export function RevokeButton({ id }: { id: string }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState('');
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  if (!open) return <button className="text-xs text-destructive hover:underline" onClick={() => setOpen(true)}>Thu hồi</button>;
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Input className="h-8 w-48 text-xs" aria-label="Lý do thu hồi" placeholder="Lý do thu hồi" value={reason} onChange={(e) => setReason(e.target.value)} />
      <GuardButton as={Button} size="sm" variant="destructive" disabled={pending} missing={[reason.trim().length < 5 && 'lý do (ít nhất 5 ký tự)']} onClick={() => start(async () => { const r = await revokeSop(id, reason.trim()); if (r.error) return setErr(r.error); router.refresh(); })}>Thu hồi</GuardButton>
      {err && <span className="text-xs text-destructive">{err}</span>}
    </span>
  );
}
