'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useState } from 'react';
import { UsersRound } from 'lucide-react';
import { PrintPreviewDialog, type PrintDoc } from '@/components/pms/print-preview';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { dm } from '@/lib/format';
import { groupCardHref } from '@/lib/group-card';

interface Row { id: string; code: string; guest: string; agent: string | null; rooms: string; checkIn: string; checkOut: string }

/** Chọn các đặt phòng của một đoàn trong danh sách đang lọc rồi in chung một phiếu đăng ký. */
export function GroupCardPicker({ propertyId, rows }: { propertyId: string; rows: Row[] }) {
  const [open, setOpen] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [doc, setDoc] = useState<PrintDoc | null>(null);
  if (!rows.length) return null;
  // Đổi bộ lọc thì chỉ tính các đặt phòng còn trong danh sách
  const ids = rows.filter((r) => picked.has(r.id)).map((r) => r.id);
  const all = ids.length === rows.length;
  const toggle = (id: string) => setPicked((s) => { const n = new Set(s); if (!n.delete(id)) n.add(id); return n; });
  const show = () => {
    setOpen(false);
    setDoc({ title: 'Phiếu đăng ký theo đoàn', href: groupCardHref(propertyId, { ids }), langs: true, lang: 'both', price: false });
  };
  return (
    <>
      <Button variant="outline" onClick={() => { setPicked(new Set()); setOpen(true); }}><UsersRound />Phiếu đăng ký theo đoàn</Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-xl">
          <DialogHeader>
            <DialogTitle>Phiếu đăng ký theo đoàn</DialogTitle>
            <DialogDescription>Chọn các đặt phòng của đoàn trong danh sách đang lọc. Không thấy đủ: tìm theo tên đoàn, mã đối tác hoặc lọc ngày đến trước.</DialogDescription>
          </DialogHeader>
          <label className="flex min-h-11 items-center gap-3 px-3 text-sm font-medium">
            <input type="checkbox" className="size-5 accent-primary" checked={all} onChange={() => setPicked(all ? new Set() : new Set(rows.map((r) => r.id)))} />
            Chọn tất cả ({rows.length})
          </label>
          <ul className="max-h-[50dvh] divide-y overflow-y-auto rounded-lg border text-sm">
            {rows.map((r) => (
              <li key={r.id}>
                <label className="flex min-h-11 cursor-pointer items-center gap-3 px-3 py-2 hover:bg-muted/50">
                  <input type="checkbox" className="size-5 shrink-0 accent-primary" checked={picked.has(r.id)} onChange={() => toggle(r.id)} />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{r.guest}</span>
                    <span className="block text-xs text-muted-foreground">{r.rooms ? `Phòng ${r.rooms}` : 'Chưa xếp phòng'} · {dm(r.checkIn)} đến {dm(r.checkOut)} · {r.code}{r.agent ? ` · ${r.agent}` : ''}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <DialogFooter>
            <GuardButton as={Button} blocked={(!ids.length && 'Chưa chọn mục nào.')} onClick={show}>Xem phiếu{ids.length ? ` (${ids.length} đặt phòng)` : ''}</GuardButton>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <PrintPreviewDialog doc={doc} onClose={() => setDoc(null)} />
    </>
  );
}
