'use client';
import { FileInput } from '@/components/pms/file-input';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { fmtDate } from '@lc/shared';
import { useConfirm } from '@/components/pms/confirm';
import { ui } from '@/lib/ui';
import { clearSignal, importLockEvents, scanIntegrity } from './actions';
import { parseLockCsv } from './types';
import { GuardButton } from '@/components/pms/guard-button';

/** Nhập lượt mở khoá từ tệp CSV xuất ra từ phần mềm khoá (phòng, giờ, loại thẻ, mã thẻ) */
export function LockImport({ pid }: { pid: string }) {
  const router = useRouter();
  const [text, setText] = useState('');
  const [out, setOut] = useState('');
  const [pending, start] = useTransition();
  const parsed = text.trim() ? parseLockCsv(text) : { events: [], errors: [] };
  const submit = () =>
    start(async () => {
      setOut('');
      const r = await importLockEvents(pid, parsed.events, 'CSV');
      if (r.error) return setOut(r.error);
      const d = r.data!;
      setOut(`Đã nhập ${d.imported} lượt (trùng ${d.duplicates})${d.unknownRooms.length ? `, không có phòng: ${d.unknownRooms.join(', ')}` : ''}. Dấu hiệu mới: ${d.signals}.`);
      setText('');
      router.refresh();
    });
  const readFile = async (f: File | undefined) => { if (f) setText(await f.text()); };
  return (
    <details className="rounded-xl border bg-card p-4">
      <summary className="cursor-pointer font-medium">Nhập lượt mở khoá từ tệp</summary>
      <p className="mt-2 text-sm text-muted-foreground">Mỗi dòng: số phòng, giờ (dd/mm/yyyy hh:mm, giờ Việt Nam), loại thẻ (khách / nhân viên / tổng), mã thẻ. Thẻ khách mở phòng không có khách đang ở, hoặc thẻ nhân viên / thẻ tổng mở phòng trống ban đêm sẽ thành dấu hiệu.</p>
      <div className="mt-3 space-y-2">
        <FileInput label="Chọn tệp CSV" accept=".csv,text/csv,text/plain" onChange={(e) => readFile(e.target.files?.[0])} />
        <textarea aria-label="Dữ liệu thẻ phòng dạng CSV" className={`${ui.input} h-32 py-2 font-mono text-xs`} value={text} onChange={(e) => setText(e.target.value)} placeholder={'phòng,giờ,loại thẻ,mã thẻ\n201,12/12/2026 23:40,khách,C-88812'} />
        {parsed.errors.length > 0 && <p className="text-sm text-destructive">{parsed.errors.slice(0, 5).join('; ')}</p>}
        <div className="flex items-center gap-3">
          <GuardButton type="button" className={ui.primary} disabled={pending} blocked={parsed.errors.length > 0 ? 'Dữ liệu còn dòng lỗi (xem dòng báo đỏ phía trên). Sửa xong rồi nhập.' : !parsed.events.length ? 'Chưa có dòng nào để nhập. Chọn tệp CSV hoặc dán dữ liệu vào ô trên.' : false} onClick={submit}>Nhập {parsed.events.length || ''} lượt</GuardButton>
          {out && <span role="status" className="text-sm text-muted-foreground">{out}</span>}
        </div>
      </div>
    </details>
  );
}

export function ScanNow({ pid }: { pid: string }) {
  const router = useRouter();
  const [out, setOut] = useState('');
  const [pending, start] = useTransition();
  return (
    <span className="inline-flex items-center gap-2">
      <button type="button" className={ui.ghost} disabled={pending} onClick={() => start(async () => { const r = await scanIntegrity(pid); setOut(r.error ?? `Đã quét ngày ${fmtDate(r.data!.businessDate)}: ${r.data!.raised} dấu hiệu mới`); router.refresh(); })}>Quét lại ngày vừa chốt</button>
      {out && <span role="status" className="text-sm text-muted-foreground">{out}</span>}
    </span>
  );
}

export function ClearSignal({ id, room, label }: { id: string; room: string; label: string }) {
  const router = useRouter();
  const ask = useConfirm();
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  const go = async () => {
    const ok = await ask({ action: 'sec.integrity_clear', subject: `Phòng ${room} · ${label}`, details: ['Ghi rõ lý do có hoạt động (ví dụ: kỹ thuật sửa điều hoà, có phiếu công việc số …). Người báo không tự giải trình.'] });
    if (!ok?.reason) return;
    start(async () => { const r = await clearSignal(id, ok.reason!); if (r.error) setErr(r.error); else router.refresh(); });
  };
  return (
    <>
      <button type="button" disabled={pending} onClick={go} className="text-sm underline underline-offset-4 disabled:opacity-50">Giải trình</button>
      {err && <span role="alert" className="block text-xs text-destructive">{err}</span>}
    </>
  );
}
