'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { useRouter } from 'next/navigation';
import { useState, useTransition } from 'react';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from '@/components/ui/dialog';
import { Textarea } from '@/components/ui/input';
import { money } from '@/lib/format';
import { cn } from '@/lib/utils';
import { groupCheckIn, groupCheckOut, roomingList, type RoomingRow } from '../actions';

const COLS = ['fullName', 'roomType', 'roomNumber', 'adults', 'children', 'nationality'] as const;
const dm = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}`;

/** Đọc rooming list dán từ Excel (cột cách bằng tab) hoặc CSV: Họ tên, Hạng phòng, Số phòng, Người lớn, Trẻ em, Quốc tịch. */
function parse(text: string) {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const rows = lines.map((l) => l.split(l.includes('\t') ? '\t' : /[;,]/).map((c) => c.trim()));
  if (rows[0] && /họ|tên|name/i.test(rows[0][0])) rows.shift();
  return rows.map((c) => {
    const o: Record<string, unknown> = {};
    COLS.forEach((k, i) => {
      const v = c[i];
      if (!v) return;
      o[k] = k === 'adults' || k === 'children' ? Number(v) : v;
    });
    return o;
  });
}

/** Nhập rooming list: dán danh sách, kiểm tra xếp phòng, rồi tạo cả đoàn một lần. */
export function RoomingListDialog({ eventId, types }: { eventId: string; types: string[] }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [plan, setPlan] = useState<{ created: boolean; errors: number; rows: RoomingRow[] } | null>(null);
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  const rows = parse(text);
  const send = (dryRun: boolean) =>
    start(async () => {
      setErr('');
      const r = await roomingList(eventId, rows, dryRun);
      if (r.error) return setErr(r.error);
      setPlan(r.data ?? null);
      if (r.data?.created) router.refresh();
    });
  return (
    <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) { setPlan(null); setErr(''); if (plan?.created) setText(''); } }}>
      <DialogTrigger asChild><Button variant="outline">Nhập rooming list</Button></DialogTrigger>
      <DialogContent className="sm:max-w-2xl">
        <DialogHeader>
          <DialogTitle>Nhập rooming list</DialogTitle>
          <DialogDescription>Dán từ Excel, mỗi dòng một phòng: Họ tên, Hạng phòng ({types.join(', ')}), Số phòng (bỏ trống để tự xếp), Người lớn, Trẻ em, Quốc tịch. Ngày ở mặc định theo khối phòng.</DialogDescription>
        </DialogHeader>
        {!plan?.created && (
          <Textarea aria-label="Rooming list" className="h-40 font-mono text-xs" placeholder={`Nguyễn Văn An\t${types[0] ?? 'DLX'}\t\t2\t0\tVN`} value={text} onChange={(e) => { setText(e.target.value); setPlan(null); }} />
        )}
        {plan && (
          <div className="max-h-72 overflow-auto rounded-lg border">
            <table className="w-full text-sm">
              <thead className="sticky top-0 bg-muted text-left text-xs text-muted-foreground"><tr><th className="p-2">#</th><th className="p-2">Khách</th><th className="p-2">Phòng</th><th className="p-2">Ngày</th><th className="p-2 text-right">Giá đêm</th></tr></thead>
              <tbody>
                {plan.rows.map((r) => (
                  <tr key={r.line} className={cn('border-t align-top', r.error && 'bg-destructive/5')}>
                    <td className="p-2 tabular-nums text-muted-foreground">{r.line}</td>
                    <td className="p-2">{r.fullName}{r.reservation && <div className="text-xs text-muted-foreground">{r.reservation.code}</div>}</td>
                    <td className="p-2">{r.error ? <span className="text-destructive">{r.error}</span> : `${r.roomNumber} (${r.roomType})`}</td>
                    <td className="whitespace-nowrap p-2 tabular-nums">{dm(r.checkIn)} đến {dm(r.checkOut)}</td>
                    <td className="p-2 text-right tabular-nums">{r.rate ? money(r.rate) : ''}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {err && <Alert variant="destructive">{err}</Alert>}
        {plan?.created && <Alert variant="success">Đã tạo {plan.rows.length} đặt phòng cho đoàn.</Alert>}
        {plan && !plan.created && plan.errors > 0 && <Alert variant="destructive">{plan.errors} dòng lỗi. Sửa danh sách rồi kiểm tra lại; chưa tạo đặt phòng nào.</Alert>}
        <DialogFooter>
          {!plan?.created && <GuardButton as={Button} variant="outline" disabled={pending} blocked={(rows.length === 0 && 'Chưa có dòng nào để gửi.')} onClick={() => send(true)}>Kiểm tra {rows.length ? `${rows.length} dòng` : ''}</GuardButton>}
          {plan && !plan.created && plan.errors === 0 && <Button disabled={pending} onClick={() => send(false)}>Tạo {plan.rows.length} đặt phòng</Button>}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

/** Nhận / trả phòng cả đoàn. Phòng nào lỗi (ví dụ còn nợ) được liệt kê riêng, các phòng khác vẫn xử lý. */
export function GroupStayActions({ eventId, arrivals, departures }: { eventId: string; arrivals: number; departures: number }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [out, setOut] = useState<{ ok: string; failed: { code: string; error: string }[] } | null>(null);
  const [err, setErr] = useState('');
  const go = (fn: typeof groupCheckIn, verb: string) =>
    start(async () => {
      setErr('');
      setOut(null);
      const r = await fn(eventId);
      if (r.error) return setErr(r.error);
      setOut({ ok: `${verb} ${r.data?.done.length ?? 0} phòng`, failed: r.data?.failed ?? [] });
      router.refresh();
    });
  if (!arrivals && !departures && !out) return null;
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        {arrivals > 0 && <Button disabled={pending} onClick={() => go(groupCheckIn, 'Đã nhận')}>Nhận phòng cả đoàn ({arrivals})</Button>}
        {departures > 0 && <Button variant="outline" disabled={pending} onClick={() => go(groupCheckOut, 'Đã trả')}>Trả phòng cả đoàn ({departures})</Button>}
      </div>
      {err && <Alert variant="destructive">{err}</Alert>}
      {out && (
        <Alert variant={out.failed.length ? 'destructive' : 'success'}>
          {out.ok}.
          {out.failed.length > 0 && <ul className="mt-1 list-disc pl-5">{out.failed.map((f) => <li key={f.code}>{f.code}: {f.error}</li>)}</ul>}
        </Alert>
      )}
    </div>
  );
}
