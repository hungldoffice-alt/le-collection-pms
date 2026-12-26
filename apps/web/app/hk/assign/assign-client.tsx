'use client';
import { useMemo, useState, useTransition } from 'react';
import { Check, Sparkles, UserRound, X } from 'lucide-react';
import type { HkRoom, HkStaff } from '@/lib/api';
import { useCan } from '@/components/pms/access';
import { cn } from '@/lib/utils';
import { assignRooms, setDeepClean } from '../actions';
import { FRONT, HK, QueueBadges } from '../room-card';
import { AutoBalance } from './auto-balance';

const NEEDS = (r: HkRoom) => r.hkStatus === 'DIRTY' || r.hkStatus === 'CLEANING' || r.frontStatus === 'DUE_OUT' || r.frontStatus === 'DUE_OUT_ARRIVAL';
const initials = (n: string) => n.trim().split(/\s+/).slice(-2).map((w) => w[0]).join('').toUpperCase();

export function AssignClient({ propertyId, rooms, staff }: { propertyId: string; rooms: HkRoom[]; staff: HkStaff[] }) {
  const can = useCan();
  const allowed = can('HK.ASSIGN', propertyId);
  const [filter, setFilter] = useState<string>('all');
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [to, setTo] = useState<string>(staff[0]?.id ?? '');
  const [pending, start] = useTransition();
  const [err, setErr] = useState('');

  const shown = useMemo(
    () => rooms.filter((r) => (filter === 'all' ? true : filter === 'none' ? !r.assignedTo : filter === 'todo' ? NEEDS(r) && !r.assignedTo : r.assignedTo?.id === filter)),
    [rooms, filter],
  );
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rooms) if (r.assignedTo) m.set(r.assignedTo.id, (m.get(r.assignedTo.id) ?? 0) + 1);
    return m;
  }, [rooms]);
  // Phase 121: tổng điểm công phòng chưa xong của mỗi người
  const credits = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of rooms) if (r.assignedTo && r.taskType) m.set(r.assignedTo.id, (m.get(r.assignedTo.id) ?? 0) + (r.credits ?? 0));
    return m;
  }, [rooms]);
  const unassignedTodo = rooms.filter((r) => NEEDS(r) && !r.assignedTo && r.frontStatus !== 'OUT_OF_ORDER');
  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const numbers = (ids: string[]) => rooms.filter((r) => ids.includes(r.id)).map((r) => r.number);

  const run = (userId: string | null, ids: string[]) =>
    start(async () => {
      setErr('');
      const who = staff.find((s) => s.id === userId)?.fullName;
      const r = await assignRooms(propertyId, ids, userId, who, numbers(ids));
      if (r.error) setErr(r.error);
      else setSel(new Set());
    });

  const deepClean = (due: boolean) =>
    start(async () => {
      setErr('');
      const r = await setDeepClean([...sel], due);
      if (r.error) setErr(r.error);
      else setSel(new Set());
    });

  const chip = (key: string, label: string, n?: number) => (
    <button key={key} type="button" onClick={() => setFilter(key)} aria-pressed={filter === key} className={cn('inline-flex h-11 shrink-0 items-center gap-1.5 rounded-full px-4 text-sm font-medium transition-colors', filter === key ? 'bg-card text-foreground shadow-card ring-1 ring-border' : 'text-muted-foreground hover:text-foreground')}>
      {label}
      {n !== undefined && <span className="font-normal tabular-nums">{n}</span>}
    </button>
  );

  return (
    <div className="space-y-4 pb-28 lg:pb-0">
      <section aria-label="Nhân viên" className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
        {staff.length === 0 && <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground sm:col-span-2 xl:col-span-4">Cơ sở chưa có tài khoản buồng phòng. Thêm ở Hệ thống, Người dùng (vai trò hoặc chức danh Buồng phòng).</p>}
        {staff.map((s) => (
          <button key={s.id} type="button" onClick={() => setFilter(filter === s.id ? 'all' : s.id)} className={cn('flex min-h-16 items-center gap-3 rounded-xl border bg-card p-3 text-left transition-colors hover:border-brand-secondary', filter === s.id && 'border-brand-secondary bg-brand-secondary/10')}>
            <span className="grid size-10 shrink-0 place-items-center rounded-full bg-brand-secondary/10 text-sm font-semibold text-brand-secondary">{initials(s.fullName)}</span>
            <span className="min-w-0 flex-1">
              <span className="block truncate font-medium">{s.fullName}</span>
              <span className="text-sm text-muted-foreground"><span className="tabular-nums">{counts.get(s.id) ?? s.rooms}</span> phòng · còn <span className="tabular-nums">{s.todo}</span> cần dọn · <span className="tabular-nums">{credits.get(s.id) ?? 0}</span> điểm</span>
            </span>
          </button>
        ))}
      </section>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <nav aria-label="Lọc phòng" className="-mx-4 flex overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
          <div className="inline-flex gap-1 rounded-full bg-secondary p-1">
            {chip('all', 'Tất cả', rooms.length)}
            {chip('todo', 'Cần dọn chưa giao', unassignedTodo.length)}
            {chip('none', 'Chưa giao', rooms.filter((r) => !r.assignedTo).length)}
          </div>
        </nav>
        {staff.length > 0 && <AutoBalance propertyId={propertyId} allowed={allowed} />}
      </div>
      {err && <p role="alert" className="rounded-md border border-destructive/40 bg-destructive/5 p-3 text-sm text-destructive">{err}</p>}

      <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3 md:grid-cols-4 xl:grid-cols-6" aria-label="Sơ đồ phòng theo ưu tiên">
        {shown.map((r) => {
          const on = sel.has(r.id);
          const urgent = r.priority <= 2 && NEEDS(r);
          return (
            <li key={r.id}>
              <button
                type="button"
                disabled={!allowed}
                aria-pressed={on}
                onClick={() => toggle(r.id)}
                className={cn('relative flex h-full min-h-28 w-full flex-col rounded-xl border border-l-4 bg-card p-3 text-left transition-shadow', HK[r.hkStatus].edge, on ? 'ring-2 ring-primary' : 'hover:shadow-card', !allowed && 'cursor-default')}
              >
                <span className="flex items-start justify-between gap-2">
                  <span className="font-display text-2xl font-semibold leading-none tabular-nums">{r.number}</span>
                  {on ? <Check className="size-5 text-primary" /> : urgent && <span className="rounded-full bg-brand-secondary/10 px-2 py-0.5 text-xs font-semibold text-brand-secondary">Gấp</span>}
                </span>
                <span className="mt-1 text-xs text-muted-foreground">{r.roomType}</span>
                <span className="mt-1"><QueueBadges r={r} /></span>
                <span className="mt-auto flex flex-wrap items-center gap-1 pt-2">
                  <span className={cn('rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset', HK[r.hkStatus].cls)}>{HK[r.hkStatus].label}</span>
                  <span className="text-xs text-muted-foreground">{FRONT[r.frontStatus]}</span>
                </span>
                <span className={cn('mt-1 flex items-center gap-1 text-xs', r.assignedTo ? 'text-foreground' : 'text-faint')}>
                  <UserRound className="size-3.5" />
                  <span className="truncate">{r.assignedTo?.name ?? 'Chưa giao'}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
      {shown.length === 0 && <p className="rounded-xl border border-dashed p-6 text-center text-sm text-muted-foreground">Không có phòng nào trong bộ lọc này.</p>}

      {allowed && sel.size > 0 && (
        <div className="fixed inset-x-0 bottom-[calc(var(--lc-bottom-nav)+env(safe-area-inset-bottom))] z-40 border-t border-border bg-card/80 px-4 py-3 backdrop-blur-md lg:sticky lg:inset-x-auto lg:bottom-4 lg:rounded-xl lg:border lg:shadow-float">
          <div className="mx-auto flex max-w-4xl flex-wrap items-center gap-2">
            <span className="text-sm font-medium"><span className="tabular-nums">{sel.size}</span> phòng đã chọn</span>
            <select value={to} onChange={(e) => setTo(e.target.value)} aria-label="Giao cho" className="h-11 min-w-0 flex-1 rounded-md border border-input bg-secondary px-3 text-base lg:text-[15px]">
              {staff.map((s) => <option key={s.id} value={s.id}>{s.fullName} ({counts.get(s.id) ?? 0} phòng)</option>)}
            </select>
            <button type="button" disabled={pending || !to} onClick={() => run(to, [...sel])} className="inline-flex h-11 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary-hover disabled:opacity-50">Giao {sel.size} phòng</button>
            <button type="button" disabled={pending} onClick={() => run(null, [...sel])} className="inline-flex h-11 items-center rounded-md border bg-card px-3 text-sm hover:bg-muted disabled:opacity-50">Bỏ giao</button>
            {rooms.some((r) => sel.has(r.id) && !r.deepCleanDue) ? (
              <button type="button" disabled={pending} onClick={() => deepClean(true)} className="inline-flex h-11 items-center gap-1.5 rounded-md border bg-card px-3 text-sm hover:bg-muted disabled:opacity-50"><Sparkles className="size-4" />Cần tổng vệ sinh</button>
            ) : (
              <button type="button" disabled={pending} onClick={() => deepClean(false)} className="inline-flex h-11 items-center gap-1.5 rounded-md border bg-card px-3 text-sm hover:bg-muted disabled:opacity-50">Bỏ tổng vệ sinh</button>
            )}
            <button type="button" onClick={() => setSel(new Set())} aria-label="Bỏ chọn" className="grid size-11 place-items-center rounded-md text-muted-foreground hover:bg-muted"><X className="size-4" /></button>
          </div>
        </div>
      )}
    </div>
  );
}
