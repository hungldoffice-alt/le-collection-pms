'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { codeLabel } from '@lc/shared';
import { useState, useTransition } from 'react';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { upsertSegment, upsertSource } from './actions';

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
  const note = (err || msg) && <p className={cn('text-xs', err ? 'text-destructive' : 'text-success')}>{err || msg}</p>;
  return { act, pending, note };
}

export function SourceForm({ propertyId, segments }: { propertyId: string; segments: string[] }) {
  const [f, setF] = useState({ name: '', kind: 'OTA', defaultSegment: 'Retail' });
  const { act, pending, note } = useAct();
  return (
    <div className="space-y-2 rounded-lg border p-3 text-sm">
      <div className="font-medium">Thêm hoặc sửa nguồn đặt</div>
      <input className={ui.input} placeholder="Tên nguồn (VD: Booking.com, Vietravel)" aria-label="Tên nguồn" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
      <select className={ui.input} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })} aria-label="Loại nguồn">
        <option value="DIRECT">Trực tiếp</option><option value="WALK_IN">Vãng lai</option><option value="OTA">OTA</option><option value="AGENT">Đại lý, lữ hành</option><option value="OTHER">Khác</option>
      </select>
      <select className={ui.input} value={f.defaultSegment} onChange={(e) => setF({ ...f, defaultSegment: e.target.value })} aria-label="Phân khúc mặc định">
        <option value="">Không có phân khúc mặc định</option>
        {segments.map((s) => <option key={s} value={s}>{codeLabel(s)}</option>)}
      </select>
      <GuardButton className={cn(ui.primary, 'w-full')} disabled={pending} missing={[f.name.trim().length < 2 && 'tên (ít nhất 2 ký tự)']} onClick={() => act(() => upsertSource(propertyId, { name: f.name.trim(), kind: f.kind, defaultSegment: f.defaultSegment || undefined }), 'Đã lưu nguồn', () => setF({ ...f, name: '' }))}>Lưu nguồn</GuardButton>
      <p className="text-2xs text-muted-foreground">Trùng tên thì cập nhật loại và phân khúc của nguồn đó.</p>
      {note}
    </div>
  );
}

export function SegmentForm({ propertyId }: { propertyId: string }) {
  const [name, setName] = useState('');
  const { act, pending, note } = useAct();
  return (
    <div className="space-y-2 rounded-lg border p-3 text-sm">
      <div className="font-medium">Thêm phân khúc</div>
      <input className={ui.input} placeholder="VD: Wedding, Long stay" value={name} onChange={(e) => setName(e.target.value)} />
      <GuardButton className={cn(ui.primary, 'w-full')} disabled={pending} missing={[name.trim().length < 2 && 'tên (ít nhất 2 ký tự)']} onClick={() => act(() => upsertSegment(propertyId, { name: name.trim() }), 'Đã thêm phân khúc', () => setName(''))}>Thêm</GuardButton>
      {note}
    </div>
  );
}

export function SourceToggle({ propertyId, name, active }: { propertyId: string; name: string; active: boolean }) {
  const { act, pending } = useAct();
  return <button className="text-xs underline disabled:opacity-50" disabled={pending} onClick={() => act(() => upsertSource(propertyId, { name, isActive: !active }), '')}>{active ? 'Ngừng dùng' : 'Dùng lại'}</button>;
}
