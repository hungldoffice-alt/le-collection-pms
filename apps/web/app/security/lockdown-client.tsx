'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { fmtDateTime } from '@lc/shared';
import { useConfirm } from '@/components/pms/confirm';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { endLockdown, startLockdown, type Lockdown } from './actions';

/** Phase 76: thẻ khoá khẩn cấp cho quản trị hệ thống. Quy trình đầy đủ: docs/CYBER_INCIDENT_PLAYBOOK.md */
export function LockdownCard({ active, history }: { active: Lockdown | null; history: Lockdown[] }) {
  const ask = useConfirm();
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<{ ok?: string; err?: string }>({});
  const [busy, start] = useTransition();
  return (
    <section className={cn('space-y-2 rounded-lg border p-3 text-sm', active ? 'border-destructive bg-destructive/5' : 'border-border')}>
      <h2 className="font-medium">Khoá khẩn cấp</h2>
      {active ? (
        <>
          <p className="text-destructive">Đang khoá từ {fmtDateTime(active.startedAt)} (người bật: {active.startedBy}). Lý do: {active.reason}</p>
          <p className="text-xs text-muted-foreground">Chỉ quản trị hệ thống đăng nhập được. Khoá API đối tác, webhook thanh toán, đặt phòng trực tuyến đang trả lỗi 503 để bên gửi thử lại sau; tin cảnh báo gửi ra ngoài đang chờ trong hàng đợi.</p>
          <label className="block">Ghi chú mở khoá (đã xử lý gì)<input className={cn(ui.input, 'mt-1')} value={note} onChange={(e) => setNote(e.target.value)} /></label>
          <GuardButton className={ui.primary} disabled={busy} missing={[note.trim().length < 10 && 'ghi chú (ít nhất 10 ký tự)']} onClick={() => start(async () => { const r = await endLockdown(note.trim()); setMsg(r.error ? { err: r.error } : { ok: 'Đã mở khoá. Mọi người đăng nhập lại.' }); })}>Mở khoá</GuardButton>
        </>
      ) : (
        <>
          <p className="text-xs text-muted-foreground">Dùng khi nghi bị xâm nhập (lộ mật khẩu quản trị, khoá API bị đánh cắp, thao tác lạ hàng loạt). Hệ thống lưu ảnh chụp pháp chứng, đăng xuất mọi người trừ anh / chị, ngắt kết nối trực tiếp, ngừng khoá API và webhook. Không mất dữ liệu.</p>
          <button className={cn(ui.primary, 'bg-destructive hover:bg-destructive/90')} disabled={busy} onClick={async () => {
            const ok = await ask({ action: 'sys.lockdown', subject: 'Toàn bộ chuỗi', details: ['Mọi nhân viên bị đăng xuất ngay, không đăng nhập lại được cho tới khi mở khoá', 'Lễ tân, thu ngân ngừng thao tác trên PMS: chuyển sang phiếu giấy / bản in dự phòng'], typeToConfirm: 'KHOA' });
            if (!ok?.reason) return;
            start(async () => { const r = await startLockdown(ok.reason!); setMsg(r.error ? { err: r.error } : { ok: `Đã khoá: đăng xuất ${r.data?.usersLoggedOut ?? 0} tài khoản, thu hồi ${r.data?.sessionsRevoked ?? 0} phiên` }); });
          }}>Bật khoá khẩn cấp</button>
        </>
      )}
      {msg.err && <p role="alert" className="text-destructive">{msg.err}</p>}
      {msg.ok && <p className="text-success">{msg.ok}</p>}
      {history.filter((h) => h.endedAt).length > 0 && (
        <details className="text-xs"><summary className="cursor-pointer text-muted-foreground">Các lần khoá trước</summary>
          <ul className="mt-1 space-y-1">{history.filter((h) => h.endedAt).map((h) => <li key={h.id}>{fmtDateTime(h.startedAt)} → {fmtDateTime(h.endedAt!)} · {h.startedBy} / {h.endedBy} · {h.reason}{h.endNote ? ` · ${h.endNote}` : ''}</li>)}</ul>
        </details>
      )}
    </section>
  );
}
