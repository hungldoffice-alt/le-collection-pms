'use client';
import { FileInput } from '@/components/pms/file-input';
import { GuardButton } from '@/components/pms/guard-button';
import { useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { LOST_ALWAYS_HIGH_VALUE, LOST_CATEGORIES, LOST_CATEGORY_LABEL, LOST_DISPOSAL_LABEL, LOST_DISPOSAL_METHODS, LOST_ID_TYPE_LABEL, LOST_ID_TYPES, LOST_PHOTO_STAGE_LABEL, LOST_PHOTO_STAGES, type LostCategoryCode } from '@lc/shared';
import { useConfirm } from '@/components/pms/confirm';
import { ui } from '@/lib/ui';
import { cn, groupDigits } from '@/lib/utils';
import { cancelService, completeService, createLost, disposeLost, moveLost, noteLost, refreshLost, releaseLost, sealLost, unsealLost } from './actions';

function useAct() {
  const [err, setErr] = useState('');
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  const act = (fn: () => Promise<{ error?: string }>, ok: string, done?: () => void) =>
    start(async () => {
      setErr('');
      setMsg('');
      const r = await fn();
      if (r.error) setErr(r.error);
      else {
        setMsg(ok);
        done?.();
      }
    });
  const note = (err || msg) && <p role={err ? 'alert' : undefined} className={cn('text-xs', err ? 'text-destructive' : 'text-success')}>{err || msg}</p>;
  return { act, pending, note };
}

export function TaskButtons({ id, resId, checkedIn }: { id: string; resId: string; checkedIn: boolean }) {
  const { act, pending, note } = useAct();
  return (
    <div className="space-y-1">
      <div className="flex gap-2">
        <button className={cn(ui.primary, 'flex-1')} disabled={pending || !checkedIn} onClick={() => act(() => completeService(id, resId), 'Đã xong')}>Đã chuẩn bị xong</button>
        <button className={ui.ghost} disabled={pending} onClick={() => act(() => cancelService(id, resId), 'Đã huỷ')}>Huỷ</button>
      </div>
      {!checkedIn && <p className="text-2xs text-muted-foreground">Khách chưa nhận phòng: chỉ đánh dấu xong sau khi khách đã vào.</p>}
      {note}
    </div>
  );
}

export function LostSearch({ pid, initial }: { pid: string; initial: string }) {
  const router = useRouter();
  const [q, setQ] = useState(initial);
  return (
    <form className="ml-auto flex gap-1" onSubmit={(e) => { e.preventDefault(); router.push(`/guest-services?property=${pid}&tab=lost${q.trim().length >= 2 ? `&q=${encodeURIComponent(q.trim())}` : ''}`); }}>
      <input className={cn(ui.input, 'w-48')} placeholder="Tìm đồ (mô tả, mã, tên khách)" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Tìm đồ thất lạc" />
      <button className={ui.ghost} type="submit">Tìm</button>
    </form>
  );
}

export function LostForm({ propertyId }: { propertyId: string }) {
  const empty = { location: '', roomNumber: '', description: '', storedAt: '', guestName: '', category: 'OTHER' as LostCategoryCode, estimatedValue: '' };
  const [f, setF] = useState(empty);
  const { act, pending, note } = useAct();
  const t = (v: string) => v.trim() || undefined;
  const alwaysHigh = LOST_ALWAYS_HIGH_VALUE.includes(f.category);
  return (
    <div className="h-fit space-y-2 rounded-xl border bg-card p-4 text-sm">
      <div className="font-medium">Ghi đồ nhặt được</div>
      <input className={ui.input} placeholder="Mô tả đồ vật (màu, hiệu, đặc điểm)" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} aria-label="Mô tả" />
      <div className="grid grid-cols-2 gap-2">
        <select className={ui.input} value={f.category} onChange={(e) => setF({ ...f, category: e.target.value as LostCategoryCode })} aria-label="Nhóm đồ">
          {LOST_CATEGORIES.map((c) => <option key={c} value={c}>{LOST_CATEGORY_LABEL[c]}</option>)}
        </select>
        <input className={ui.input} inputMode="numeric" placeholder="Ước giá (đồng)" value={groupDigits(f.estimatedValue)} onChange={(e) => setF({ ...f, estimatedValue: e.target.value.replace(/\D/g, '') })} aria-label="Ước giá" />
      </div>
      {alwaysHigh && <p className="text-2xs text-muted-foreground">Nhóm này luôn tính là đồ giá trị cao: chụp ảnh ngay và niêm phong cất két.</p>}
      <div className="grid grid-cols-2 gap-2">
        <input className={ui.input} placeholder="Nơi nhặt (VD: Phòng, hồ bơi)" value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} aria-label="Nơi nhặt" />
        <input className={ui.input} placeholder="Số phòng" value={f.roomNumber} onChange={(e) => setF({ ...f, roomNumber: e.target.value })} aria-label="Số phòng" />
      </div>
      <input className={ui.input} placeholder="Cất ở đâu (VD: Tủ lễ tân ngăn 2)" value={f.storedAt} onChange={(e) => setF({ ...f, storedAt: e.target.value })} aria-label="Nơi cất" />
      <input className={ui.input} placeholder="Khách có thể là chủ (nếu biết)" value={f.guestName} onChange={(e) => setF({ ...f, guestName: e.target.value })} aria-label="Khách có thể là chủ" />
      <p className="text-2xs text-muted-foreground">Có số phòng thì hệ thống tự tra khách đang ở hoặc khách trả phòng gần nhất.</p>
      <GuardButton className={cn(ui.primary, 'w-full')} disabled={pending} missing={[f.description.trim().length < 3 && 'mô tả (ít nhất 3 ký tự)', f.location.trim().length < 2 && 'vị trí (ít nhất 2 ký tự)']} onClick={() => act(() => createLost({ propertyId, location: f.location.trim(), description: f.description.trim(), roomNumber: t(f.roomNumber), storedAt: t(f.storedAt), guestName: t(f.guestName), category: f.category, estimatedValue: t(f.estimatedValue) }), 'Đã ghi sổ', () => setF(empty))}>Ghi sổ</GuardButton>
      {note}
    </div>
  );
}

type Mode = '' | 'photo' | 'move' | 'seal' | 'note' | 'release' | 'dispose';
type LostLite = { id: string; status: string; highValue: boolean; storedAt: string | null; label: string };

/** Các bước giao nhận của một món đồ còn giữ */
export function LostActions({ item, canDispose, canSafe }: { item: LostLite; canDispose: boolean; canSafe: boolean }) {
  const [mode, setMode] = useState<Mode>('');
  const { act, pending, note } = useAct();
  const ask = useConfirm();
  const sealed = item.status === 'SEALED_IN_SAFE';
  const btn = (m: Mode, label: string, show = true) => show && <button key={m} className={cn(ui.small, mode === m && 'border-primary')} onClick={() => setMode(mode === m ? '' : m)}>{label}</button>;
  const unseal = async () => {
    const r = await ask({ action: 'hk.lost_unseal', subject: item.label, details: ['Mỗi lần mở niêm phong được ghi vào chuỗi giao nhận kèm lý do.'] });
    if (r?.reason) act(() => unsealLost(item.id, r.reason!), 'Đã mở niêm phong');
  };
  return (
    <div className="space-y-2 border-t pt-2">
      <div className="flex flex-wrap gap-1.5">
        {btn('photo', 'Chụp ảnh')}
        {btn('move', 'Chuyển chỗ cất', !sealed)}
        {btn('seal', 'Niêm phong cất két', !sealed && canSafe)}
        {sealed && canSafe && <button className={ui.small} disabled={pending} onClick={unseal}>Mở niêm phong</button>}
        {btn('note', 'Khách hỏi / ghi chú')}
        {btn('release', 'Trả khách / gửi chuyển phát', !item.highValue || canSafe)}
        {btn('dispose', 'Thanh lý', canDispose)}
      </div>
      {item.highValue && !canSafe && <p className="text-2xs text-muted-foreground">Đồ giá trị cao: niêm phong, mở két và trả khách do người có quyền két (trưởng ca lễ tân, quản lý) thực hiện.</p>}
      {mode === 'photo' && <PhotoForm id={item.id} onDone={() => setMode('')} />}
      {mode === 'move' && <MoveForm item={item} act={act} pending={pending} />}
      {mode === 'seal' && <SealForm item={item} act={act} pending={pending} />}
      {mode === 'note' && <NoteForm item={item} act={act} pending={pending} />}
      {mode === 'release' && <ReleaseForm item={item} act={act} pending={pending} />}
      {mode === 'dispose' && <DisposeForm item={item} act={act} pending={pending} ask={ask} />}
      {note}
    </div>
  );
}

type Act = (fn: () => Promise<{ error?: string }>, ok: string, done?: () => void) => void;

function PhotoForm({ id, onDone }: { id: string; onDone: () => void }) {
  const [stage, setStage] = useState<string>('FOUND');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const upload = async () => {
    const f = file.current?.files?.[0];
    if (!f) return setErr('Chọn ảnh');
    setBusy(true);
    setErr('');
    const fd = new FormData();
    fd.append('file', f);
    const r = await fetch(`/guest-services/lost-photo?id=${id}&stage=${stage}`, { method: 'POST', body: fd });
    setBusy(false);
    if (!r.ok) {
      const j = (await r.json().catch(() => null)) as { message?: string | string[] } | null;
      return setErr(Array.isArray(j?.message) ? j!.message.join(', ') : j?.message ?? 'Không tải được ảnh');
    }
    await refreshLost();
    onDone();
  };
  return (
    <div className="space-y-2">
      <label className="block text-xs">Bước chụp
        <select className={cn(ui.input, 'block')} value={stage} onChange={(e) => setStage(e.target.value)}>
          {LOST_PHOTO_STAGES.map((s) => <option key={s} value={s}>{LOST_PHOTO_STAGE_LABEL[s]}</option>)}
        </select>
      </label>
      <FileInput ref={file} label="Chụp hoặc chọn ảnh" accept="image/*" capture="environment" />
      <button className={ui.primary} disabled={busy} onClick={upload}>{busy ? 'Đang tải…' : 'Tải ảnh lên'}</button>
      {err && <p role="alert" className="text-xs text-destructive">{err}</p>}
    </div>
  );
}

function MoveForm({ item, act, pending }: { item: LostLite; act: Act; pending: boolean }) {
  const [f, setF] = useState({ storedAt: item.storedAt ?? '', note: '' });
  return (
    <div className="space-y-2">
      <input className={ui.input} placeholder="Nơi cất mới" value={f.storedAt} onChange={(e) => setF({ ...f, storedAt: e.target.value })} aria-label="Nơi cất mới" />
      <input className={ui.input} placeholder="Ghi chú (người nhận giữ, lý do chuyển)" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} aria-label="Ghi chú chuyển chỗ" />
      <GuardButton className={ui.primary} disabled={pending} missing={[f.storedAt.trim().length < 2 && 'nơi cất giữ (ít nhất 2 ký tự)']} onClick={() => act(() => moveLost(item.id, { storedAt: f.storedAt.trim(), note: f.note.trim() || undefined }), 'Đã ghi chuyển chỗ')}>Lưu</GuardButton>
    </div>
  );
}

function SealForm({ item, act, pending }: { item: LostLite; act: Act; pending: boolean }) {
  const [f, setF] = useState({ sealNo: '', storedAt: 'Két lễ tân' });
  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2">
        <input className={ui.input} placeholder="Số niêm phong" value={f.sealNo} onChange={(e) => setF({ ...f, sealNo: e.target.value.toUpperCase() })} aria-label="Số niêm phong" />
        <input className={ui.input} placeholder="Két" value={f.storedAt} onChange={(e) => setF({ ...f, storedAt: e.target.value })} aria-label="Két" />
      </div>
      {item.highValue && <p className="text-2xs text-muted-foreground">Cần có ảnh lúc tìm thấy trước khi niêm phong.</p>}
      <GuardButton className={ui.primary} disabled={pending || !/^[A-Za-z0-9-]{3,30}$/.test(f.sealNo)} missing={[f.storedAt.trim().length < 2 && 'nơi cất giữ (ít nhất 2 ký tự)']} onClick={() => act(() => sealLost(item.id, { sealNo: f.sealNo, storedAt: f.storedAt.trim() }), 'Đã niêm phong')}>Niêm phong</GuardButton>
    </div>
  );
}

function NoteForm({ item, act, pending }: { item: LostLite; act: Act; pending: boolean }) {
  const [f, setF] = useState({ kind: 'claim' as 'claim' | 'note', note: '' });
  return (
    <div className="space-y-2">
      <select className={ui.input} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value as 'claim' | 'note' })} aria-label="Loại ghi chú">
        <option value="claim">Khách liên hệ nhận đồ</option>
        <option value="note">Ghi chú khác</option>
      </select>
      <input className={ui.input} placeholder="Nội dung (người hỏi, kênh liên hệ, hẹn nhận…)" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} aria-label="Nội dung" />
      <GuardButton className={ui.primary} disabled={pending} missing={[f.note.trim().length < 5 && 'ghi chú (ít nhất 5 ký tự)']} onClick={() => act(() => noteLost(item.id, f.kind, f.note.trim()), 'Đã ghi')}>Ghi</GuardButton>
    </div>
  );
}

function ReleaseForm({ item, act, pending }: { item: LostLite; act: Act; pending: boolean }) {
  const [f, setF] = useState({ outcome: 'RETURNED' as 'RETURNED' | 'SHIPPED', recipientName: '', idType: 'CCCD', idLast4: '', carrier: '', trackingNo: '', note: '' });
  const ship = f.outcome === 'SHIPPED';
  return (
    <div className="space-y-2">
      <select className={ui.input} value={f.outcome} onChange={(e) => setF({ ...f, outcome: e.target.value as 'RETURNED' | 'SHIPPED' })} aria-label="Cách trả">
        <option value="RETURNED">Khách nhận tại quầy</option>
        <option value="SHIPPED">Gửi chuyển phát cho khách</option>
      </select>
      <input className={ui.input} placeholder={ship ? 'Người nhận (tên trên vận đơn)' : 'Người nhận'} value={f.recipientName} onChange={(e) => setF({ ...f, recipientName: e.target.value })} aria-label="Người nhận" />
      {!ship && item.highValue && (
        <div className="grid grid-cols-2 gap-2">
          <select className={ui.input} value={f.idType} onChange={(e) => setF({ ...f, idType: e.target.value })} aria-label="Giấy tờ đã đối chiếu">
            {LOST_ID_TYPES.map((t) => <option key={t} value={t}>{LOST_ID_TYPE_LABEL[t]}</option>)}
          </select>
          <input className={ui.input} maxLength={4} placeholder="4 ký tự cuối" value={f.idLast4} onChange={(e) => setF({ ...f, idLast4: e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, '') })} aria-label="4 ký tự cuối số giấy tờ" />
        </div>
      )}
      {ship && (
        <div className="grid grid-cols-2 gap-2">
          <input className={ui.input} placeholder="Đơn vị chuyển phát" value={f.carrier} onChange={(e) => setF({ ...f, carrier: e.target.value })} aria-label="Đơn vị chuyển phát" />
          <input className={ui.input} placeholder="Mã vận đơn" value={f.trackingNo} onChange={(e) => setF({ ...f, trackingNo: e.target.value.trim() })} aria-label="Mã vận đơn" />
        </div>
      )}
      <input className={ui.input} placeholder="Ghi chú (đối chiếu mô tả, người giao)" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} aria-label="Ghi chú trả đồ" />
      {item.highValue && <p className="text-2xs text-muted-foreground">Đồ giá trị cao: chụp ảnh {ship ? 'biên nhận chuyển phát' : 'biên bản trả có chữ ký người nhận'} trước khi lưu. Chỉ ghi 4 ký tự cuối số giấy tờ, không ghi cả số.</p>}
      <GuardButton className={ui.primary} disabled={pending || f.recipientName.trim().length < 2} missing={[f.note.trim().length < 3 && 'ghi chú (ít nhất 3 ký tự)']} onClick={() => act(() => releaseLost(item.id, { outcome: f.outcome, recipientName: f.recipientName.trim(), note: f.note.trim(), ...(ship ? { carrier: f.carrier.trim(), trackingNo: f.trackingNo } : item.highValue ? { idType: f.idType, idLast4: f.idLast4 } : {}) }), ship ? 'Đã ghi gửi chuyển phát' : 'Đã trả khách')}>Lưu</GuardButton>
    </div>
  );
}

function DisposeForm({ item, act, pending, ask }: { item: LostLite; act: Act; pending: boolean; ask: ReturnType<typeof useConfirm> }) {
  const [f, setF] = useState({ method: item.highValue ? 'HANDED_TO_AUTHORITY' : 'DONATED', docRef: '' });
  const go = async () => {
    const r = await ask({ action: 'hk.lost_dispose', subject: item.label, details: [LOST_DISPOSAL_LABEL[f.method as keyof typeof LOST_DISPOSAL_LABEL], ...(f.docRef ? [`Biên bản ${f.docRef}`] : [])] });
    if (r?.reason) act(() => disposeLost(item.id, { method: f.method, docRef: f.docRef.trim() || undefined, note: r.reason! }), 'Đã thanh lý');
  };
  return (
    <div className="space-y-2">
      <select className={ui.input} value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })} aria-label="Cách thanh lý">
        {LOST_DISPOSAL_METHODS.filter((m) => !item.highValue || m === 'HANDED_TO_AUTHORITY').map((m) => <option key={m} value={m}>{LOST_DISPOSAL_LABEL[m]}</option>)}
      </select>
      {f.method === 'HANDED_TO_AUTHORITY' && <input className={ui.input} placeholder="Số biên bản giao nộp" value={f.docRef} onChange={(e) => setF({ ...f, docRef: e.target.value })} aria-label="Số biên bản" />}
      <p className="text-2xs text-muted-foreground">{item.highValue ? 'Đồ giá trị cao chưa có người nhận chỉ giao nộp công an / UBND cấp xã, cần ảnh lúc giao.' : 'Đồ thường giữ đủ số ngày quy định mới thanh lý.'}</p>
      <button className={ui.danger} disabled={pending || (f.method === 'HANDED_TO_AUTHORITY' && f.docRef.trim().length < 3)} onClick={go}>Thanh lý</button>
    </div>
  );
}
