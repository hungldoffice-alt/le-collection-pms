'use client';
import * as React from 'react';
import { Bell, BellOff } from 'lucide-react';
import { useToast } from '@/components/pms/feedback';
import { cn } from '@/lib/utils';

/**
 * Âm báo việc mới cho màn hình bếp, buồng phòng: so danh sách mã việc giữa hai lần tải (màn hình tự làm mới),
 * có mã mới thì kêu "ting-tong" và hiện thông báo. Bật/tắt và âm lượng lưu riêng từng máy (localStorage).
 * Trình duyệt chỉ cho phát tiếng sau khi người dùng chạm vào trang: bấm nút Bật âm báo một lần là đủ.
 */
type Pref = { on: boolean; vol: number };
const KEY = (scope: string) => `lc_sound_${scope}`;

let ctx: AudioContext | null = null;
function audio(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return null;
  ctx ??= new AC();
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

/** Hai nốt ngắn (E6 rồi C6), đủ nghe trong bếp ồn mà không chói */
export function playChime(vol = 0.6) {
  const a = audio();
  if (!a) return;
  const t0 = a.currentTime + 0.02;
  [[1318.5, 0], [1046.5, 0.18]].forEach(([f, d]) => {
    const o = a.createOscillator();
    const g = a.createGain();
    o.type = 'sine';
    o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t0 + d);
    g.gain.exponentialRampToValueAtTime(Math.max(0.001, vol * 0.5), t0 + d + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.6);
    o.connect(g).connect(a.destination);
    o.start(t0 + d);
    o.stop(t0 + d + 0.65);
  });
}

/** Mở khoá âm thanh (gọi trong lúc người dùng bấm): trình duyệt chỉ cho phát tiếng sau một lần chạm */
export function unlockAudio() {
  audio();
}

/** Âm báo khẩn: ba tiếng ngắn đi lên, lặp hai lần (khác hẳn tiếng "ting-tong" thường) */
export function playUrgent(vol = 0.8) {
  const a = audio();
  if (!a) return;
  const t0 = a.currentTime + 0.02;
  const notes: [number, number][] = [];
  for (const base of [0, 0.75]) [[880, 0], [1108.7, 0.16], [1318.5, 0.32]].forEach(([f, d]) => notes.push([f, base + d]));
  for (const [f, d] of notes) {
    const o = a.createOscillator();
    const g = a.createGain();
    o.type = 'triangle';
    o.frequency.value = f;
    g.gain.setValueAtTime(0.0001, t0 + d);
    g.gain.exponentialRampToValueAtTime(Math.max(0.001, vol * 0.55), t0 + d + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.14);
    o.connect(g).connect(a.destination);
    o.start(t0 + d);
    o.stop(t0 + d + 0.16);
  }
}

/** resetKey: bộ lọc đang xem (cơ sở, quầy…); đổi bộ lọc thì không coi là việc mới */
export function NewWorkAlert({ ids, scope, label, resetKey = '', className, compact }: { /** Điện thoại chỉ hiện biểu tượng để vừa một hàng nút */ compact?: boolean; ids: string[]; scope: 'kitchen' | 'hk'; /** Câu thông báo, {n} là số việc mới */ label: string; resetKey?: string; className?: string }) {
  const toast = useToast();
  const [pref, setPref] = React.useState<Pref>({ on: false, vol: 0.6 });
  const prev = React.useRef<Set<string> | null>(null);
  const prevReset = React.useRef(resetKey);

  React.useEffect(() => {
    try {
      const raw = localStorage.getItem(KEY(scope));
      if (raw) setPref({ on: false, vol: 0.6, ...JSON.parse(raw) });
    } catch { /* bỏ qua */ }
    // Mở khoá âm thanh ở lần chạm đầu tiên sau khi tải lại trang
    const unlock = () => { audio(); };
    document.addEventListener('pointerdown', unlock, { once: true });
    return () => document.removeEventListener('pointerdown', unlock);
  }, [scope]);

  const save = (p: Pref) => {
    setPref(p);
    try { localStorage.setItem(KEY(scope), JSON.stringify(p)); } catch { /* bỏ qua */ }
  };

  const key = ids.join('|');
  React.useEffect(() => {
    const now = new Set(ids);
    const before = prevReset.current === resetKey ? prev.current : null;
    prev.current = now;
    prevReset.current = resetKey;
    if (!before) return; // lần tải đầu: không kêu
    const fresh = ids.filter((x) => !before.has(x)).length;
    if (!fresh) return;
    if (pref.on) playChime(pref.vol);
    toast.info(label.replace('{n}', String(fresh)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, resetKey]);

  return (
    <div className={cn('flex items-center gap-2 text-sm', className)}>
      <button
        type="button"
        aria-pressed={pref.on}
        onClick={() => { const p = { ...pref, on: !pref.on }; save(p); if (p.on) playChime(p.vol); }}
        className={cn('inline-flex h-11 items-center gap-1.5 rounded-md border px-3 font-medium lg:h-9', pref.on ? 'border-primary/40 bg-primary/10 text-primary' : 'text-muted-foreground')}
      >
        {pref.on ? <Bell className="size-4" aria-hidden /> : <BellOff className="size-4" aria-hidden />}
        <span className={cn(compact && 'max-sm:sr-only')}>{pref.on ? 'Âm báo: bật' : 'Âm báo: tắt'}</span>
      </button>
      {pref.on && (
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <span className="sr-only sm:not-sr-only">Âm lượng</span>
          <input type="range" min={0.1} max={1} step={0.1} value={pref.vol} onChange={(e) => save({ ...pref, vol: Number(e.target.value) })} onPointerUp={() => playChime(pref.vol)} className="w-24 accent-[hsl(var(--primary))]" aria-label="Âm lượng âm báo" />
        </label>
      )}
    </div>
  );
}
