'use client';
import { useState, useTransition } from 'react';
import { ackAlert } from './actions';

/** Đánh dấu đã xử lý cảnh báo, kèm ghi chú đã kiểm tra gì */
export function AckButton({ id }: { id: string }) {
  const [note, setNote] = useState('');
  const [err, setErr] = useState<string>();
  const [busy, start] = useTransition();
  return (
    <div className="flex flex-wrap items-center gap-2">
      <input value={note} onChange={(e) => setNote(e.target.value)} name="note" placeholder="Đã kiểm tra gì (không bắt buộc)" aria-label="Đã kiểm tra gì (không bắt buộc)" className="w-56 rounded-md border border-border px-2 py-1 text-xs" />
      <button
        disabled={busy}
        onClick={() => start(async () => setErr((await ackAlert(id, note)).error))}
        className="rounded-md border border-border px-3 py-1 text-xs font-medium hover:bg-muted disabled:opacity-50"
      >
        Đã xử lý
      </button>
      {err && <span className="text-xs text-destructive">{err}</span>}
    </div>
  );
}
