'use client';
import * as React from 'react';
import { useRouter } from 'next/navigation';
import { useCan } from '@/components/pms/access';
import { useConfirm } from '@/components/pms/confirm';
import { useToast } from '@/components/pms/feedback';
import { confirmWaitlist, moveRoom } from '@/app/reservations/actions';
import { dmy, money } from '@/lib/format';
import { HK_VI } from '@/lib/notice';
import { cn } from '@/lib/utils';

/**
 * Kéo thả xếp phòng trên Lịch phòng.
 * - Chuột: giữ thanh đặt phòng rồi kéo sang dòng phòng khác, thả để đổi phòng (cùng ngày).
 * - Điện thoại, máy tính bảng: giữ thanh khoảng nửa giây (máy rung nhẹ), kéo sang dòng phòng khác rồi thả.
 * - Kéo ô "+N vượt" (đặt phòng bán vượt một phòng) vào phòng trống để xếp phòng.
 * Mỗi lần thả đều hỏi lại (fo.move_room) và đi qua API đổi phòng / xếp phòng sẵn có; máy chủ kiểm tra lại tất cả.
 * Khách đang ở chỉ được chuyển vào phòng sạch; phòng chưa sạch cần quản lý ca (FO.CHECKIN.DIRTY) ghi lý do.
 */

export type DragRoom = {
  id: string;
  number: string;
  hk: string;
  typeId: string;
  typeName: string;
  /** Mỗi đêm trong khoảng đang xem: null = trống, "R:<id>" = đặt phòng, còn lại = trạng thái khoá */
  nights: (string | null)[];
};

type Src =
  | { kind: 'res'; res: string; rr: string; status: string; ci: string; co: string; room: string; label: string; rate: string }
  | { kind: 'ob'; res: string; ci: string; co: string; label: string; type: string };

type Check = { ok: boolean; same?: boolean; why?: string; from: string; nights: number };

const READY = ['CLEAN', 'INSPECTED'];
const BLOCKED_HK = ['OUT_OF_ORDER', 'OUT_OF_SERVICE'];
const LONG_PRESS_MS = 450;
const MOVE_SLOP = 8;
const EDGE = 48;
const nightsBetween = (a: string, b: string) => Math.max(0, Math.round((Date.parse(b) - Date.parse(a)) / 864e5));

function readSrc(el: HTMLElement): Src | null {
  const d = el.dataset;
  if (d.drag === 'res' && d.res && d.rr && d.room && d.ci && d.co) return { kind: 'res', res: d.res, rr: d.rr, status: d.status ?? '', ci: d.ci, co: d.co, room: d.room, label: d.label ?? '', rate: d.rate ?? '' };
  if (d.drag === 'ob' && d.res && d.ci && d.co) return { kind: 'ob', res: d.res, ci: d.ci, co: d.co, label: d.label ?? '', type: d.type ?? '' };
  return null;
}

export function TapeDrag({ dates, bd, rooms, className, children }: { dates: string[]; bd?: string; rooms: DragRoom[]; className?: string; children: React.ReactNode }) {
  const box = React.useRef<HTMLDivElement>(null);
  const ghost = React.useRef<HTMLDivElement>(null);
  const router = useRouter();
  const can = useCan();
  const ask = useConfirm();
  const toast = useToast();
  const [busy, setBusy] = React.useState(false);
  const enabled = can('FO.RES.EDIT') && !busy;
  const byId = React.useMemo(() => new Map(rooms.map((r) => [r.id, r])), [rooms]);

  /** Phòng đích có nhận được các đêm sẽ chuyển không (chỉ xét các đêm đang hiện; máy chủ kiểm tra đủ) */
  const check = React.useCallback(
    (src: Src, roomId: string): Check => {
      const from = src.kind === 'res' && src.status === 'CHECKED_IN' && bd && bd > src.ci ? bd : src.ci;
      const out = { from, nights: nightsBetween(from, src.co) };
      const room = byId.get(roomId);
      if (!room) return { ...out, ok: false };
      if (src.kind === 'res' && room.id === src.room) return { ...out, ok: false, same: true };
      for (let i = 0; i < dates.length; i++) {
        const d = dates[i];
        if (d < from || d >= src.co) continue;
        const n = room.nights[i];
        if (n === null) continue;
        if (n === `R:${src.res}`) return { ...out, ok: false, why: `Đặt phòng này đã có phòng ${room.number}` };
        return { ...out, ok: false, why: `Phòng ${room.number} không trống đêm ${dmy(d)}` };
      }
      if (src.kind === 'res' && src.status === 'CHECKED_IN' && BLOCKED_HK.includes(room.hk)) return { ...out, ok: false, why: `Phòng ${room.number} đang ${HK_VI[room.hk] ?? room.hk}` };
      return { ...out, ok: true };
    },
    [byId, dates, bd],
  );

  /** Sau khi thả: hỏi lại rồi gọi API đổi phòng / xếp phòng */
  const commit = React.useCallback(
    async (src: Src, roomId: string) => {
      const c = check(src, roomId);
      if (c.same) return;
      if (!c.ok) {
        if (c.why) toast.warning('Không thả vào đây được', c.why);
        return;
      }
      const room = byId.get(roomId)!;
      const ready = READY.includes(room.hk);
      const span = `${dmy(c.from)} → ${dmy(src.co)} · ${c.nights} đêm`;
      if (src.kind === 'ob') {
        const details = [`Xếp vào phòng ${room.number} (${room.typeName})`, span];
        if (src.type && src.type !== room.typeId) details.push('Phòng khác hạng khách đã đặt: kiểm tra lại giá sau khi xếp.');
        if (!ready) details.push(`Phòng ${room.number} đang ${HK_VI[room.hk] ?? room.hk}: khách nhận phòng được khi buồng phòng dọn xong.`);
        if (!(await ask({ action: 'fo.overbook_assign', subject: src.label, details }))) return;
        setBusy(true);
        try {
          const x = await confirmWaitlist(src.res, [roomId]);
          if (!x.error) router.refresh();
        } finally {
          setBusy(false);
        }
        return;
      }
      const old = byId.get(src.room);
      const inHouse = src.status === 'CHECKED_IN';
      const details: React.ReactNode[] = [`Phòng ${old?.number ?? '?'} → ${room.number}`, span];
      if (old && old.typeId !== room.typeId) details.push(`Đổi hạng ${old.typeName} → ${room.typeName}. Giá giữ nguyên ${money(src.rate)}/đêm; cần đổi giá thì mở đặt phòng.`);
      if (inHouse) details.push(`Khách đang ở: các đêm đã qua giữ phòng cũ, phòng ${old?.number ?? 'cũ'} chuyển sang Bẩn, thẻ phòng cũ hết hiệu lực.`);
      let dirtyReason: string | undefined;
      let reason = 'Xếp lại trên Lịch phòng';
      if (inHouse && !ready) {
        // cùng quy tắc nhận phòng: chỉ giao phòng sạch, ngoại lệ do quản lý ca ghi lý do
        if (!can('FO.CHECKIN.DIRTY')) {
          toast.warning(`Phòng ${room.number} đang ${HK_VI[room.hk] ?? room.hk}`, 'Khách đang ở chỉ được chuyển vào phòng sạch. Báo buồng phòng dọn, hoặc chọn phòng sạch khác.');
          return;
        }
        const ok = await ask({ action: 'fo.move_room_dirty', subject: src.label, details: [...details, `Phòng ${room.number} đang ${HK_VI[room.hk] ?? room.hk}`] });
        if (!ok) return;
        dirtyReason = ok.reason;
        reason = ok.reason ?? reason;
      } else {
        if (!ready && src.ci === bd && !inHouse) details.push(`Phòng ${room.number} đang ${HK_VI[room.hk] ?? room.hk}: khách nhận phòng được khi buồng phòng dọn xong.`);
        if (!(await ask({ action: 'fo.move_room', subject: src.label, details }))) return;
      }
      setBusy(true);
      try {
        const x = await moveRoom(src.res, { reservationRoomId: src.rr, roomId, reason, dirtyReason });
        if (!x.error) router.refresh();
      } finally {
        setBusy(false);
      }
    },
    [ask, byId, can, check, router, toast, bd],
  );

  // Bản mới nhất của các hàm cho trình nghe sự kiện gắn một lần
  const live = React.useRef({ enabled, check, commit, byId });
  live.current = { enabled, check, commit, byId };

  React.useEffect(() => {
    const el = box.current;
    if (!el) return;
    type St = { src: Src; node: HTMLElement; x: number; y: number; active: boolean; touch: boolean; timer: number | null; row: HTMLElement | null; px: number; py: number };
    let st: St | null = null;
    let raf = 0;
    let suppressClick = false;

    const g = () => ghost.current;
    const setRow = (row: HTMLElement | null) => {
      if (!st) return;
      if (st.row && st.row !== row) delete st.row.dataset.drop;
      st.row = row;
      const box = g();
      const id = row?.dataset.room;
      if (!row || !id) {
        if (box) box.textContent = `${st.src.label} · kéo tới dòng phòng`;
        return;
      }
      const c = live.current.check(st.src, id);
      const n = live.current.byId.get(id)?.number ?? '';
      row.dataset.drop = c.same ? 'same' : c.ok ? 'ok' : 'bad';
      if (box) box.textContent = c.same ? `${st.src.label} · phòng hiện tại` : c.ok ? `${st.src.label} → phòng ${n}` : `${st.src.label} · ${c.why ?? 'không thả được'}`;
    };
    const hit = (x: number, y: number) => {
      const t = document.elementFromPoint(x, y) as HTMLElement | null;
      const row = t?.closest<HTMLElement>('tr[data-room]');
      return row && el.contains(row) ? row : null;
    };
    const place = (x: number, y: number) => {
      const box = g();
      if (box) box.style.transform = `translate(${x + 14}px, ${y + 14}px)`;
    };
    // Kéo gần mép khung thì tự cuộn (trên điện thoại khung không cuộn bằng tay khi đang kéo)
    const tick = () => {
      if (!st?.active) return;
      const r = el.getBoundingClientRect();
      let dx = 0;
      let dy = 0;
      if (st.py < r.top + EDGE) dy = -14;
      else if (st.py > r.bottom - EDGE) dy = 14;
      if (st.px < r.left + EDGE) dx = -14;
      else if (st.px > r.right - EDGE) dx = 14;
      if (dx || dy) {
        el.scrollBy(dx, dy);
        setRow(hit(st.px, st.py));
      }
      raf = requestAnimationFrame(tick);
    };
    const activate = () => {
      if (!st) return;
      st.active = true;
      st.node.dataset.dragging = 'true';
      el.dataset.dragging = 'true';
      const box = g();
      if (box) box.hidden = false;
      place(st.px, st.py);
      setRow(hit(st.px, st.py));
      if (st.touch) navigator.vibrate?.(15);
      raf = requestAnimationFrame(tick);
    };
    const end = (drop: boolean) => {
      const cur = st;
      st = null;
      cancelAnimationFrame(raf);
      if (!cur) return;
      if (cur.timer) window.clearTimeout(cur.timer);
      delete cur.node.dataset.dragging;
      delete el.dataset.dragging;
      if (cur.row) delete cur.row.dataset.drop;
      const box = g();
      if (box) box.hidden = true;
      if (!cur.active) return;
      suppressClick = true;
      window.setTimeout(() => { suppressClick = false; }, 400);
      const id = cur.row?.dataset.room;
      if (drop && id) void live.current.commit(cur.src, id);
    };
    const begin = (target: EventTarget | null, x: number, y: number, touch: boolean) => {
      if (!live.current.enabled || st) return false;
      const node = (target as HTMLElement | null)?.closest<HTMLElement>('[data-drag]');
      if (!node || !el.contains(node)) return false;
      const src = readSrc(node);
      if (!src) return false;
      st = { src, node, x, y, px: x, py: y, active: false, touch, timer: null, row: null };
      if (touch) st.timer = window.setTimeout(() => { if (st) { st.timer = null; activate(); } }, LONG_PRESS_MS);
      return true;
    };
    const moveTo = (x: number, y: number) => {
      if (!st) return;
      st.px = x;
      st.py = y;
      if (!st.active) {
        if (Math.hypot(x - st.x, y - st.y) <= MOVE_SLOP) return;
        if (st.touch) return end(false); // ngón tay di trước khi giữ đủ lâu: người dùng đang cuộn
        activate();
      }
      place(x, y);
      setRow(hit(x, y));
    };

    // Chuột, bút
    const onPointerDown = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || e.button !== 0) return;
      begin(e.target, e.clientX, e.clientY, false);
    };
    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || !st || st.touch) return;
      moveTo(e.clientX, e.clientY);
    };
    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerType === 'touch' || !st || st.touch) return;
      end(true);
    };
    // Cảm ứng: giữ để bắt đầu kéo, khi đang kéo thì chặn cuộn trang
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return end(false);
      const t = e.touches[0];
      begin(e.target, t.clientX, t.clientY, true);
    };
    const onTouchMove = (e: TouchEvent) => {
      if (!st || !st.touch) return;
      const t = e.touches[0];
      if (st.active) e.preventDefault();
      moveTo(t.clientX, t.clientY);
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (!st || !st.touch) return;
      if (st.active) e.preventDefault(); // không mở đặt phòng khi vừa thả
      end(true);
    };
    const onTouchCancel = () => end(false);
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && st) end(false); };
    // Thả xong thì không mở link; giữ lâu không hiện menu chuột phải / menu của trình duyệt
    const onClick = (e: MouseEvent) => {
      if (!suppressClick) return;
      suppressClick = false;
      e.preventDefault();
      e.stopPropagation();
    };
    const onContextMenu = (e: MouseEvent) => { if (st?.touch) e.preventDefault(); };
    const onDragStart = (e: DragEvent) => { if ((e.target as HTMLElement | null)?.closest?.('[data-drag]')) e.preventDefault(); };

    el.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('pointermove', onPointerMove);
    window.addEventListener('pointerup', onPointerUp);
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: false });
    el.addEventListener('touchcancel', onTouchCancel);
    window.addEventListener('keydown', onKey);
    el.addEventListener('click', onClick, true);
    el.addEventListener('contextmenu', onContextMenu);
    el.addEventListener('dragstart', onDragStart);
    return () => {
      end(false);
      el.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchCancel);
      window.removeEventListener('keydown', onKey);
      el.removeEventListener('click', onClick, true);
      el.removeEventListener('contextmenu', onContextMenu);
      el.removeEventListener('dragstart', onDragStart);
    };
  }, []);

  return (
    <div ref={box} className={cn(className, busy && 'pointer-events-none opacity-70')} aria-busy={busy || undefined}>
      {children}
      <div ref={ghost} hidden aria-hidden className="pointer-events-none fixed left-0 top-0 z-50 max-w-[min(30rem,90vw)] truncate rounded-md border bg-popover px-2 py-1 text-xs font-medium text-popover-foreground shadow-lg" />
    </div>
  );
}
