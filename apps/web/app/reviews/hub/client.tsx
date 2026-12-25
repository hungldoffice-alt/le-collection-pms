'use client';
import { FileInput } from '@/components/pms/file-input';
import { GuardButton } from '@/components/pms/guard-button';
import { useState, useTransition } from 'react';
import { REPUTATION_TOPIC_LABEL, REPUTATION_TOPICS } from '@lc/shared';
import { useConfirm } from '@/components/pms/confirm';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';
import { importReviews, recoveryOutreach, recoveryResolve, tagReview } from '../actions';

const CHANNELS: [string, string][] = [['PHONE', 'Gọi điện'], ['ZALO', 'Zalo'], ['EMAIL', 'Email'], ['IN_PERSON', 'Gặp trực tiếp'], ['OTA_MESSAGE', 'Tin nhắn trên kênh'], ['OTHER', 'Khác']];

function useRun() {
  const [err, setErr] = useState('');
  const [ok, setOk] = useState('');
  const [busy, start] = useTransition();
  const go = (fn: () => Promise<{ error?: string }>, done: string, after?: () => void) =>
    start(async () => {
      setErr('');
      setOk('');
      const r = await fn();
      if (r.error) setErr(r.error);
      else {
        setOk(done);
        after?.();
      }
    });
  const note = (err || ok) && <p role={err ? 'alert' : undefined} className={cn('text-xs', err ? 'text-destructive' : 'text-success')}>{err || ok}</p>;
  return { busy, go, note };
}

/** Ghi đã liên hệ khách, rồi đóng việc khôi phục (ghi cách đã xử lý) */
export function RecoveryActions({ id, status, subject }: { id: string; status: string; subject: string }) {
  const [channel, setChannel] = useState('PHONE');
  const [note, setNote] = useState('');
  const [fix, setFix] = useState('');
  const ask = useConfirm();
  const { busy, go, note: msg } = useRun();
  return (
    <div className="space-y-2">
      {status === 'UNANSWERED' && (
        <div className="grid gap-2 sm:grid-cols-[10rem_1fr_auto]">
          <select className={ui.input} value={channel} onChange={(e) => setChannel(e.target.value)} aria-label="Cách liên hệ">{CHANNELS.map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select>
          <input className={ui.input} placeholder="Đã nói gì với khách (tối thiểu 5 ký tự)" value={note} onChange={(e) => setNote(e.target.value)} aria-label="Nội dung liên hệ" />
          <GuardButton className={ui.primary} disabled={busy} missing={[note.trim().length < 5 && 'ghi chú (ít nhất 5 ký tự)']} onClick={() => go(() => recoveryOutreach(id, channel, note.trim()), 'Đã ghi liên hệ khách', () => setNote(''))}>Đã liên hệ</GuardButton>
        </div>
      )}
      <div className="grid gap-2 sm:grid-cols-[1fr_auto]">
        <input className={ui.input} placeholder="Cách đã xử lý: hoàn tiền, tặng dịch vụ, sửa phòng… (tối thiểu 10 ký tự)" value={fix} onChange={(e) => setFix(e.target.value)} aria-label="Cách đã xử lý" />
        <button
          className={ui.ghost}
          disabled={busy || fix.trim().length < 10}
          onClick={async () => {
            if (await ask({ action: 'rep.recovery_resolve', subject, details: [fix.trim()] })) go(() => recoveryResolve(id, fix.trim()), 'Đã đóng việc khôi phục', () => setFix(''));
          }}
        >Xử lý xong</button>
      </div>
      {msg}
    </div>
  );
}

/** Gắn mã đặt phòng, sửa chủ đề */
export function TagEditor({ id, topics, reservationCode }: { id: string; topics: string[]; reservationCode: string | null }) {
  const [open, setOpen] = useState(false);
  const [sel, setSel] = useState<string[]>(topics);
  const [ref, setRef] = useState(reservationCode ?? '');
  const { busy, go, note } = useRun();
  if (!open) return <button className="text-xs underline" onClick={() => setOpen(true)}>Sửa chủ đề, đặt phòng</button>;
  return (
    <div className="space-y-2 rounded-md border p-2">
      <div className="flex flex-wrap gap-3 text-xs">
        {REPUTATION_TOPICS.map((t) => (
          <label key={t} className="flex items-center gap-1"><input type="checkbox" className="size-4" checked={sel.includes(t)} onChange={(e) => setSel(e.target.checked ? [...sel, t] : sel.filter((x) => x !== t))} />{REPUTATION_TOPIC_LABEL[t]}</label>
        ))}
      </div>
      <div className="flex flex-wrap gap-2">
        <input className={cn(ui.input, 'w-56')} placeholder="Mã đặt phòng PMS hoặc mã booking kênh" value={ref} onChange={(e) => setRef(e.target.value)} aria-label="Mã đặt phòng" />
        <button className={ui.small} onClick={() => setOpen(false)}>Đóng</button>
        <button className={ui.small} disabled={busy} onClick={() => go(() => tagReview(id, { topics: sel, reservationRef: ref.trim() || null }), 'Đã lưu', () => setOpen(false))}>Lưu</button>
      </div>
      {note}
    </div>
  );
}

const SCALE: Record<string, 5 | 10> = { GOOGLE: 5, BOOKING: 10, AGODA: 10, EXPEDIA: 10, TRIPADVISOR: 5, TRAVELOKA: 10, AIRBNB: 5, SURVEY: 5, OTHER: 5 };
const HEAD = ['source', 'externalId', 'rating', 'reviewedAt', 'title', 'body', 'reviewerName', 'reservationRef'];

/** Tách CSV (dấu phẩy hoặc chấm phẩy, ngoặc kép) */
function parseCsv(text: string): string[][] {
  const sep = (text.split('\n')[0].match(/;/g)?.length ?? 0) > (text.split('\n')[0].match(/,/g)?.length ?? 0) ? ';' : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c;
    } else if (c === '"') q = true;
    else if (c === sep) { row.push(cur); cur = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cur); cur = '';
      if (row.some((x) => x.trim())) rows.push(row);
      row = [];
    } else cur += c;
  }
  row.push(cur);
  if (row.some((x) => x.trim())) rows.push(row);
  return rows;
}
/** dd/mm/yyyy hoặc yyyy-mm-dd → ISO */
const isoDate = (v: string) => {
  const m = v.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : v.trim();
};

/** Tải đánh giá xuất từ trang quản trị kênh (CSV): trùng mã đánh giá trên kênh thì bỏ qua */
export function ImportReviews({ pid }: { pid: string }) {
  const [text, setText] = useState('');
  const [result, setResult] = useState<{ created: number; duplicates: number; recovery: number; errors: { row: number; message: string }[] } | null>(null);
  const { busy, go, note } = useRun();
  const rows = (() => {
    const all = parseCsv(text.trim());
    if (!all.length) return [];
    const head = all[0].map((h) => h.trim());
    const idx = (k: string) => head.indexOf(k);
    if (idx('source') < 0 || idx('rating') < 0 || idx('body') < 0) return [];
    return all.slice(1).map((r) => {
      const get = (k: string) => (idx(k) >= 0 ? (r[idx(k)] ?? '').trim() : '');
      const source = get('source').toUpperCase();
      const o: Record<string, unknown> = { source, scale: SCALE[source] ?? 5, rating: Number(get('rating').replace(',', '.')), reviewedAt: isoDate(get('reviewedAt')), body: get('body') };
      for (const k of ['externalId', 'title', 'reviewerName', 'reservationRef']) if (get(k)) o[k] = get(k);
      return o;
    });
  })();
  return (
    <div className="space-y-2 text-sm">
      <p className="text-xs text-muted-foreground">Dán CSV có dòng tiêu đề: {HEAD.join(', ')}. Kênh: GOOGLE, BOOKING, AGODA, EXPEDIA, TRIPADVISOR, TRAVELOKA, AIRBNB, OTHER (thang điểm theo kênh). Ngày dạng dd/mm/yyyy. Tối đa 500 dòng mỗi lần.</p>
      <textarea className={cn(ui.input, 'min-h-28 font-mono text-xs')} value={text} onChange={(e) => { setText(e.target.value); setResult(null); }} aria-label="Nội dung CSV" />
      <div className="flex flex-wrap items-center gap-3">
        <FileInput label="Chọn tệp CSV" accept=".csv,text/csv" onChange={async (e) => { const f = e.target.files?.[0]; if (f) setText(await f.text()); }} />
        <GuardButton className={ui.primary} disabled={busy || rows.length > 500} blocked={(rows.length === 0 && 'Chưa có dòng nào để gửi.')} onClick={() => go(async () => { const r = await importReviews(pid, rows); if (r.data) setResult(r.data); return r; }, `Đã tải ${rows.length} dòng`, () => setText(''))}>Tải {rows.length > 0 ? `${rows.length} đánh giá` : 'lên'}</GuardButton>
        {text.trim() && rows.length === 0 && <span className="text-xs text-destructive">Thiếu cột source, rating hoặc body</span>}
      </div>
      {result && <p className="text-xs">Thêm {result.created}, trùng bỏ qua {result.duplicates}, điểm thấp cần liên hệ {result.recovery}{result.errors.length > 0 && <span className="text-destructive">; lỗi: {result.errors.map((e) => `dòng ${e.row} ${e.message}`).join('; ')}</span>}</p>}
      {note}
    </div>
  );
}
