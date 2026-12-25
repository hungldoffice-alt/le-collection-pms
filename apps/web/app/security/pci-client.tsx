'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { ui } from '@/lib/ui';
import { runPanScan, setNetwork, type PanScan } from './actions';

/** Phase 62: quét CSDL tìm số thẻ đầy đủ */
export function PanScanCard() {
  const [r, setR] = useState<PanScan | null>(null);
  const [err, setErr] = useState('');
  const [busy, start] = useTransition();
  return (
    <section className="space-y-2 rounded-lg border border-border p-3 text-sm">
      <h2 className="font-medium">Dữ liệu thẻ (PCI-DSS)</h2>
      <p className="text-xs text-muted-foreground">Máy chủ tự che số thẻ (giữ 4 số cuối) và bỏ mã CVV trong mọi dữ liệu gửi lên. Quét để chắc chắn trong CSDL không còn số thẻ đầy đủ.</p>
      <button className={ui.small} disabled={busy} onClick={() => start(async () => { const x = await runPanScan(); if (x.error) return setErr(x.error); setR(x.data!); })}>{busy ? 'Đang quét…' : 'Quét ngay'}</button>
      {err && <p role="alert" className="text-xs text-destructive">{err}</p>}
      {r && (r.clean ? <p className="text-xs">Không tìm thấy số thẻ nào trong {r.scanned.length} cột.</p> : (
        <div role="alert" className="text-xs">
          <p className="font-medium text-destructive">Tìm thấy {r.findings.length} chỗ có số thẻ đầy đủ. Báo quản trị để xoá / che.</p>
          <ul>{r.findings.slice(0, 50).map((f) => <li key={f.table + f.id + f.last4}>{f.table}.{f.column} dòng {f.id.slice(0, 8)}… thẻ đuôi {f.last4}</li>)}</ul>
        </div>
      ))}
    </section>
  );
}

/** Phase 64: dải mạng nội bộ của cơ sở (chỉ quản trị sửa) */
export function NetworkRow({ p, admin }: { p: { id: string; name: string; allowedIpCidrs: string[] }; admin: boolean }) {
  const [v, setV] = useState(p.allowedIpCidrs.join(', '));
  const [reason, setReason] = useState('');
  const [msg, setMsg] = useState('');
  const [busy, start] = useTransition();
  const list = v.split(/[,\s]+/).map((x) => x.trim()).filter(Boolean);
  const dirty = list.join(',') !== p.allowedIpCidrs.join(',');
  return (
    <li className="space-y-1 py-2">
      <div className="flex flex-wrap items-baseline gap-2"><span className="font-medium">{p.name}</span><span className="text-xs text-muted-foreground">{p.allowedIpCidrs.length ? p.allowedIpCidrs.join(', ') : 'không giới hạn'}</span></div>
      {admin && (
        <div className="flex flex-wrap items-center gap-2">
          <input className={`${ui.input} min-w-56 flex-1`} placeholder="Ví dụ 192.168.10.0/24, 113.161.5.20/32" value={v} onChange={(e) => setV(e.target.value)} aria-label={`Dải mạng ${p.name}`} />
          {dirty && <input className={`${ui.input} min-w-48`} placeholder="Lý do (ít nhất 10 ký tự)" value={reason} onChange={(e) => setReason(e.target.value)} aria-label="Lý do" />}
          <GuardButton className={ui.small} disabled={busy} missing={[reason.trim().length < 10 && 'lý do (ít nhất 10 ký tự)']} blocked={(!dirty && 'Chưa có thay đổi nào để lưu.')} onClick={() => start(async () => { const r = await setNetwork(p.id, list, reason.trim()); setMsg(r.error ?? 'Đã lưu'); })}>Lưu</GuardButton>
          {msg && <span className="text-xs text-muted-foreground">{msg}</span>}
        </div>
      )}
    </li>
  );
}
