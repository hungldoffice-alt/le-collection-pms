'use client';
import { GuardButton } from '@/components/pms/guard-button';
import { fmtDateTime } from '@lc/shared';
import { MessageCircle, X } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { API_URL } from '@/lib/api';
import { ui } from '@/lib/ui';
import { cn } from '@/lib/utils';

type Msg = { id: string; body: string; createdAt: string; mine: boolean };
const KEY = 'lc-webchat';

/**
 * Phase 165: khung chat trên trang đặt phòng. Tin khách gửi về Hộp thư khách trong PMS; lễ tân trả lời, khách thấy ngay ở đây.
 * Phiên chat giữ bằng mã ngẫu nhiên trong trình duyệt của khách (localStorage), gọi thẳng API công khai (giới hạn theo IP của khách).
 */
export function WebChat({ properties, current }: { properties: { id: string; name: string }[]; current?: string }) {
  const [open, setOpen] = useState(false);
  const [token, setToken] = useState<string | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [propertyId, setPropertyId] = useState(current ?? properties[0]?.id ?? '');
  // Cơ sở trong khung nhắn tin đi theo cơ sở khách đang xem ở ô tìm phòng, cho tới khi khách tự chọn cơ sở khác ngay trong khung
  const picked = useRef(false);
  useEffect(() => {
    if (current && !picked.current) setPropertyId(current);
  }, [current]);
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [text, setText] = useState('');
  const [consent, setConsent] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const end = useRef<HTMLDivElement>(null);

  useEffect(() => {
    try {
      const t = window.localStorage.getItem(KEY);
      if (t && /^[A-Za-z0-9_-]{32}$/.test(t)) setToken(t);
    } catch {
      /* trình duyệt chặn lưu trữ: mỗi lần mở là một phiên mới */
    }
  }, []);

  const load = useCallback(async () => {
    if (!token) return;
    const r = await fetch(`${API_URL}/webchat/${token}`).catch(() => null);
    if (r?.status === 404) {
      try { window.localStorage.removeItem(KEY); } catch { /* bỏ qua */ }
      setToken(null);
      setMsgs([]);
      return;
    }
    if (r?.ok) setMsgs(((await r.json()) as { messages: Msg[] }).messages);
  }, [token]);

  useEffect(() => {
    if (!open || !token) return;
    void load();
    const t = setInterval(() => { if (document.visibilityState === 'visible') void load(); }, 5000);
    return () => clearInterval(t);
  }, [open, token, load]);
  useEffect(() => end.current?.scrollIntoView({ block: 'end' }), [msgs.length]);

  const post = async (path: string, body: unknown) => {
    const r = await fetch(API_URL + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(Array.isArray(j.message) ? j.message.join(', ') : (j.message ?? `Lỗi ${r.status}`));
    return j;
  };
  const send = async () => {
    setErr('');
    setBusy(true);
    try {
      if (!token) {
        const j = (await post('/webchat/start', { propertyId, name: name.trim(), phone: phone.trim() || undefined, text: text.trim(), consent })) as { token: string };
        try { window.localStorage.setItem(KEY, j.token); } catch { /* bỏ qua */ }
        setToken(j.token);
      } else {
        await post(`/webchat/${token}/messages`, { text: text.trim() });
        await load();
      }
      setText('');
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  if (!properties.length) return null;
  return (
    <div className="fixed bottom-4 right-4 z-40">
      {!open ? (
        <button className={cn(ui.primary, 'inline-flex items-center gap-2 rounded-full shadow-lg')} onClick={() => setOpen(true)}>
          <MessageCircle className="size-4" aria-hidden /> Nhắn tin cho khách sạn
        </button>
      ) : (
        <div className="flex w-[min(92vw,360px)] flex-col rounded-xl border border-border bg-card shadow-xl">
          <div className="flex items-center justify-between border-b border-border py-1 pl-3 pr-1">
            <span className="text-sm font-medium">Le Collection</span>
            <button className="grid size-11 place-items-center rounded-md hover:bg-secondary" onClick={() => setOpen(false)} aria-label="Đóng"><X className="size-4" aria-hidden /></button>
          </div>
          <div className="max-h-[50vh] min-h-[160px] space-y-2 overflow-y-auto p-3 text-sm">
            {!token && <p className="text-muted-foreground">Quý khách hỏi phòng, giá hay dịch vụ, lễ tân trả lời ngay tại đây (7:00–22:00).</p>}
            {msgs.map((m) => (
              <div key={m.id} className={cn('flex', m.mine ? 'justify-end' : 'justify-start')}>
                <div className={cn('max-w-[85%] whitespace-pre-wrap rounded-lg px-3 py-1.5', m.mine ? 'bg-primary text-primary-foreground' : 'bg-secondary')}>
                  {m.body}
                  <div className={cn('text-2xs', m.mine ? 'text-primary-foreground/80' : 'text-muted-foreground')}>{fmtDateTime(m.createdAt)}</div>
                </div>
              </div>
            ))}
            <div ref={end} />
          </div>
          <div className="space-y-2 border-t border-border p-3">
            {!token && (
              <>
                {properties.length > 1 && (
                  <select className={cn(ui.input, 'w-full')} value={propertyId} onChange={(e) => { picked.current = true; setPropertyId(e.target.value); }} aria-label="Cơ sở">
                    {properties.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                  </select>
                )}
                <div className="grid grid-cols-2 gap-2">
                  <input className={ui.input} value={name} onChange={(e) => setName(e.target.value)} placeholder="Tên quý khách" aria-label="Tên quý khách" maxLength={80} autoComplete="name" />
                  <input className={ui.input} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="Số điện thoại" aria-label="Số điện thoại" maxLength={30} autoComplete="tel" inputMode="tel" />
                </div>
              </>
            )}
            <textarea className={cn(ui.input, 'min-h-[56px] w-full')} value={text} onChange={(e) => setText(e.target.value)} placeholder="Nhập tin nhắn" aria-label="Nhập tin nhắn" maxLength={2000} />
            {!token && <label className="flex items-start gap-3 text-xs"><input type="checkbox" className="mt-0.5 size-5 shrink-0 accent-primary" checked={consent} onChange={(e) => setConsent(e.target.checked)} />Tôi đồng ý để Le Collection dùng tên, số điện thoại và nội dung tin nhắn để tư vấn, đặt phòng. Tin nhắn có thể do trợ lý ảo (AI) trả lời trước; nội dung tin (đã che số điện thoại, email) được gửi cho nhà cung cấp AI.</label>}
            {/* Nút Gửi luôn bấm được: còn thiếu tên, tin nhắn hay chưa tích đồng ý thì nói rõ ngay dưới nút, không để nút mờ */}
            <div className="flex flex-col gap-1">
              <GuardButton
                className={cn(ui.primary, 'w-full')}
                disabled={busy}
                missing={[!token && name.trim().length < 2 && 'tên quý khách', !text.trim() && 'tin nhắn']}
                blocked={!token && name.trim().length >= 2 && !!text.trim() && !consent && 'Tích ô đồng ý ở trên trước khi gửi.'}
                onClick={send}
              >
                Gửi
              </GuardButton>
            </div>
            {err && <p className="text-xs text-destructive">{err}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
