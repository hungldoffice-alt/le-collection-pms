'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState } from 'react';
import type { RoomConfig } from '@/lib/api';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { MoneyInput } from '@/components/ui/input';
import { ui } from '@/lib/ui';
import { useConfirm } from '@/components/pms/confirm';
import { cn } from '@/lib/utils';
import { createRoom, createRoomType, updateRoom, updateRoomType } from '../actions';
import { useAct } from '../admin-client';

type RT = RoomConfig['roomTypes'][number];
type Room = RT['rooms'][number];

/** Thêm hoặc sửa hạng phòng: mã không đổi sau khi tạo (đặt phòng, hợp đồng, giá đã tham chiếu) */
export function RoomTypeDialog({ propertyId, type }: { propertyId: string; type?: RT }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState(type?.code ?? '');
  const [name, setName] = useState(type?.name ?? '');
  const [maxAdults, setMaxAdults] = useState(String(type?.maxAdults ?? 2));
  const [maxChildren, setMaxChildren] = useState(type?.maxChildren == null ? '' : String(type.maxChildren));
  const [baseRate, setBaseRate] = useState(type?.baseRate ?? '');
  const [extraBed, setExtraBed] = useState(type?.extraBedRate ?? '0');
  const [minRate, setMinRate] = useState(type?.minRate ?? '');
  const [internal, setInternal] = useState(type ? !type.isSellable : false);
  const confirm = useConfirm();
  const { go, pending, note, setErr } = useAct();
  const valid = (type || /^[A-Z0-9_]{2,12}$/.test(code)) && name.trim().length >= 2 && Number(maxAdults) >= 1 && /^(\d|1\d|20)?$/.test(maxChildren) && /^\d+$/.test(baseRate);
  const save = () => {
    const body = { name: name.trim(), maxAdults: Number(maxAdults), baseRate, extraBedRate: extraBed || '0', isSellable: !internal };
    if (type && type.isSellable !== !internal) {
      void confirm({
        action: 'sys.room_type_house_use',
        subject: `${type.code} · ${type.name}`,
        details: [internal
          ? 'Phòng loại này không còn hiện ở tìm phòng trống, đặt trực tuyến, OTA, lưới giá, và không tính vào công suất, ADR, RevPAR. Chỉ đặt được dạng Nội bộ / Khách mời.'
          : 'Phòng loại này được bán lại trên mọi kênh và tính vào công suất.'],
        confirmLabel: internal ? 'Chuyển sang Nội bộ' : 'Mở bán lại',
      }).then((ok) => ok && go(() => updateRoomType(type.id, { ...body, maxChildren: maxChildren === '' ? null : Number(maxChildren) }), () => setOpen(false)));
      return;
    }
    go(() => (type ? updateRoomType(type.id, { ...body, maxChildren: maxChildren === '' ? null : Number(maxChildren), minRate: minRate || '' }) : createRoomType(propertyId, { code, ...body, ...(maxChildren === '' ? {} : { maxChildren: Number(maxChildren) }) })), () => setOpen(false));
  };
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); setErr(''); }}>
      <DialogTrigger className={type ? ui.small : ui.primary}>{type ? 'Sửa' : 'Thêm hạng phòng'}</DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>{type ? `Hạng phòng ${type.code}` : 'Thêm hạng phòng'}</DialogTitle>
          <DialogDescription>Giá công bố đã gồm phí phục vụ 5% và VAT. Mã hạng phòng không đổi sau khi tạo.</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 text-sm sm:grid-cols-2">
          <label className="space-y-1">Mã<input className={ui.input} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} disabled={!!type} placeholder="DLX" maxLength={12} /></label>
          <label className="space-y-1">Tên<input className={ui.input} value={name} onChange={(e) => setName(e.target.value)} placeholder="Deluxe hướng vườn" /></label>
          <label className="space-y-1">Người lớn tối đa<input type="number" min={1} max={20} className={ui.input} value={maxAdults} onChange={(e) => setMaxAdults(e.target.value)} /></label>
          <label className="space-y-1">Trẻ em tối đa<input type="number" placeholder="Chưa khai báo" min={0} max={20} className={ui.input} value={maxChildren} onChange={(e) => setMaxChildren(e.target.value)} /></label>
          <label className="space-y-1">Giá công bố mỗi đêm<MoneyInput value={baseRate} onValueChange={setBaseRate} /></label>
          <label className="space-y-1">Phụ thu giường phụ mỗi đêm<MoneyInput value={extraBed} onValueChange={setExtraBed} /></label>
          {type && <label className="space-y-1">Giá sàn mỗi đêm (để trống = không đặt)<MoneyInput value={minRate} onValueChange={setMinRate} /><span className="block text-xs text-muted-foreground">Nhập giá tay thấp hơn mức này cần quản lý duyệt và ghi lý do.</span></label>}
          <label className="flex items-start gap-3 sm:col-span-2">
            <input type="checkbox" className="mt-1 size-5" checked={internal} onChange={(e) => setInternal(e.target.checked)} />
            <span>
              <span className="font-medium">Không mở bán (nội bộ)</span>
              <span className="block text-muted-foreground">Chỉ cho nhân viên hoặc khách mời ở, giá 0. Không hiện trên OTA, đặt trực tuyến, lưới giá; không tính công suất.</span>
            </span>
          </label>
        </div>
        {note}
        <GuardButton className={ui.primary} disabled={pending} missing={[!valid]} onClick={save}>{type ? 'Lưu hạng phòng' : 'Tạo hạng phòng'}</GuardButton>
      </DialogContent>
    </Dialog>
  );
}

/** Thêm phòng vào hạng */
export function AddRoom({ propertyId, roomTypeId }: { propertyId: string; roomTypeId: string }) {
  const [num, setNum] = useState('');
  const { go, pending, note } = useAct();
  return (
    <form className="flex flex-wrap items-center gap-2" onSubmit={(e) => { e.preventDefault(); go(() => createRoom(propertyId, { number: num.trim(), roomTypeId }), () => setNum('')); }}>
      <input aria-label="Số phòng mới" className={cn(ui.input, 'w-28')} value={num} onChange={(e) => setNum(e.target.value)} placeholder="Số phòng" maxLength={12} />
      <GuardButton className={ui.small} disabled={pending} missing={[!num.trim() && 'số phòng']} blocked={num.trim() && !/^[A-Za-z0-9-]{1,12}$/.test(num.trim()) && 'Số phòng chỉ gồm chữ, số, gạch nối, tối đa 12 ký tự.'}>Thêm phòng</GuardButton>
      {note}
    </form>
  );
}

/** Phòng: đổi hạng hoặc ngừng dùng / dùng lại. API chặn khi phòng còn đặt phòng từ ngày kinh doanh trở đi. */
export function RoomChip({ room, types }: { room: Room; types: RT[] }) {
  const [open, setOpen] = useState(false);
  const cur = types.find((t) => t.rooms.some((r) => r.id === room.id));
  const [typeId, setTypeId] = useState(cur?.id ?? '');
  const { go, pending, note, setErr } = useAct();
  const ask = useConfirm();
  const toggle = async (isActive: boolean) => {
    if (await ask({ action: 'sys.room_toggle', subject: `Phòng ${room.number}`, details: [isActive ? 'Phòng hiện lại trên sơ đồ, được bán và nhận khách.' : 'Phòng ẩn khỏi sơ đồ và không bán được. Lịch sử đặt phòng giữ nguyên.'], confirmLabel: isActive ? 'Dùng lại phòng' : 'Ngừng dùng phòng', danger: !isActive })) go(() => updateRoom(room.id, { isActive }), () => setOpen(false));
  };
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); setErr(''); setTypeId(cur?.id ?? ''); }}>
      <DialogTrigger className={cn('inline-flex h-11 min-w-14 items-center justify-center gap-1 rounded-md border px-3 text-sm font-medium tabular-nums hover:border-primary', !room.isActive && 'border-dashed text-muted-foreground line-through')} aria-label={`Phòng ${room.number}${room.isActive ? '' : ', ngừng dùng'}`}>
        {room.number}
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Phòng {room.number}</DialogTitle>
          <DialogDescription>{room.isActive ? 'Đang dùng' : 'Đã ngừng dùng'}{room.kind !== 'STANDARD' ? `. Loại ${room.kind}` : ''}</DialogDescription>
        </DialogHeader>
        <div className="grid gap-3 text-sm sm:grid-cols-[1fr_auto] sm:items-end">
          <label className="space-y-1">Hạng phòng
            <select className={ui.input} value={typeId} onChange={(e) => setTypeId(e.target.value)}>
              {types.map((t) => <option key={t.id} value={t.id}>{t.code}: {t.name}</option>)}
            </select>
          </label>
          <button className={ui.ghost} disabled={pending || typeId === cur?.id} onClick={() => go(() => updateRoom(room.id, { roomTypeId: typeId }), () => setOpen(false))}>Đổi hạng</button>
        </div>
        {room.isActive ? (
          <button className={ui.danger} disabled={pending} onClick={() => toggle(false)}>Ngừng dùng phòng</button>
        ) : (
          <button className={ui.primary} disabled={pending} onClick={() => toggle(true)}>Dùng lại phòng</button>
        )}
        <p className="text-xs text-muted-foreground">Phòng còn đặt phòng hoặc đang khoá hỏng từ ngày kinh doanh trở đi thì phải chuyển khách trước khi đổi hạng hoặc ngừng dùng.</p>
        {note}
      </DialogContent>
    </Dialog>
  );
}

/** Phase 35: lưu trữ hạng phòng thay vì xoá (giữ lịch sử đặt phòng, giá); mở lại được */
export function RoomTypeArchive({ id, active, code }: { id: string; active: boolean; code: string }) {
  const { go, pending, note } = useAct();
  const ask = useConfirm();
  return (
    <span className="inline-flex flex-col items-end gap-1">
      <button className={ui.small} disabled={pending} onClick={async () => {
        if (active && !(await ask({ action: 'sys.room_toggle', subject: `Hạng ${code}`, details: ['Lưu trữ: không còn chọn khi thêm phòng, không hiện khi tìm phòng trống. Lịch sử đặt phòng, giá vẫn giữ.', 'Chỉ làm được khi hạng không còn phòng đang dùng và không còn đặt phòng chờ xếp.'], confirmLabel: 'Lưu trữ hạng', danger: false }))) return;
        go(() => updateRoomType(id, { isActive: !active }));
      }}>{active ? 'Lưu trữ hạng' : 'Mở lại hạng'}</button>
      {note}
    </span>
  );
}

export function InactiveBadge({ n }: { n: number }) {
  return n ? <Badge variant="outline">{n} phòng ngừng dùng</Badge> : null;
}
