'use client';
import { GuardButton } from '@/components/pms/guard-button';
import Link from 'next/link';
import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import { ArrowUp, Check, Loader2, Sparkles, TriangleAlert } from 'lucide-react';
import { parseMarkdown, type MdBlock, type MdInline } from '@lc/shared';
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from '@/components/ui/sheet';
import { useCan } from '@/components/pms/access';
import { propertyStyle } from '@/components/pms/property';
import { askCopilotAction, copilotStatusAction, type CopilotStatus, type CopilotToolUse, type CopilotTurn } from '@/app/copilot-actions';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';

interface Msg extends CopilotTurn {
  tools?: CopilotToolUse[];
  incomplete?: boolean;
  error?: boolean;
}

const STORE = 'lc_copilot';
const MAX_KEEP = 20;
const SUGGEST = [
  'Công suất, ADR và doanh thu hôm qua của từng cơ sở?',
  'Sổ đặt phòng 30 ngày tới so với cùng kỳ năm trước thế nào?',
  'Hôm nay còn bao nhiêu phòng bẩn, phiếu kỹ thuật gấp nào đang mở?',
  'Đối tác nào còn nợ quá hạn trên 30 ngày?',
];

/* ------------------------------------------------------------------ Markdown tối giản (không HTML, chỉ liên kết trong PMS) */

function Inline({ parts }: { parts: MdInline[] }) {
  return (
    <>
      {parts.map((p, i) =>
        p.t === 'bold' ? (
          <strong key={i} className="font-semibold">{p.v}</strong>
        ) : p.t === 'code' ? (
          <code key={i} className="rounded bg-muted px-1 py-0.5 text-[0.85em]">{p.v}</code>
        ) : p.t === 'link' ? (
          <Link key={i} href={p.href} className="font-medium text-primary underline underline-offset-2">{p.v}</Link>
        ) : (
          <Fragment key={i}>{p.v}</Fragment>
        ),
      )}
    </>
  );
}

function Markdown({ text }: { text: string }) {
  const blocks: MdBlock[] = parseMarkdown(text);
  return (
    <div className="grid gap-2.5 text-sm leading-relaxed">
      {blocks.map((b, i) => {
        if (b.t === 'h') return <p key={i} className="font-semibold text-foreground"><Inline parts={b.inl} /></p>;
        if (b.t === 'p') return <p key={i}><Inline parts={b.inl} /></p>;
        if (b.t === 'code') return <pre key={i} className="overflow-x-auto rounded-md bg-muted p-2 text-xs">{b.v}</pre>;
        if (b.t !== 'table') {
          const L = b.t === 'ul' ? 'ul' : 'ol';
          return (
            <L key={i} className={cn('grid gap-1 pl-5', b.t === 'ul' ? 'list-disc' : 'list-decimal')}>
              {b.items.map((it, k) => <li key={k}><Inline parts={it} /></li>)}
            </L>
          );
        }
        return (
          <div key={i} className="overflow-x-auto rounded-md border">
            <table className="w-full text-xs [&_td]:px-2 [&_td]:py-1.5 [&_th]:px-2 [&_th]:py-1.5">
              <thead className="bg-muted/60 text-left">
                <tr>{b.head.map((h, k) => <th key={k} className={cn('font-medium', b.align[k] === 'right' && 'text-right', b.align[k] === 'center' && 'text-center')}><Inline parts={h} /></th>)}</tr>
              </thead>
              <tbody className="divide-y tabular-nums">
                {b.rows.map((r, k) => (
                  <tr key={k}>{b.head.map((_, c) => <td key={c} className={cn(b.align[c] === 'right' && 'text-right', b.align[c] === 'center' && 'text-center')}><Inline parts={r[c] ?? []} /></td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      })}
    </div>
  );
}

/* ------------------------------------------------------------------ khung trò chuyện */

function readStore(): Msg[] {
  try {
    const v = JSON.parse(sessionStorage.getItem(STORE) ?? '[]') as Msg[];
    return Array.isArray(v) ? v.filter((m) => m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string').slice(-MAX_KEEP) : [];
  } catch {
    return [];
  }
}

/**
 * Bộ AI phần 3: trợ lý điều hành, mở bằng nút ✦ trên thanh trên hoặc Ctrl+J (⌘J trên Mac).
 * Hội thoại chỉ giữ trong thẻ trình duyệt (sessionStorage), máy chủ không lưu. AI chỉ đọc dữ liệu tài khoản được xem.
 */
export function CopilotButton({ propertyId }: { propertyId: string | null }) {
  const can = useCan();
  const allowed = can('AI.COPILOT', propertyId);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<CopilotStatus | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (!allowed) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'j') {
        e.preventDefault();
        setOpen((o) => !o);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [allowed]);

  useEffect(() => {
    if (!open) return;
    setMsgs(readStore());
    let live = true;
    setStatus(null);
    copilotStatusAction(propertyId).then((s) => live && setStatus(s), () => live && setStatus({ available: false, propertyId: null, reason: 'Không kiểm được trạng thái trợ lý. Thử lại sau.' }));
    window.setTimeout(() => inputRef.current?.focus(), 50);
    return () => {
      live = false;
    };
  }, [open, propertyId]);

  useEffect(() => {
    try {
      if (msgs.length) sessionStorage.setItem(STORE, JSON.stringify(msgs.slice(-MAX_KEEP)));
      else sessionStorage.removeItem(STORE);
    } catch {
      /* trình duyệt chặn lưu tạm: hội thoại mất khi tải lại trang */
    }
    endRef.current?.scrollIntoView({ block: 'end' });
  }, [msgs]);

  useEffect(() => {
    if (!busy) return;
    setElapsed(0);
    const t = window.setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => window.clearInterval(t);
  }, [busy]);

  const send = useCallback(
    async (q: string) => {
      const text = q.trim().slice(0, 4000);
      if (!text || busy) return;
      const next: Msg[] = [...msgs, { role: 'user', text }];
      setMsgs(next);
      setDraft('');
      setBusy(true);
      const r = await askCopilotAction(propertyId, next.filter((m) => !m.error).map(({ role, text: t }) => ({ role, text: t }))).catch(() => ({ error: 'Mất kết nối tới máy chủ. Thử lại sau.', data: undefined }));
      setBusy(false);
      if (r.data) setMsgs([...next, { role: 'assistant', text: r.data.answer, tools: r.data.tools, incomplete: r.data.incomplete }]);
      else setMsgs([...next, { role: 'assistant', text: r.error ?? 'Không trả lời được', error: true }]);
      window.setTimeout(() => inputRef.current?.focus(), 30);
    },
    [busy, msgs, propertyId],
  );

  if (!allowed) return null;
  const ready = status?.available;
  const billed = status?.propertyId ? propertyStyle(status.propertyId).name : null;
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        // Điện thoại 390px: thanh đầu trang chật, ẩn nút này để tên cơ sở không bị cắt (trợ lý vẫn mở từ máy tính, máy tính bảng)
        className="hidden h-11 w-9 items-center justify-center rounded-md text-foreground/80 transition-colors hover:bg-muted hover:text-foreground sm:inline-flex"
        aria-label="Trợ lý AI điều hành (Ctrl+J)"
        title="Trợ lý AI điều hành (Ctrl+J)"
      >
        <Sparkles className="size-[18px]" />
      </button>
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetContent wide className="gap-0 p-0" aria-describedby="copilot-desc">
          <SheetHeader className="border-b px-5 pb-3 pt-5">
            <SheetTitle className="flex items-center gap-2 text-lg">
              <Sparkles className="size-5 text-primary" aria-hidden />
              Trợ lý điều hành
            </SheetTitle>
            <SheetDescription id="copilot-desc" className="text-xs">
              AI chỉ đọc số liệu anh/chị được xem trên PMS, tên khách rút thành chữ cái đầu. Kiểm lại số quan trọng trên báo cáo trước khi quyết định.
              {billed && <> Tính vào giới hạn AI của {billed}.</>}
            </SheetDescription>
          </SheetHeader>

          <div className="flex-1 overflow-y-auto px-5 py-4" aria-live="polite">
            {status && !ready && (
              <div className="grid gap-2 rounded-md border border-warning/40 bg-warning/10 p-3 text-sm">
                <p className="flex items-start gap-2"><TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" aria-hidden />{status.reason ?? 'Trợ lý chưa dùng được'}</p>
                {can('AI.SETTINGS', propertyId) && <Link href="/admin/ai" className="text-primary underline underline-offset-2" onClick={() => setOpen(false)}>Mở cài đặt AI</Link>}
              </div>
            )}
            {!msgs.length && ready && (
              <div className="grid gap-2">
                <p className="text-sm text-muted-foreground">Hỏi bằng tiếng Việt, ví dụ:</p>
                {SUGGEST.map((s) => (
                  <button key={s} type="button" onClick={() => send(s)} className="rounded-md border px-3 py-2.5 text-left text-sm transition-colors hover:border-primary/40 hover:bg-primary/5">
                    {s}
                  </button>
                ))}
              </div>
            )}
            <div className="grid gap-4">
              {msgs.map((m, i) =>
                m.role === 'user' ? (
                  <div key={i} className="ml-auto max-w-[85%] whitespace-pre-wrap rounded-lg bg-primary/10 px-3 py-2 text-sm">{m.text}</div>
                ) : (
                  <div key={i} className="grid gap-1.5">
                    {m.error ? <p className="flex items-start gap-2 text-sm text-destructive"><TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />{m.text}</p> : <Markdown text={m.text} />}
                    {!!m.tools?.length && (
                      <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
                        {m.tools.map((t, k) => (
                          <span key={k} className={cn('inline-flex items-center gap-1', !t.ok && 'text-warning')}>
                            {t.ok ? <Check className="size-3" aria-hidden /> : <TriangleAlert className="size-3" aria-hidden />}
                            {t.label}
                            {t.detail ? `: ${t.detail}` : ''}
                          </span>
                        ))}
                      </p>
                    )}
                    {m.incomplete && <p className="text-xs text-warning">Chưa tra hết số liệu trong một lần hỏi: hỏi hẹp hơn (một cơ sở, một kỳ) để có câu trả lời đủ.</p>}
                  </div>
                ),
              )}
              {busy && (
                <p className="flex items-center gap-2 text-sm text-muted-foreground">
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                  Đang tra số liệu{elapsed >= 3 ? ` (${elapsed} giây)` : '…'}
                </p>
              )}
              <div ref={endRef} />
            </div>
          </div>

          <form
            className="grid gap-2 border-t px-5 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3"
            onSubmit={(e) => {
              e.preventDefault();
              void send(draft);
            }}
          >
            <div className="flex items-end gap-2">
              <label htmlFor="copilot-q" className="sr-only">Câu hỏi cho trợ lý</label>
              <textarea
                id="copilot-q"
                ref={inputRef}
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    void send(draft);
                  }
                }}
                rows={2}
                maxLength={4000}
                disabled={!ready}
                placeholder={ready ? 'Hỏi về công suất, doanh thu, buồng phòng, công nợ…' : 'Trợ lý chưa dùng được'}
                className={cn(ui.input, 'min-h-[3.25rem] flex-1 resize-none py-2')}
              />
              <GuardButton type="submit" disabled={busy || !draft.trim()} missing={[!ready]} className={cn(ui.primary, 'w-11 shrink-0 px-0')} aria-label="Gửi câu hỏi">
                {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <ArrowUp className="size-4" aria-hidden />}
              </GuardButton>
            </div>
            <div className="flex items-center justify-between gap-2 text-xs text-muted-foreground">
              <span className="hidden sm:inline">Enter để gửi, Shift+Enter xuống dòng, Ctrl+J mở hoặc đóng</span>
              {msgs.length > 0 && (
                <button type="button" onClick={() => setMsgs([])} disabled={busy} className="ml-auto underline underline-offset-2 hover:text-foreground">
                  Xoá hội thoại
                </button>
              )}
            </div>
          </form>
        </SheetContent>
      </Sheet>
    </>
  );
}
