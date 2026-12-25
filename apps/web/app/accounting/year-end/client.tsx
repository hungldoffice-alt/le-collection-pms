'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { vnd } from '@/lib/api';
import { useConfirm } from '@/components/pms/confirm';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { closeYear, postRetained, verifyYear, type VerifyResult } from './actions';

/** Khoá sổ năm: hỏi lại mức 3 (gõ lại năm); có lệch kho thì phải xác nhận và ghi giải trình */
export function CloseYear({ year, variances, blocked }: { year: number; variances: number; blocked: boolean }) {
  const ask = useConfirm();
  const [ack, setAck] = useState(false);
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  const needNote = variances > 0;
  return (
    <div className="space-y-2 rounded-lg border border-border p-3">
      {needNote && (
        <div className="space-y-2 text-sm">
          <label className="flex items-start gap-2"><input type="checkbox" className="mt-1" checked={ack} onChange={(e) => setAck(e.target.checked)} /> Tôi đã xem chênh lệch giữa sổ cái và thẻ kho ở trên và chấp nhận chuyển số như hiện tại</label>
          <label className="block text-xs">Giải trình (ít nhất 10 ký tự, lưu cùng bản chốt)
            <textarea className={cn(ui.input, 'h-16')} value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
          </label>
        </div>
      )}
      <GuardButton
        className={ui.danger}
        disabled={busy}
        blocked={blocked ? 'Xử lý hết các điểm chặn ở trên trước khi khoá sổ năm.' : needNote && !ack ? 'Tích ô đã xem chênh lệch trước khi khoá sổ.' : null}
        missing={[needNote && note.trim().length < 10 && 'giải trình (ít nhất 10 ký tự)']}
        onClick={async () => {
          const ok = await ask({ action: 'gl.year_close', subject: `Năm tài chính ${year}`, typeToConfirm: String(year), details: ['Chốt số dư đầu năm sau theo từng tài khoản, cơ sở, đối tượng', 'Ghi bút toán chuyển 4212 sang 4211 ngày đầu năm sau (nếu tháng đó còn mở)', 'Sau khi khoá không mở lại được tháng nào của năm này; sai sót điều chỉnh vào năm sau'] });
          if (!ok) return;
          start(async () => setErr((await closeYear(year, ack, note)).error));
        }}
      >
        {busy ? 'Đang khoá sổ năm…' : `Khoá sổ năm ${year}`}
      </GuardButton>
      {blocked && <p className="text-xs text-muted-foreground">Xử lý hết các điểm chặn ở trên trước khi khoá sổ năm.</p>}
      {err && <p className="text-sm text-destructive">{err}</p>}
    </div>
  );
}

export function VerifyYear({ year }: { year: number }) {
  const [res, setRes] = useState<VerifyResult>();
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  return (
    <div className="space-y-2">
      <button className={ui.ghost} disabled={busy} onClick={() => start(async () => { const r = await verifyYear(year); setErr(r.error); setRes(r.result); })}>{busy ? 'Đang kiểm…' : 'Kiểm lại với sổ cái hiện tại'}</button>
      {err && <p className="text-sm text-destructive">{err}</p>}
      {res && res.ok && <p className="text-sm text-success">Khớp: số dư sổ cái tại ngày cuối năm vẫn đúng bằng bảng đã chốt.</p>}
      {res && !res.ok && (
        <div className="space-y-1 text-sm">
          <p className="text-destructive">Không khớp: sổ cái của năm đã khoá có thay đổi sau khi chốt.</p>
          <ul className="text-xs">{res.diffs.map((d, i) => <li key={i}>TK {d.account} {d.propertyId ?? 'chung'} {d.partner ?? ''}: chốt {vnd(d.snapshot)}, nay {vnd(d.now)}</li>)}</ul>
        </div>
      )}
    </div>
  );
}

export function RetainedButton({ year }: { year: number }) {
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  return (
    <span className="inline-flex items-center gap-2">
      <button className={ui.small} disabled={busy} onClick={() => start(async () => setErr((await postRetained(year)).error))}>Ghi bút toán chuyển 4212 → 4211</button>
      {err && <span className="text-xs text-destructive">{err}</span>}
    </span>
  );
}
