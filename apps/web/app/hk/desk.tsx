'use client';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { ArrowDown, ArrowUp, Camera, Check, KeyRound, LayoutGrid, MessageSquare, Rows3, Search, Wrench, X } from 'lucide-react';
import { LOCK_FAULT_LABEL, type LockFaultKind } from '@lc/shared';
import type { HkBoard, HkRoom, HkStaff } from '@/lib/api';
import { useCan } from '@/components/pms/access';
import { buttonVariants } from '@/components/ui/button';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { EmptyState } from '@/components/pms/layout';
import { cn } from '@/lib/utils';
import { ui } from '@/lib/ui';
import { assignRooms, bulkHkStatus, setHkStatus } from './actions';
import { FRONT, HK, RoomCard, TASK_SHORT } from './room-card';
import { HK_VIEW_COOKIE, type HkView } from './desk-prefs';

/**
 * Buồng phòng bản web (13/12/2026, anh Hưng: "Mục Buồng phòng chuyển thành bản web").
 * Chỉ hiện từ màn hình 1024px trở lên; điện thoại vẫn dùng danh sách thẻ một cột như cũ (page.tsx).
 * - Hai dạng xem: Sơ đồ (ô phòng theo tầng / khu) và Bảng (lọc, sắp xếp). Dạng xem nhớ trong cookie lc_hk_view,
 *   cách sắp xếp nhớ trong trình duyệt.
 * - Bấm phòng: ngăn bên phải đủ thao tác như thẻ trên điện thoại (đổi trạng thái có Hoàn tác, chụp kiểm tra,
 *   báo lỗi, đồ thất lạc, ảnh phòng).
 * - Chọn nhiều phòng: Dọn xong, Kiểm đạt, Giao cho nhân viên. Nút chỉ hiện khi tài khoản có quyền; máy chủ kiểm lại từng phòng.
 * - Phím tắt: / tìm, V đổi dạng xem, 1–6 lọc, 0 bỏ lọc, A chọn hết, Esc bỏ chọn.
 */
type Filter = 'DIRTY' | 'CLEANING' | 'CLEAN' | 'INSPECTED' | 'OOO' | 'REQUEST';
type SortKey = 'priority' | 'number' | 'type' | 'hk' | 'front' | 'eta' | 'assignee' | 'credits';
const SORT_STORE = 'lc_hk_sort';
const HK_RANK: Record<HkRoom['hkStatus'], number> = { DIRTY: 0, CLEANING: 1, CLEAN: 2, INSPECTED: 3, OUT_OF_SERVICE: 4, OUT_OF_ORDER: 5 };
const FRONT_RANK: Record<HkRoom['frontStatus'], number> = { DUE_OUT_ARRIVAL: 0, DUE_OUT: 1, ARRIVAL: 2, OCCUPIED: 3, VACANT: 4, OUT_OF_ORDER: 5 };
const NEXT: Partial<Record<HkRoom['hkStatus'], { to: string; label: string }>> = {
  DIRTY: { to: 'CLEANING', label: 'Bắt đầu dọn' },
  CLEANING: { to: 'CLEAN', label: 'Dọn xong' },
  CLEAN: { to: 'INSPECTED', label: 'Kiểm đạt' },
};

/** Tầng / khu từ số phòng: 101 → Tầng 1, A701 → Tầng A7, VJ-01 → Khu VJ. Không đoán được thì "Khác". */
export function floorOf(number: string): string {
  const n = number.trim().toUpperCase();
  const m = /^([A-Z]*)(\d{3,})$/.exec(n);
  if (m) return `Tầng ${m[1]}${m[2].slice(0, -2)}`;
  const k = /^([A-Z]+)[-\s_.]?\d+$/.exec(n);
  if (k) return `Khu ${k[1]}`;
  return 'Khác';
}

const matches = (r: HkRoom, f: Filter | null) =>
  !f ? true : f === 'REQUEST' ? !!r.requests?.length : f === 'OOO' ? r.hkStatus === 'OUT_OF_ORDER' || r.hkStatus === 'OUT_OF_SERVICE' : r.hkStatus === f;

export function HkDesk({ board, propertyId, onlyMine, initialView, initialFilter, staff, canInspect, canLost, canCheck }: {
  board: HkBoard;
  propertyId: string;
  onlyMine: boolean;
  initialView: HkView;
  initialFilter: Filter | null;
  staff: HkStaff[];
  canInspect: boolean;
  canLost: boolean;
  canCheck: boolean;
}) {
  const can = useCan();
  const router = useRouter();
  const canStatus = can('HK.STATUS', propertyId);
  const canAssign = can('HK.ASSIGN', propertyId) && staff.length > 0;
  const canBulk = canStatus || canAssign;
  const [view, setViewState] = useState<HkView>(initialView);
  const [filter, setFilter] = useState<Filter | null>(initialFilter);
  const [q, setQ] = useState('');
  const [who, setWho] = useState<string>('all');
  const [sort, setSort] = useState<{ key: SortKey; desc: boolean }>({ key: 'priority', desc: false });
  const [sel, setSel] = useState<Set<string>>(new Set());
  const [openId, setOpenId] = useState<string | null>(null);
  const [to, setTo] = useState<string>(staff[0]?.id ?? '');
  const [pending, start] = useTransition();
  const [err, setErr] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const rooms = board.rooms;

  useEffect(() => {
    try {
      const raw = localStorage.getItem(SORT_STORE);
      if (raw) setSort((s) => ({ ...s, ...JSON.parse(raw) }));
    } catch { /* bỏ qua */ }
  }, []);
  const setView = (v: HkView) => {
    setViewState(v);
    document.cookie = `${HK_VIEW_COOKIE}=${v}; path=/; max-age=31536000; samesite=lax`;
  };
  const sortBy = (key: SortKey) =>
    setSort((s) => {
      const next = { key, desc: s.key === key ? !s.desc : false };
      try { localStorage.setItem(SORT_STORE, JSON.stringify(next)); } catch { /* bỏ qua */ }
      return next;
    });

  // Bỏ chọn những phòng không còn trên bảng (đổi cơ sở, phạm vi, phòng được giao đi)
  useEffect(() => {
    setSel((s) => {
      const ids = new Set(rooms.map((r) => r.id));
      const n = new Set([...s].filter((x) => ids.has(x)));
      return n.size === s.size ? s : n;
    });
  }, [rooms]);

  const people = useMemo(() => {
    const m = new Map<string, string>();
    for (const s of staff) m.set(s.id, s.fullName);
    for (const r of rooms) if (r.assignedTo) m.set(r.assignedTo.id, r.assignedTo.name);
    return [...m].sort((a, b) => a[1].localeCompare(b[1], 'vi'));
  }, [rooms, staff]);

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = rooms.filter(
      (r) =>
        matches(r, filter) &&
        (who === 'all' || (who === 'none' ? !r.assignedTo : r.assignedTo?.id === who)) &&
        (!needle || [r.number, r.roomType, r.guest ?? '', r.assignedTo?.name ?? ''].some((x) => x.toLowerCase().includes(needle))),
    );
    if (sort.key === 'priority') return sort.desc ? [...list].reverse() : list;
    const val = (r: HkRoom): string | number => {
      switch (sort.key) {
        case 'number': return r.number;
        case 'type': return r.roomType;
        case 'hk': return HK_RANK[r.hkStatus];
        case 'front': return FRONT_RANK[r.frontStatus];
        case 'eta': return r.arrival?.eta ?? '99:99';
        case 'assignee': return r.assignedTo?.name ?? '￿';
        case 'credits': return r.credits ?? 0;
        default: return 0;
      }
    };
    const out = [...list].sort((a, b) => {
      const x = val(a), y = val(b);
      const c = typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'vi', { numeric: true });
      return c || a.number.localeCompare(b.number, 'vi', { numeric: true });
    });
    return sort.desc ? out.reverse() : out;
  }, [rooms, filter, who, q, sort]);

  const groups = useMemo(() => {
    const m = new Map<string, HkRoom[]>();
    for (const r of [...shown].sort((a, b) => a.number.localeCompare(b.number, 'vi', { numeric: true }))) {
      const f = floorOf(r.number);
      m.set(f, [...(m.get(f) ?? []), r]);
    }
    return [...m];
  }, [shown]);

  const toggle = (id: string) => setSel((s) => { const n = new Set(s); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const picked = rooms.filter((r) => sel.has(r.id));
  const toClean = picked.filter((r) => r.hkStatus === 'DIRTY' || r.hkStatus === 'CLEANING');
  const toInspect = picked.filter((r) => r.hkStatus === 'CLEAN');
  const allShownPicked = shown.length > 0 && shown.every((r) => sel.has(r.id));

  const bulk = (status: 'CLEAN' | 'INSPECTED', list: HkRoom[]) =>
    start(async () => {
      setErr('');
      const res = await bulkHkStatus(list.map((r) => ({ id: r.id, number: r.number })), status);
      if (res.error) setErr(res.error);
      setSel(new Set((res.failed ?? []).map((f) => rooms.find((r) => r.number === f.number)?.id).filter((x): x is string => !!x)));
      router.refresh();
    });
  const assign = (userId: string | null) =>
    start(async () => {
      setErr('');
      const res = await assignRooms(propertyId, picked.map((r) => r.id), userId, people.find(([id]) => id === userId)?.[1], picked.map((r) => r.number));
      if (res.error) setErr(res.error);
      else { setSel(new Set()); router.refresh(); }
    });
  const quick = (r: HkRoom) => {
    const a = NEXT[r.hkStatus];
    if (!a) return;
    // Phòng bắt buộc chụp kiểm tra trước khi dọn: mở ngăn chi tiết để chụp rồi mới đổi
    if (r.precleanRequired && a.to !== 'INSPECTED') { setOpenId(r.id); return; }
    start(async () => {
      setErr('');
      const res = await setHkStatus(r.id, a.to, r.number, r.hkStatus);
      if (res.code === 'PRECLEAN_CHECK_REQUIRED') setOpenId(r.id);
      else if (res.error) setErr(`Phòng ${r.number}: ${res.error}`);
      router.refresh();
    });
  };
  const quickAllowed = (r: HkRoom) => canStatus && !!NEXT[r.hkStatus] && (canInspect || r.hkStatus !== 'CLEAN');

  // Phím tắt (chỉ màn hình rộng, không gõ trong ô nhập, không có hộp thoại đang mở, không kèm Ctrl/Alt/⌘)
  const keys = useRef({ shown, canBulk, view });
  keys.current = { shown, canBulk, view };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || !window.matchMedia('(min-width: 1024px)').matches) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"]')) return;
      const F: Record<string, Filter> = { '1': 'DIRTY', '2': 'CLEANING', '3': 'CLEAN', '4': 'INSPECTED', '5': 'OOO', '6': 'REQUEST' };
      if (e.key === '/') { e.preventDefault(); search.current?.focus(); }
      else if (e.key === 'v' || e.key === 'V') setView(keys.current.view === 'grid' ? 'table' : 'grid');
      else if (F[e.key]) setFilter((f) => (f === F[e.key] ? null : F[e.key]));
      else if (e.key === '0') setFilter(null);
      else if ((e.key === 'a' || e.key === 'A') && keys.current.canBulk) setSel(new Set(keys.current.shown.map((r) => r.id)));
      else if (e.key === 'Escape') setSel(new Set());
      else return;
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const open = rooms.find((r) => r.id === openId) ?? null;
  const asked = rooms.filter((r) => r.requests?.length).length;
  const ooo = rooms.filter((r) => r.hkStatus === 'OUT_OF_ORDER' || r.hkStatus === 'OUT_OF_SERVICE').length;
  const tiles: [Filter, string, number, string, string][] = [
    ['DIRTY', 'Bẩn', board.summary.dirty, 'text-room-dirty', '1'],
    ['CLEANING', 'Đang dọn', board.summary.cleaning, 'text-warning', '2'],
    ['CLEAN', 'Sạch', board.summary.clean, 'text-room-clean', '3'],
    ['INSPECTED', 'Đã kiểm', board.summary.inspected, 'text-room-inspected', '4'],
    ['OOO', 'Hỏng, tạm ngừng', ooo, 'text-room-ooo', '5'],
    ['REQUEST', 'Khách yêu cầu', asked, 'text-brand-secondary', '6'],
  ];
  const scope = (all: boolean) => `/hk?${new URLSearchParams({ property: propertyId, ...(all ? { all: '1' } : {}) })}`;
  const th = (key: SortKey, label: string, cls?: string) => (
    <th className={cn('h-10 whitespace-nowrap px-3 text-left align-middle text-xs font-medium text-muted-foreground', cls)} aria-sort={sort.key === key ? (sort.desc ? 'descending' : 'ascending') : 'none'}>
      <button type="button" onClick={() => sortBy(key)} className="inline-flex items-center gap-1 hover:text-foreground">
        {label}
        {sort.key === key && (sort.desc ? <ArrowDown className="size-3" aria-hidden /> : <ArrowUp className="size-3" aria-hidden />)}
      </button>
    </th>
  );

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-6 gap-3">
        {tiles.map(([f, label, n, c, key]) => (
          <button key={f} type="button" onClick={() => setFilter((x) => (x === f ? null : f))} aria-pressed={filter === f} title={`Phím ${key}`} className={cn('rounded-xl border bg-card px-4 py-3 text-left shadow-sm transition-colors hover:bg-muted/40', filter === f && 'border-primary ring-1 ring-primary')}>
            <div className={cn('text-2xl font-semibold tabular-nums', c)}>{n}</div>
            <div className="text-sm text-muted-foreground">{label}</div>
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1 text-sm font-medium">
          <Link href={scope(false)} aria-current={onlyMine ? 'page' : undefined} className={cn('flex h-9 items-center justify-center rounded-md px-3', onlyMine ? 'bg-card shadow-sm' : 'text-muted-foreground hover:text-foreground')}>Phòng của tôi</Link>
          <Link href={scope(true)} aria-current={!onlyMine ? 'page' : undefined} className={cn('flex h-9 items-center justify-center rounded-md px-3', !onlyMine ? 'bg-card shadow-sm' : 'text-muted-foreground hover:text-foreground')}>Tất cả phòng</Link>
        </div>
        <label className="relative w-80">
          <span className="sr-only">Tìm phòng</span>
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden />
          <input ref={search} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { setQ(''); e.currentTarget.blur(); } }} placeholder="Tìm phòng, khách, người dọn" className={cn(ui.input, 'pl-9')} />
        </label>
        {people.length > 0 && (
          <select value={who} onChange={(e) => setWho(e.target.value)} className={cn(ui.input, 'w-56')} aria-label="Lọc theo người dọn">
            <option value="all">Mọi người dọn</option>
            <option value="none">Chưa giao</option>
            {people.map(([id, name]) => <option key={id} value={id}>{name}</option>)}
          </select>
        )}
        {(filter || q || who !== 'all') && (
          <button type="button" className="text-sm text-muted-foreground underline underline-offset-4" onClick={() => { setFilter(null); setQ(''); setWho('all'); }}>Bỏ lọc</button>
        )}
        <div className="ml-auto flex items-center gap-3">
          <span className="text-sm text-muted-foreground tabular-nums">{shown.length}/{rooms.length} phòng</span>
          <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1 text-sm font-medium" role="group" aria-label="Dạng xem">
            <button type="button" onClick={() => setView('grid')} aria-pressed={view === 'grid'} title="Sơ đồ (phím V)" className={cn('inline-flex h-9 items-center gap-1.5 rounded-md px-3', view === 'grid' ? 'bg-card shadow-sm' : 'text-muted-foreground hover:text-foreground')}><LayoutGrid className="size-4" aria-hidden />Sơ đồ</button>
            <button type="button" onClick={() => setView('table')} aria-pressed={view === 'table'} title="Bảng (phím V)" className={cn('inline-flex h-9 items-center gap-1.5 rounded-md px-3', view === 'table' ? 'bg-card shadow-sm' : 'text-muted-foreground hover:text-foreground')}><Rows3 className="size-4" aria-hidden />Bảng</button>
          </div>
        </div>
      </div>

      {err && <p role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2 text-sm text-destructive">{err}</p>}

      {rooms.length === 0 ? (
        <EmptyState title={onlyMine ? 'Hôm nay chưa có phòng nào giao cho bạn' : 'Không có phòng cần xử lý'} description={onlyMine ? 'Xem tất cả phòng để nhận thêm việc, hoặc báo trưởng bộ phận phân công.' : undefined} action={onlyMine ? <Link href={scope(true)} className={ui.ghost}>Xem tất cả phòng</Link> : undefined} />
      ) : shown.length === 0 ? (
        <EmptyState title="Không có phòng nào khớp bộ lọc" />
      ) : view === 'grid' ? (
        <div className="space-y-5">
          {groups.map(([floor, list]) => (
            <section key={floor} aria-label={floor} className="space-y-2">
              <div className="flex items-center gap-3">
                <h2 className="text-sm font-semibold">{floor}</h2>
                <span className="text-xs text-muted-foreground">{list.length} phòng</span>
                {canBulk && (
                  <button type="button" className="text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground" onClick={() => setSel((s) => { const n = new Set(s); const all = list.every((r) => n.has(r.id)); for (const r of list) { if (all) n.delete(r.id); else n.add(r.id); } return n; })}>
                    {list.every((r) => sel.has(r.id)) ? 'Bỏ chọn tầng' : 'Chọn cả tầng'}
                  </button>
                )}
              </div>
              <ul className="grid grid-cols-3 gap-3 xl:grid-cols-4 2xl:grid-cols-5">
                {list.map((r) => <Tile key={r.id} r={r} selected={sel.has(r.id)} canSelect={canBulk} onToggle={() => toggle(r.id)} onOpen={() => setOpenId(r.id)} />)}
              </ul>
            </section>
          ))}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full text-sm">
            <thead className="bg-muted/60 [&_tr]:border-b">
              <tr>
                {canBulk && (
                  <th className="w-10 px-3">
                    <input type="checkbox" className="size-4 accent-primary" aria-label="Chọn tất cả phòng đang hiện (phím A)" checked={allShownPicked} onChange={() => setSel(allShownPicked ? new Set() : new Set(shown.map((r) => r.id)))} />
                  </th>
                )}
                {th('priority', 'Ưu tiên', 'w-20')}
                {th('number', 'Phòng')}
                {th('type', 'Loại phòng')}
                {th('hk', 'Buồng phòng')}
                {th('front', 'Lễ tân')}
                {th('eta', 'Khách / giờ đến')}
                {th('assignee', 'Người dọn')}
                {th('credits', 'Việc')}
                <th className="h-10 whitespace-nowrap px-3 text-left text-xs font-medium text-muted-foreground">Ghi chú</th>
                <th className="h-10 whitespace-nowrap px-3 text-right text-xs font-medium text-muted-foreground">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {shown.map((r, i) => (
                <tr key={r.id} data-state={sel.has(r.id) ? 'selected' : undefined} className={cn('border-b transition-colors last:border-0 hover:bg-accent/40 data-[state=selected]:bg-accent', r.priority === 1 && 'bg-gold/5')}>
                  {canBulk && (
                    <td className="px-3"><input type="checkbox" className="size-4 accent-primary" aria-label={`Chọn phòng ${r.number}`} checked={sel.has(r.id)} onChange={() => toggle(r.id)} /></td>
                  )}
                  <td className="px-3 py-2 tabular-nums text-muted-foreground">{sort.key === 'priority' && !sort.desc ? i + 1 : ''}{r.priority === 1 && <span className="ml-1 rounded-full bg-gold/15 px-1.5 py-0.5 text-2xs font-semibold text-gold">Ưu tiên</span>}</td>
                  <td className="px-3 py-2">
                    <button type="button" onClick={() => setOpenId(r.id)} className="font-display text-lg font-semibold tabular-nums underline-offset-4 hover:underline">{r.number}</button>
                  </td>
                  <td className="px-3 py-2 text-muted-foreground">{r.roomType}</td>
                  <td className="px-3 py-2"><span className={cn('whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset', HK[r.hkStatus].cls)}>{HK[r.hkStatus].label}</span></td>
                  <td className="whitespace-nowrap px-3 py-2">{FRONT[r.frontStatus]}</td>
                  <td className="px-3 py-2">
                    <div className="max-w-[14rem] truncate">{r.guest ?? <span className="text-muted-foreground">—</span>}</div>
                    {r.arrival && (
                      <div className="flex flex-wrap gap-1 text-2xs">
                        {r.arrival.eta && <span className="text-muted-foreground">Đến <span className="tabular-nums">{r.arrival.eta}</span></span>}
                        {r.arrival.vip && <span className="font-semibold text-gold">VIP</span>}
                        {r.arrival.earlyCheckIn && <span className="font-semibold text-brand-secondary">Xin nhận sớm</span>}
                      </div>
                    )}
                  </td>
                  <td className="whitespace-nowrap px-3 py-2">{r.assignedTo?.name ?? <span className="text-muted-foreground">Chưa giao</span>}</td>
                  <td className="whitespace-nowrap px-3 py-2">{r.taskType ? <>{TASK_SHORT[r.taskType]} · <span className="tabular-nums">{r.credits}</span> điểm</> : <span className="text-muted-foreground">—</span>}</td>
                  <td className="px-3 py-2"><Flags r={r} /></td>
                  <td className="whitespace-nowrap px-3 py-2 text-right">
                    {quickAllowed(r) && (
                      <button type="button" disabled={pending} onClick={() => quick(r)} className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'h-9')}>{NEXT[r.hkStatus]!.label}</button>
                    )}
                    <button type="button" onClick={() => setOpenId(r.id)} className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'h-9')}>Chi tiết</button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <p className="text-xs text-muted-foreground">
        Phím tắt: <Kbd>/</Kbd> tìm · <Kbd>V</Kbd> đổi Sơ đồ / Bảng · <Kbd>1</Kbd>–<Kbd>6</Kbd> lọc theo ô thống kê · <Kbd>0</Kbd> bỏ lọc{canBulk && <> · <Kbd>A</Kbd> chọn hết phòng đang hiện · <Kbd>Esc</Kbd> bỏ chọn</>}
      </p>

      {sel.size > 0 && (
        <div role="region" aria-label="Thao tác nhiều phòng" className="sticky bottom-4 z-30 mx-auto flex max-w-5xl flex-wrap items-center gap-2 rounded-xl border bg-card/95 p-3 shadow-sheet backdrop-blur">
          <span className="px-1 text-sm font-medium">Đã chọn <span className="tabular-nums">{sel.size}</span> phòng</span>
          {canStatus && (
            <button type="button" disabled={pending || !toClean.length} onClick={() => bulk('CLEAN', toClean)} className={cn(buttonVariants({ size: 'sm' }), 'h-10')} title="Phòng Bẩn hoặc Đang dọn trong phần đã chọn">
              <Check className="size-4" aria-hidden />Dọn xong ({toClean.length})
            </button>
          )}
          {canStatus && canInspect && (
            <button type="button" disabled={pending || !toInspect.length} onClick={() => bulk('INSPECTED', toInspect)} className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'h-10')} title="Phòng Sạch trong phần đã chọn">
              Kiểm đạt ({toInspect.length})
            </button>
          )}
          {canAssign && (
            <span className="flex items-center gap-2">
              <select value={to} onChange={(e) => setTo(e.target.value)} className={cn(ui.input, 'h-10 w-52 lg:h-10')} aria-label="Giao cho nhân viên">
                {staff.map((s) => <option key={s.id} value={s.id}>{s.fullName} ({s.todo}/{s.rooms})</option>)}
              </select>
              <button type="button" disabled={pending || !to} onClick={() => assign(to)} className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'h-10')}>Giao</button>
              <button type="button" disabled={pending} onClick={() => assign(null)} className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'h-10')}>Bỏ giao</button>
            </span>
          )}
          <button type="button" onClick={() => setSel(new Set())} className={cn(buttonVariants({ variant: 'ghost', size: 'sm' }), 'ml-auto h-10')}><X className="size-4" aria-hidden />Bỏ chọn</button>
        </div>
      )}

      <Sheet open={!!open} onOpenChange={(o) => { if (!o) setOpenId(null); }}>
        <SheetContent wide>
          {open && (
            <>
              <SheetHeader>
                <SheetTitle>Phòng {open.number}</SheetTitle>
                <SheetDescription>{open.roomType} · {floorOf(open.number)}{open.assignedTo ? ` · giao cho ${open.assignedTo.name}` : ''}</SheetDescription>
              </SheetHeader>
              <ul>
                <RoomCard key={open.id} r={open} canInspect={canInspect} propertyId={propertyId} canLost={canLost} canCheck={canCheck} precleanMode={board.precleanMode} />
              </ul>
            </>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}

function Kbd({ children }: { children: React.ReactNode }) {
  return <kbd className="rounded border bg-muted px-1.5 py-0.5 font-sans text-2xs font-medium text-foreground">{children}</kbd>;
}

/** Dấu hiệu cần chú ý của phòng, gọn cho ô sơ đồ và cột Ghi chú */
function Flags({ r }: { r: HkRoom }) {
  if (!r.rush && !r.turnover && !r.precleanRequired && !r.requests?.length && !r.openDefects && !r.lockFault && !r.houseUse) return null;
  return (
    <span className="flex flex-wrap items-center gap-1">
      {r.rush && <span className="whitespace-nowrap rounded-full bg-destructive/10 px-2 py-0.5 text-2xs font-semibold text-destructive">Lễ tân báo gấp</span>}
      {r.turnover && <span className="whitespace-nowrap rounded-full bg-destructive/10 px-2 py-0.5 text-2xs font-semibold text-destructive">Dọn gấp</span>}
      {r.precleanRequired && <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-destructive/10 px-2 py-0.5 text-2xs font-semibold text-destructive"><Camera className="size-3" aria-hidden />Chụp trước khi dọn</span>}
      {!!r.requests?.length && <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-brand-secondary/10 px-2 py-0.5 text-2xs font-semibold text-brand-secondary"><MessageSquare className="size-3" aria-hidden />{r.requests.length} yêu cầu</span>}
      {!!r.openDefects && <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-warning/15 px-2 py-0.5 text-2xs font-semibold text-warning"><Wrench className="size-3" aria-hidden />{r.openDefects} lỗi</span>}
      {r.lockFault && <span className="inline-flex items-center gap-1 whitespace-nowrap rounded-full bg-destructive/10 px-2 py-0.5 text-2xs font-semibold text-destructive"><KeyRound className="size-3" aria-hidden />{LOCK_FAULT_LABEL[r.lockFault.kind as LockFaultKind] ?? r.lockFault.kind}</span>}
      {r.houseUse && <span className="whitespace-nowrap rounded-full border px-2 py-0.5 text-2xs">Nội bộ</span>}
    </span>
  );
}

function Tile({ r, selected, canSelect, onToggle, onOpen }: { r: HkRoom; selected: boolean; canSelect: boolean; onToggle: () => void; onOpen: () => void }) {
  return (
    <li className={cn('relative rounded-xl border border-l-4 bg-card shadow-sm transition-shadow hover:shadow-card', HK[r.hkStatus].edge, r.priority === 1 && 'ring-1 ring-gold/50', selected && 'ring-2 ring-primary')}>
      <button type="button" onClick={onOpen} className="block w-full rounded-xl p-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label={`Phòng ${r.number}, ${HK[r.hkStatus].label}, ${FRONT[r.frontStatus]}`}>
        <div className="flex items-start justify-between gap-2 pr-6">
          <span className="font-display text-2xl font-semibold tabular-nums leading-none">{r.number}</span>
          <span className={cn('whitespace-nowrap rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset', HK[r.hkStatus].cls)}>{HK[r.hkStatus].label}</span>
        </div>
        <div className="mt-1 truncate text-xs text-muted-foreground">{r.roomType}</div>
        <div className="mt-1.5 truncate text-sm">{FRONT[r.frontStatus]}{r.guest ? ` · ${r.guest}` : ''}</div>
        <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          <span>{r.assignedTo?.name ?? 'Chưa giao'}</span>
          {r.taskType && <span>{TASK_SHORT[r.taskType]} · <span className="tabular-nums">{r.credits}</span> điểm</span>}
          {r.arrival?.eta && <span>Đến <span className="tabular-nums">{r.arrival.eta}</span></span>}
          {r.arrival?.vip && <span className="font-semibold text-gold">VIP</span>}
          {r.arrival?.earlyCheckIn && <span className="font-semibold text-brand-secondary">Xin nhận sớm</span>}
        </div>
        <div className="mt-2 empty:hidden"><Flags r={r} /></div>
      </button>
      {canSelect && (
        <input type="checkbox" checked={selected} onChange={onToggle} aria-label={`Chọn phòng ${r.number}`} className="absolute right-2.5 top-2.5 size-4 cursor-pointer accent-primary" />
      )}
    </li>
  );
}
