'use client';
import { useEffect, useState } from 'react';
import { currentCheckpoint } from './actions';

/** Màn hình đặt tại quầy / phòng nhân viên: mã 6 số đổi mỗi phút, tự lấy mã mới khi hết giờ */
export function CheckpointDisplay({ pid }: { pid: string }) {
  const [code, setCode] = useState('');
  const [left, setLeft] = useState(0);
  const [err, setErr] = useState('');
  useEffect(() => {
    let alive = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const load = async () => {
      const r = await currentCheckpoint(pid);
      if (!alive) return;
      if (r.error) { setErr(r.error); timer = setTimeout(load, 15_000); return; }
      setErr('');
      setCode(r.code!);
      setLeft(r.secondsLeft!);
      timer = setTimeout(load, Math.max(1, r.secondsLeft!) * 1000 + 300);
    };
    void load();
    const tick = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => { alive = false; if (timer) clearTimeout(timer); clearInterval(tick); };
  }, [pid]);
  return (
    <div className="flex flex-col items-center gap-4 py-10">
      <p className="text-lg text-muted-foreground">Mã điểm chấm công</p>
      <p className="font-mono text-7xl font-semibold tracking-[0.3em] tabular-nums" aria-live="polite">{code || '······'}</p>
      <p className="text-sm text-muted-foreground tabular-nums">Đổi mã sau {left} giây</p>
      {err && <p role="alert" className="text-sm text-destructive">{err}</p>}
    </div>
  );
}
