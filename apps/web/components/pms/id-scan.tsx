'use client';
import { fmtDate } from '@lc/shared';
import { useCallback, useState } from 'react';
import { Camera, ImageUp, ScanLine } from 'lucide-react';
import { CameraScan, PhotoScan } from '@/components/pms/id-scan-capture';
import { parseIdText, type ScannedId } from '@lc/shared';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';

type Mode = 'device' | 'camera' | 'photo';
const dmy = (iso?: string) => (iso ? fmtDate(iso) : '—');
const SEX: Record<string, string> = { MALE: 'Nam', FEMALE: 'Nữ', OTHER: 'Khác' };

/**
 * Quét giấy tờ cho khai báo lưu trú: CCCD (mã QR) và hộ chiếu (MRZ).
 * Ba cách: súng quét 2D / máy đọc hộ chiếu cắm USB (gõ như bàn phím vào ô), camera (khung ngắm đúng cỡ thẻ / trang hộ chiếu), hoặc ảnh chụp.
 * Chỉ lấy các trường thông tin để điền form, không lưu và không gửi ảnh giấy tờ.
 */
export function IdScanButton({ onResult, label = 'Quét giấy tờ', className }: { onResult: (r: ScannedId) => void; label?: string; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={cn(ui.small, 'inline-flex items-center gap-1.5', className)} onClick={() => setOpen(true)}>
        <ScanLine className="size-4" aria-hidden />
        {label}
      </button>
      {open && <IdScanDialog onClose={() => setOpen(false)} onResult={(r) => { onResult(r); setOpen(false); }} />}
    </>
  );
}

function IdScanDialog({ onClose, onResult }: { onClose: () => void; onResult: (r: ScannedId) => void }) {
  const [mode, setMode] = useState<Mode>('device');
  const [text, setText] = useState('');
  const [res, setRes] = useState<ScannedId | null>(null);
  const [status, setStatus] = useState('');
  const take = useCallback((raw: string) => {
    const r = parseIdText(raw);
    if (r) {
      setRes(r);
      setStatus('');
    }
    return r;
  }, []);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Quét giấy tờ</DialogTitle>
          <DialogDescription>CCCD gắn chip, thẻ căn cước: mã QR mặt trước (hoặc 3 dòng chữ mặt sau). Hộ chiếu: 2 dòng chữ cuối trang thông tin (MRZ). Đọc ngay trên máy, ảnh không lưu, không gửi đi.</DialogDescription>
        </DialogHeader>
        {!res ? (
          <>
            <div className="flex gap-1 rounded-lg bg-muted p-1 text-sm" role="tablist">
              {([['device', 'Máy quét', ScanLine], ['camera', 'Camera', Camera], ['photo', 'Ảnh chụp', ImageUp]] as const).map(([k, l, Icon]) => (
                <button key={k} type="button" role="tab" aria-selected={mode === k} onClick={() => { setMode(k); setStatus(''); }} className={cn('flex h-10 flex-1 items-center justify-center gap-1.5 rounded-md sm:h-8', mode === k ? 'bg-card font-medium shadow-sm' : 'text-muted-foreground')}>
                  <Icon className="size-4" aria-hidden />
                  {l}
                </button>
              ))}
            </div>
            {mode === 'device' && (
              <label className="block text-xs text-muted-foreground">
                Đặt con trỏ vào ô rồi quét bằng súng quét 2D hoặc máy đọc hộ chiếu. Cũng có thể dán nội dung vào đây.
                <textarea
                  autoFocus
                  rows={4}
                  className={cn(ui.input, 'mt-1 h-auto font-mono text-xs')}
                  value={text}
                  onChange={(e) => { setText(e.target.value); if (!take(e.target.value) && e.target.value.trim().length > 40) setStatus('Chưa đọc được. Quét lại hoặc thử camera.'); }}
                  placeholder="079090001234|…|NGUYEN VAN A|…  hoặc  P<KORKIM<<MINJUN<<<…"
                />
              </label>
            )}
            {mode === 'camera' && <CameraScan onText={take} setStatus={setStatus} />}
            {mode === 'photo' && <PhotoScan onText={take} setStatus={setStatus} />}
            {status && <p role="status" className="text-sm text-muted-foreground">{status}</p>}
          </>
        ) : (
          <div className="space-y-3">
            <dl className="grid grid-cols-[8rem_1fr] gap-x-3 gap-y-1.5 rounded-lg border p-3 text-sm">
              <dt className="text-muted-foreground">Giấy tờ</dt><dd>{res.idType === 'CCCD' ? 'CCCD' : res.idType === 'PASSPORT' ? 'Hộ chiếu' : 'Giấy tờ khác'} <span className="font-mono">{res.idNumber}</span></dd>
              <dt className="text-muted-foreground">Họ và tên</dt><dd className="font-medium">{res.fullName}</dd>
              <dt className="text-muted-foreground">Ngày sinh</dt><dd>{dmy(res.dateOfBirth)}</dd>
              <dt className="text-muted-foreground">Giới tính</dt><dd>{res.gender ? SEX[res.gender] : '—'}</dd>
              <dt className="text-muted-foreground">Quốc tịch</dt><dd>{res.nationality || '—'}</dd>
              {res.address && <><dt className="text-muted-foreground">Thường trú</dt><dd>{res.address}</dd></>}
              {res.expiry && <><dt className="text-muted-foreground">Hết hạn</dt><dd>{dmy(res.expiry)}</dd></>}
            </dl>
            {res.warnings.map((w) => <p key={w} className="text-sm text-warning">{w}</p>)}
            {res.source === 'MRZ' && <p className="text-xs text-muted-foreground">Thị thực, ngày nhập cảnh, cửa khẩu không có trong MRZ: nhập tay sau khi điền.</p>}
          </div>
        )}
        <DialogFooter>
          {res && <button type="button" className={ui.ghost} onClick={() => { setRes(null); setText(''); }}>Quét lại</button>}
          <button type="button" className={ui.primary} disabled={!res} onClick={() => res && onResult(res)}>Điền vào</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
