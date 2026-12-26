'use client';
import { fmtDateTime } from '@lc/shared';
import { useState, useTransition } from 'react';
import { Mail, MessageCircle, Phone, Play, RotateCcw, Star } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { StatusBadge } from '@/components/pms/status';
import { propertyShort } from '@/components/pms/property';
import { cn } from '@/lib/utils';
import { handleSurvey, retryMessage, runNow, saveTemplate } from './actions';
import { CHANNEL_LABEL, KIND_LABEL, TEMPLATE_VARS, type MsgChannel, type MsgKind, type OutboxItem, type SurveyRow, type Template } from './types';

const ICON: Record<MsgChannel, typeof Mail> = { ZNS: MessageCircle, WHATSAPP: Phone, EMAIL: Mail };
const vnTime = (iso: string) => fmtDateTime(iso);
/**
 * Lý do bỏ qua do máy chủ ghi kèm mã mẫu và mã kênh ("Chưa bật mẫu BOOKING_CONFIRMED cho kênh EMAIL"): hiện tên như các dòng khác trên trang.
 * Dòng ghi trước 27/12/2026 còn lời cũ "Chưa cấu hình SMTP_URL": hiện cùng một câu với dòng mới, không sửa dữ liệu đã lưu
 */
const friendlyError = (e: string) =>
  e
    .replace(/Chưa bật mẫu ([A-Z0-9_]+) cho kênh ([A-Z]+)/, (_, k: string, c: string) => `Chưa bật mẫu "${KIND_LABEL[k as MsgKind] ?? k}" cho kênh ${CHANNEL_LABEL[c as MsgChannel] ?? c}`)
    .replace(/^Chưa cấu hình SMTP_URL$/, 'Chưa cấu hình máy chủ gửi email (SMTP_URL)');
const vnDate = (d: string) => d.split('-').reverse().slice(0, 2).join('/');

export function RunNowButton({ propertyId }: { propertyId: string }) {
  const [pending, start] = useTransition();
  const [note, setNote] = useState<string | null>(null);
  return (
    <div className="flex flex-col items-end gap-1">
      <Button
        variant="outline"
        disabled={pending}
        onClick={() =>
          start(async () => {
            const r = await runNow(propertyId);
            if (r.error) return setNote(r.error);
            const d = r.data!;
            setNote(d.busy ? 'Đang có lượt gửi khác chạy, thử lại sau ít phút' : `Lên lịch ${d.planned.queued} tin, gửi ${d.sent}, lỗi ${d.failed}`);
          })
        }
      >
        <Play /> Chạy ngay
      </Button>
      {note && <p role="status" className="text-xs text-muted-foreground">{note}</p>}
    </div>
  );
}

export function MessageRow({ m, canRetry }: { m: OutboxItem; canRetry: boolean }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const Icon = ICON[m.channel];
  const when = m.status === 'SENT' && m.sentAt ? `Gửi ${vnTime(m.sentAt)}` : m.status === 'QUEUED' ? `Gửi lúc ${vnTime(m.scheduledFor)}` : vnTime(m.createdAt);
  return (
    <li className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:gap-4">
      <div className="flex min-w-0 flex-1 items-start gap-3">
        <Icon className="mt-0.5 size-5 shrink-0 text-muted-foreground" aria-label={CHANNEL_LABEL[m.channel]} />
        <div className="min-w-0">
          <p className="truncate font-medium">
            {m.guest} <span className="font-normal text-muted-foreground">· {m.reservationCode}</span>
          </p>
          <p className="text-xs text-muted-foreground">
            {KIND_LABEL[m.kind]} ({vnDate(m.checkIn)}–{vnDate(m.checkOut)}) · {CHANNEL_LABEL[m.channel]} {m.recipient ?? ''} · {m.language.toUpperCase()}
          </p>
          {m.error && <p className="mt-0.5 break-words text-xs text-destructive">{friendlyError(m.error)}</p>}
          {error && <p role="alert" className="mt-0.5 text-xs text-destructive">{error}</p>}
        </div>
      </div>
      <div className="flex shrink-0 items-center justify-between gap-3 pl-8 sm:pl-0">
        <span className="text-xs tabular-nums text-muted-foreground">{when}</span>
        <StatusBadge status={m.status} />
        {canRetry && (m.status === 'FAILED' || m.status === 'SKIPPED') && (
          <Button size="sm" variant="outline" disabled={pending} onClick={() => start(async () => setError((await retryMessage(m.id)).error ?? null))}>
            <RotateCcw /> Gửi lại
          </Button>
        )}
      </div>
    </li>
  );
}

export function SurveyCard({ r, canHandle }: { r: SurveyRow; canHandle: boolean }) {
  const [pending, start] = useTransition();
  const [note, setNote] = useState('');
  const [error, setError] = useState<string | null>(null);
  return (
    <li className={cn('space-y-2 rounded-xl border bg-card p-4', r.needsAttention && !r.handledAt && 'border-destructive/60')}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-semibold">{r.guest}</p>
          <p className="text-xs text-muted-foreground">
            Trả phòng {vnDate(r.checkOut)} · {r.reservationCode}
            {r.nationality && r.nationality !== 'VN' && ` · ${r.nationality}`}
          </p>
        </div>
        <div className="flex shrink-0 flex-col items-end gap-1">
          {r.rating !== null && (
            <span className="flex items-center gap-0.5" aria-label={`${r.rating} sao`}>
              {[1, 2, 3, 4, 5].map((n) => <Star key={n} className={cn('size-4', n <= r.rating! ? 'fill-gold text-gold' : 'text-muted-foreground/40')} aria-hidden />)}
            </span>
          )}
          {r.recommend !== null && (
            <Badge variant={r.recommend >= 9 ? 'success' : r.recommend <= 6 ? 'destructive' : 'secondary'} className="tabular-nums">
              Giới thiệu {r.recommend}/10
            </Badge>
          )}
        </div>
      </div>
      {r.comment && <p className="break-words text-sm">“{r.comment}”</p>}
      {r.handledAt ? (
        <p className="text-sm text-success">Đã xử lý bởi {r.handledBy}: {r.handleNote}</p>
      ) : r.needsAttention && canHandle ? (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            start(async () => setError((await handleSurvey(r.id, note)).error ?? null));
          }}
        >
          <Input value={note} onChange={(e) => setNote(e.target.value)} minLength={3} required placeholder="Đã liên hệ, xin lỗi, bù gì cho khách?" aria-label="Cách xử lý" className="h-11" />
          <Button size="touch" disabled={pending}>Đã xử lý</Button>
        </form>
      ) : null}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </li>
  );
}

export function TemplateEditor({ t }: { t: Template }) {
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [provider, setProvider] = useState(t.providerTemplate ?? '');
  const [subject, setSubject] = useState(t.subject ?? '');
  const [body, setBody] = useState(t.body ?? '');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const isEmail = t.channel === 'EMAIL';
  const save = (patch: Parameters<typeof saveTemplate>[1]) =>
    start(async () => {
      const r = await saveTemplate(t.id, patch);
      setMsg(r.error ? { ok: false, text: r.error } : { ok: true, text: 'Đã lưu' });
    });
  const Icon = ICON[t.channel];
  return (
    <li className="rounded-xl border bg-card">
      <div className="flex flex-wrap items-center gap-3 p-3">
        <Icon className="size-5 shrink-0 text-muted-foreground" aria-hidden />
        <div className="min-w-0 flex-1">
          <p className="font-medium">
            {KIND_LABEL[t.kind]} · {CHANNEL_LABEL[t.channel]} · {t.language.toUpperCase()}
          </p>
          <p className="truncate text-xs text-muted-foreground">
            {t.propertyId === '*' ? 'Dùng chung toàn chuỗi' : `Riêng ${propertyShort(t.propertyId)}`}
            {!isEmail && ` · mã mẫu: ${t.providerTemplate || 'chưa nhập'}`}
            {isEmail && t.subject && ` · ${t.subject}`}
          </p>
        </div>
        <Badge variant={t.isActive ? 'success' : 'secondary'}>{t.isActive ? 'Đang bật' : 'Tắt'}</Badge>
        <Button size="sm" variant="ghost" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
          {open ? 'Đóng' : 'Sửa'}
        </Button>
      </div>
      {open && (
        <form
          className="space-y-3 border-t p-3"
          onSubmit={(e) => {
            e.preventDefault();
            save(isEmail ? { subject, body } : { providerTemplate: provider.trim() });
          }}
        >
          {isEmail ? (
            <>
              <div className="space-y-1">
                <Label htmlFor={`s-${t.id}`}>Tiêu đề</Label>
                <Input id={`s-${t.id}`} value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={200} className="h-11" />
              </div>
              <div className="space-y-1">
                <Label htmlFor={`b-${t.id}`}>Nội dung</Label>
                <textarea
                  id={`b-${t.id}`}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  maxLength={5000}
                  rows={9}
                  className="w-full rounded-md border border-input bg-card px-3 py-2 font-mono text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                />
              </div>
            </>
          ) : (
            <div className="space-y-1">
              <Label htmlFor={`p-${t.id}`}>{t.channel === 'ZNS' ? 'template_id ZNS đã được Zalo duyệt' : 'Tên mẫu WhatsApp đã được Meta duyệt'}</Label>
              <Input id={`p-${t.id}`} value={provider} onChange={(e) => setProvider(e.target.value)} maxLength={120} className="h-11" />
              <p className="text-xs text-muted-foreground">Khi đăng ký mẫu, đặt tên tham số trùng với các biến bên dưới để hệ thống điền đúng.</p>
            </div>
          )}
          <p className="text-xs text-muted-foreground">
            Biến dùng được: {TEMPLATE_VARS.map((v) => <code key={v} className="mr-1 rounded bg-muted px-1">{`{{${v}}}`}</code>)}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="touch" disabled={pending}>Lưu</Button>
            <Button size="touch" type="button" variant={t.isActive ? 'outline' : 'default'} disabled={pending} onClick={() => save({ isActive: !t.isActive, ...(isEmail ? { subject, body } : { providerTemplate: provider.trim() }) })}>
              {t.isActive ? 'Tắt mẫu' : 'Bật mẫu'}
            </Button>
            {msg && <span role="status" className={cn('text-sm', msg.ok ? 'text-success' : 'text-destructive')}>{msg.text}</span>}
          </div>
        </form>
      )}
    </li>
  );
}
