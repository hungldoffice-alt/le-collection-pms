'use client';
import * as React from 'react';
import { Check, Circle, Loader2, XCircle } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Tiến trình cho thao tác dài (kiểm toán đêm, thêm cơ sở…): danh sách bước, bước đang chạy quay, xong thì hiện bảng kết quả.
 * Máy chủ chạy trọn trong một giao dịch nên không báo từng bước: các bước chạy theo thời gian ước tính,
 * bước cuối giữ trạng thái "đang chạy" tới khi máy chủ trả lời thật. Lỗi thì dừng ở bước đang chạy và hiện lý do;
 * vì cả giao dịch bị huỷ nên dữ liệu không thay đổi.
 *
 * const task = useLongTask();
 * const r = await task.run({ steps: [{ label: 'Ghi tiền phòng', ms: 1500 }, …], run: () => runNightAudit(…) });
 * {task.view}
 */
export type TaskStep = { label: string; ms?: number };
type State = 'idle' | 'running' | 'done' | 'error';

export function useLongTask() {
  const [steps, setSteps] = React.useState<TaskStep[]>([]);
  const [at, setAt] = React.useState(0);
  const [state, setState] = React.useState<State>('idle');
  const [error, setError] = React.useState('');
  const [result, setResult] = React.useState<React.ReactNode>(null);
  const [started, setStarted] = React.useState(0);
  const [now, setNow] = React.useState(0);
  const timers = React.useRef<number[]>([]);

  React.useEffect(() => () => timers.current.forEach((t) => window.clearTimeout(t)), []);
  React.useEffect(() => {
    if (state !== 'running') return;
    const t = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(t);
  }, [state]);

  const run = React.useCallback(async <T,>(o: { steps: TaskStep[]; run: () => Promise<{ error?: string; data?: T }>; result?: (data: T) => React.ReactNode }) => {
    timers.current.forEach((t) => window.clearTimeout(t));
    timers.current = [];
    setSteps(o.steps);
    setAt(0);
    setError('');
    setResult(null);
    setState('running');
    setStarted(Date.now());
    setNow(Date.now());
    let acc = 0;
    o.steps.slice(0, -1).forEach((s, i) => {
      acc += s.ms ?? 1200;
      timers.current.push(window.setTimeout(() => setAt((x) => Math.max(x, i + 1)), acc));
    });
    let r: { error?: string; data?: T };
    try {
      r = await o.run();
    } catch {
      r = { error: 'Mất kết nối hoặc máy chủ lỗi. Thao tác chưa được lưu, thử lại sau ít phút.' };
    }
    timers.current.forEach((t) => window.clearTimeout(t));
    if (r.error) {
      setError(r.error);
      setState('error');
    } else {
      setAt(o.steps.length);
      setResult(o.result && r.data !== undefined ? o.result(r.data) : null);
      setState('done');
    }
    return r;
  }, []);

  const reset = React.useCallback(() => setState('idle'), []);
  const secs = Math.max(0, Math.round((now - started) / 1000));

  const view =
    state === 'idle' ? null : (
      <div className="space-y-3" aria-live="polite">
        <ol className="space-y-2">
          {steps.map((s, i) => {
            const st = state === 'error' && i === at ? 'error' : i < at || state === 'done' ? 'done' : i === at ? 'run' : 'wait';
            return (
              <li key={s.label} className={cn('flex items-center gap-2.5 text-sm', st === 'wait' && 'text-muted-foreground')}>
                {st === 'done' && <Check className="size-4 shrink-0 text-success" aria-hidden />}
                {st === 'run' && <Loader2 className="size-4 shrink-0 animate-spin text-primary" aria-hidden />}
                {st === 'error' && <XCircle className="size-4 shrink-0 text-destructive" aria-hidden />}
                {st === 'wait' && <Circle className="size-4 shrink-0" aria-hidden />}
                <span className={cn(st === 'run' && 'font-medium')}>{s.label}</span>
                <span className="sr-only">{st === 'done' ? 'xong' : st === 'run' ? 'đang chạy' : st === 'error' ? 'lỗi' : 'chờ'}</span>
              </li>
            );
          })}
        </ol>
        {state === 'running' && <p className="text-xs text-muted-foreground">Đang chạy {secs} giây. Không đóng trang cho tới khi xong.</p>}
        {state === 'error' && (
          <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-sm">
            <p className="font-medium text-destructive">Chưa thực hiện được</p>
            <p className="mt-0.5">{error}</p>
            <p className="mt-1 text-xs text-muted-foreground">Dữ liệu chưa thay đổi. Xử lý lỗi trên rồi chạy lại.</p>
          </div>
        )}
        {state === 'done' && result}
      </div>
    );

  return { run, view, state, reset };
}

/** Bảng kết quả gọn: nhãn – giá trị */
export function ResultTable({ rows }: { rows: [string, React.ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 rounded-lg bg-success/10 p-3 text-sm">
      {rows.map(([k, v]) => (
        <React.Fragment key={k}>
          <dt className="text-muted-foreground">{k}</dt>
          <dd className="text-right font-medium tabular-nums">{v}</dd>
        </React.Fragment>
      ))}
    </dl>
  );
}
