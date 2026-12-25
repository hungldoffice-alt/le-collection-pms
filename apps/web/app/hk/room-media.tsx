'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useEffect, useState, useTransition } from 'react';
import { Play, Plus, Trash2 } from 'lucide-react';
import { fmtDateTime, ROOM_DEFECT_CATEGORIES, ROOM_DEFECT_CATEGORY_LABEL, ROOM_DEFECT_SEVERITIES, ROOM_DEFECT_SEVERITY_LABEL, ROOM_LOCATIONS, type RoomDefectCategory, type RoomDefectSeverity } from '@lc/shared';
import type { HkMediaRef, HkRoomHistory } from '@/lib/api';
import { MediaCapture, mediaReady, type CapturedMedia } from '@/components/pms/media-capture';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { loadRoomHistory, submitRoomCheck, submitRoomDefect, type RoomDefectInput } from './actions';

/**
 * 13/12/2026: buồng phòng kiểm tra phòng trước khi dọn (ảnh, video), báo lỗi phòng bằng ảnh (mở phiếu kỹ thuật),
 * xem lịch sử ảnh của phòng. Ảnh, video chụp trên trang gửi thẳng lên PMS (xem MediaCapture).
 */

type Room = { id: string; number: string };
type Defect = { key: string; category: RoomDefectCategory | ''; severity: RoomDefectSeverity; location: string; note: string; media: string[] };
const newDefect = (): Defect => ({ key: Math.random().toString(36).slice(2), category: '', severity: 'MEDIUM', location: '', note: '', media: [] });
const defectOk = (d: Defect) => !!d.category && d.note.trim().length >= 3 && d.media.length > 0;
const toInput = (d: Defect): RoomDefectInput => ({ category: d.category, severity: d.severity, note: d.note.trim(), mediaIds: d.media, ...(d.location.trim() ? { location: d.location.trim() } : {}) });

function DefectFields({ d, set, pick }: { d: Defect; set: (p: Partial<Defect>) => void; pick?: { items: CapturedMedia[] } }) {
  return (
    <div className="space-y-2">
      <label className="block space-y-1 text-sm">
        <span className="block">Loại lỗi</span>
        <select className={ui.input} value={d.category} onChange={(e) => set({ category: e.target.value as RoomDefectCategory })}>
          <option value="">Chọn loại lỗi</option>
          {ROOM_DEFECT_CATEGORIES.map((c) => <option key={c} value={c}>{ROOM_DEFECT_CATEGORY_LABEL[c]}</option>)}
        </select>
      </label>
      <div className="grid grid-cols-3 gap-1 rounded-lg bg-muted p-1 text-xs" role="radiogroup" aria-label="Mức lỗi">
        {ROOM_DEFECT_SEVERITIES.map((s) => (
          <button key={s} type="button" role="radio" aria-checked={d.severity === s} onClick={() => set({ severity: s })} className={cn('min-h-11 rounded-md px-1 leading-tight', d.severity === s ? (s === 'HIGH' ? 'bg-destructive font-medium text-destructive-foreground' : 'bg-card font-medium shadow-sm') : 'text-muted-foreground')}>
            {ROOM_DEFECT_SEVERITY_LABEL[s]}
          </button>
        ))}
      </div>
      <label className="block space-y-1 text-sm">
        <span className="block">Vị trí trong phòng</span>
        <input className={ui.input} list="hk-room-locations" value={d.location} maxLength={60} onChange={(e) => set({ location: e.target.value })} placeholder="Phòng tắm, ban công…" />
      </label>
      <label className="block space-y-1 text-sm">
        <span className="block">Mô tả lỗi</span>
        <input className={ui.input} value={d.note} maxLength={500} onChange={(e) => set({ note: e.target.value })} placeholder="Ví dụ: vòi sen rỉ nước liên tục" />
      </label>
      {pick && (
        <div className="space-y-1 text-sm">
          <span className="block">Ảnh của lỗi này</span>
          <div className="grid grid-cols-6 gap-1">
            {pick.items.filter((i) => i.status === 'done' && i.id).map((i) => {
              const on = d.media.includes(i.id!);
              return (
                <button key={i.key} type="button" aria-pressed={on} onClick={() => set({ media: on ? d.media.filter((x) => x !== i.id) : [...d.media, i.id!] })} className={cn('relative aspect-square overflow-hidden rounded border-2', on ? 'border-primary' : 'border-transparent opacity-60')}>
                  {i.video ? <video src={i.preview} muted playsInline preload="metadata" className="h-full w-full object-cover" /> : <img src={i.preview} alt="" className="h-full w-full object-cover" />}
                </button>
              );
            })}
          </div>
          {!d.media.length && <p className="text-xs text-muted-foreground">Chạm ảnh để chọn (ít nhất một ảnh).</p>}
        </div>
      )}
    </div>
  );
}

const Locations = () => (
  <datalist id="hk-room-locations">
    {ROOM_LOCATIONS.map((l) => <option key={l} value={l} />)}
  </datalist>
);

/** Kiểm tra phòng trước khi dọn. `then`: việc làm tiếp sau khi lưu (vd Bắt đầu dọn khi cơ sở bắt buộc kiểm) */
export function RoomCheckSheet({ room, propertyId, onClose, onSaved, thenLabel }: { room: Room; propertyId: string; onClose: () => void; onSaved: (msg: string) => void; thenLabel?: string }) {
  const [items, setItems] = useState<CapturedMedia[]>([]);
  const [result, setResult] = useState<'OK' | 'ISSUES'>('OK');
  const [note, setNote] = useState('');
  const [defects, setDefects] = useState<Defect[]>([]);
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  const { ids, busy } = mediaReady(items);
  const issuesOk = result === 'OK' || (defects.length ? defects.every(defectOk) : note.trim().length >= 3);
  const save = () =>
    start(async () => {
      setErr('');
      const r = await submitRoomCheck(propertyId, { roomId: room.id, result, mediaIds: ids, ...(note.trim() ? { note: note.trim() } : {}), ...(result === 'ISSUES' && defects.length ? { defects: defects.map(toInput) } : {}) }, room.number);
      if (r.error) setErr(r.error);
      else onSaved(r.notice?.text ?? 'Đã lưu kiểm tra phòng');
    });
  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg lg:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Kiểm tra phòng {room.number} trước khi dọn</DialogTitle>
          <DialogDescription>Chụp toàn cảnh, giường, phòng tắm, minibar; quay video ngắn nếu cần. Ghi lại đồ khách để quên, vết bẩn, hư hỏng trước khi đụng vào.</DialogDescription>
        </DialogHeader>
        <MediaCapture propertyId={propertyId} roomId={room.id} kind="CHECK" items={items} onChange={setItems} />
        <div className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1 text-sm" role="radiogroup" aria-label="Kết quả">
          {([['OK', 'Phòng bình thường'], ['ISSUES', 'Có vấn đề']] as const).map(([k, l]) => (
            <button key={k} type="button" role="radio" aria-checked={result === k} onClick={() => setResult(k)} className={cn('h-11 rounded-md', result === k ? 'bg-card font-medium shadow-sm' : 'text-muted-foreground')}>{l}</button>
          ))}
        </div>
        <label className="block space-y-1 text-sm">
          <span className="block">Ghi chú</span>
          <textarea rows={2} className={cn(ui.input, 'h-auto py-2')} value={note} maxLength={500} onChange={(e) => setNote(e.target.value)} placeholder={result === 'ISSUES' ? 'Ví dụ: khách để quên sạc, thảm có vết rượu vang' : 'Không bắt buộc'} />
        </label>
        {result === 'ISSUES' && (
          <div className="space-y-3">
            {defects.map((d, n) => (
              <div key={d.key} className="space-y-2 rounded-lg border p-3">
                <div className="flex items-center justify-between text-sm font-medium">
                  <span>Lỗi phòng {n + 1}: mở phiếu kỹ thuật</span>
                  <button type="button" aria-label="Bỏ lỗi này" className="grid size-9 place-items-center rounded-md text-muted-foreground" onClick={() => setDefects((all) => all.filter((x) => x.key !== d.key))}><Trash2 className="size-4" aria-hidden /></button>
                </div>
                <DefectFields d={d} pick={{ items }} set={(p) => setDefects((all) => all.map((x) => (x.key === d.key ? { ...x, ...p } : x)))} />
              </div>
            ))}
            <button type="button" className={cn(ui.ghost, 'w-full gap-1.5')} onClick={() => setDefects((all) => [...all, newDefect()])}>
              <Plus className="size-4" aria-hidden />
              Thêm lỗi cần kỹ thuật sửa
            </button>
          </div>
        )}
        <Locations />
        {err && <p className="text-sm text-destructive">{err}</p>}
        <DialogFooter>
          <button type="button" className={ui.ghost} disabled={pending} onClick={onClose}>Bỏ</button>
          <GuardButton type="button" className={ui.primary} disabled={pending || busy || !issuesOk} blocked={(!ids.length && 'Chưa chọn mục nào.')} onClick={save}>
            {busy ? 'Đang gửi ảnh…' : thenLabel ? `Lưu và ${thenLabel.toLowerCase()}` : 'Lưu kiểm tra'}
          </GuardButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Báo lỗi phòng bằng ảnh (bất cứ lúc nào, không cần kiểm tra phòng) */
export function DefectSheet({ room, propertyId, onClose, onSaved }: { room: Room; propertyId: string; onClose: () => void; onSaved: (msg: string) => void }) {
  const [items, setItems] = useState<CapturedMedia[]>([]);
  const [d, setD] = useState<Defect>(newDefect);
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  const { ids, busy } = mediaReady(items);
  const ok = !!d.category && d.note.trim().length >= 3 && ids.length > 0;
  const save = () =>
    start(async () => {
      setErr('');
      const r = await submitRoomDefect(propertyId, { roomId: room.id, ...toInput({ ...d, media: ids }) }, room.number);
      if (r.error) setErr(r.error);
      else onSaved(r.notice?.text ?? 'Đã báo lỗi phòng');
    });
  return (
    <Dialog open onOpenChange={(o) => !o && !pending && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg lg:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Báo lỗi phòng {room.number}</DialogTitle>
          <DialogDescription>Chụp rõ chỗ hỏng. Báo xong, kỹ thuật nhận phiếu sửa chữa kèm ảnh; lỗi nặng được ưu tiên.</DialogDescription>
        </DialogHeader>
        <MediaCapture propertyId={propertyId} roomId={room.id} kind="DEFECT" items={items} onChange={setItems} />
        <DefectFields d={d} set={(p) => setD((x) => ({ ...x, ...p }))} />
        <Locations />
        {err && <p className="text-sm text-destructive">{err}</p>}
        <DialogFooter>
          <button type="button" className={ui.ghost} disabled={pending} onClick={onClose}>Bỏ</button>
          <GuardButton type="button" className={ui.primary} disabled={pending || busy} missing={[!ok]} onClick={save}>{busy ? 'Đang gửi ảnh…' : 'Báo lỗi'}</GuardButton>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

const WO_LABEL: Record<string, string> = { OPEN: 'Chờ kỹ thuật', IN_PROGRESS: 'Đang sửa', DONE: 'Đã sửa xong', CANCELLED: 'Đã huỷ' };
const fileUrl = (pid: string, id: string, thumb = false) => `/hk/media/${id}?${new URLSearchParams({ property: pid, ...(thumb ? { thumb: '1' } : {}) })}`;

function Thumbs({ media, pid, open, retention }: { media: HkMediaRef[]; pid: string; open: (m: HkMediaRef) => void; retention: number }) {
  return (
    <div className="grid grid-cols-5 gap-1 lg:grid-cols-8">
      {media.map((m) =>
        m.purged ? (
          <div key={m.id} className="grid aspect-square place-items-center rounded bg-muted p-1 text-center text-2xs leading-tight text-muted-foreground">{m.video ? `Video đã xoá sau ${retention} ngày` : 'Đã xoá'}</div>
        ) : (
          <button key={m.id} type="button" onClick={() => open(m)} className="relative aspect-square overflow-hidden rounded bg-muted" aria-label={m.video ? 'Xem video' : 'Xem ảnh'}>
            {m.video ? <span className="grid h-full w-full place-items-center bg-black/80 text-white"><Play className="size-5" aria-hidden /></span> : <img src={fileUrl(pid, m.id, m.hasThumb)} alt="" loading="lazy" className="h-full w-full object-cover" />}
          </button>
        ),
      )}
    </div>
  );
}

/** Lịch sử ảnh, video của phòng: lần kiểm tra và lỗi phòng (30 ngày, kèm lỗi còn đang sửa) */
export function RoomHistorySheet({ room, propertyId, onClose }: { room: Room; propertyId: string; onClose: () => void }) {
  const [data, setData] = useState<HkRoomHistory | null>(null);
  const [err, setErr] = useState('');
  const [view, setView] = useState<HkMediaRef | null>(null);
  useEffect(() => {
    let live = true;
    loadRoomHistory(propertyId, room.id).then((r) => live && (r.error ? setErr(r.error) : setData(r.data ?? null)));
    return () => {
      live = false;
    };
  }, [propertyId, room.id]);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg lg:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Ảnh, video phòng {room.number}</DialogTitle>
          <DialogDescription>Kiểm tra trước khi dọn và lỗi phòng 30 ngày gần nhất. Mỗi lần mở ảnh gốc được ghi nhật ký.</DialogDescription>
        </DialogHeader>
        {err && <p className="text-sm text-destructive">{err}</p>}
        {!data && !err && <p className="text-sm text-muted-foreground">Đang tải…</p>}
        {view && (
          <div className="space-y-2">
            {view.video ? <video src={fileUrl(propertyId, view.id)} controls playsInline autoPlay className="max-h-[60dvh] w-full rounded bg-black" /> : <img src={fileUrl(propertyId, view.id)} alt="" className="max-h-[60dvh] w-full rounded object-contain" />}
            <button type="button" className={cn(ui.ghost, 'w-full')} onClick={() => setView(null)}>Đóng ảnh</button>
          </div>
        )}
        {data && !view && (
          <div className="space-y-4">
            {data.defects.length > 0 && (
              <section className="space-y-2">
                <h3 className="text-sm font-semibold">Lỗi phòng</h3>
                <ul className="space-y-3">
                  {data.defects.map((d) => (
                    <li key={d.id} className="space-y-1.5 rounded-lg border p-3 text-sm">
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-medium">{ROOM_DEFECT_CATEGORY_LABEL[d.category as RoomDefectCategory] ?? d.category}{d.location ? ` · ${d.location}` : ''}</span>
                        <span className={cn('whitespace-nowrap rounded-full px-2 py-0.5 text-2xs font-semibold', d.open ? 'bg-warning/15 text-warning' : 'bg-muted text-muted-foreground')}>{d.workOrder ? WO_LABEL[d.workOrder.status] ?? d.workOrder.status : '—'}</span>
                      </div>
                      <p>{d.note}</p>
                      <p className="text-xs text-muted-foreground">{ROOM_DEFECT_SEVERITY_LABEL[d.severity as RoomDefectSeverity] ?? d.severity} · {d.reportedBy} · {fmtDateTime(d.createdAt)}{d.workOrder?.resultNote ? ` · Kỹ thuật: ${d.workOrder.resultNote}` : ''}</p>
                      <Thumbs media={d.media} pid={propertyId} open={setView} retention={data.videoRetentionDays} />
                    </li>
                  ))}
                </ul>
              </section>
            )}
            <section className="space-y-2">
              <h3 className="text-sm font-semibold">Kiểm tra trước khi dọn</h3>
              {data.checks.length === 0 ? <p className="text-sm text-muted-foreground">Chưa có lần kiểm tra nào trong 30 ngày.</p> : (
                <ul className="space-y-3">
                  {data.checks.map((c) => (
                    <li key={c.id} className="space-y-1.5 rounded-lg border p-3 text-sm">
                      <div className="flex items-start justify-between gap-2">
                        <span className="font-medium">{fmtDateTime(c.createdAt)}</span>
                        <span className={cn('whitespace-nowrap rounded-full px-2 py-0.5 text-2xs font-semibold', c.result === 'OK' ? 'bg-room-clean/10 text-room-clean' : 'bg-warning/15 text-warning')}>{c.result === 'OK' ? 'Bình thường' : 'Có vấn đề'}</span>
                      </div>
                      <p className="text-xs text-muted-foreground">{c.checkedBy}{c.note ? ` · ${c.note}` : ''}</p>
                      <Thumbs media={c.media} pid={propertyId} open={setView} retention={data.videoRetentionDays} />
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>
        )}
        <DialogFooter>
          <button type="button" className={ui.ghost} onClick={onClose}>Đóng</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
