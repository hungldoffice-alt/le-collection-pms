'use client';
import * as React from 'react';
import { usePathname, useSearchParams } from 'next/navigation';
import { AlertTriangle, CheckCircle2, Info, Loader2, Undo2, X, XCircle } from 'lucide-react';
import { useCan } from '@/components/pms/access';
import { takeConfirmedSubject } from '@/components/pms/confirm';
import { UNDO } from '@/components/pms/undo-registry';
import type { Notice } from '@/lib/notice';
import { cn } from '@/lib/utils';

/**
 * Phản hồi thao tác cho toàn hệ thống (docs/FEEDBACK.md).
 * - Mọi server action đều tự có phản hồi, màn hình không cần viết thêm:
 *   đang chạy: thanh tiến trình trên cùng, nút vừa bấm khoá + vòng quay, sau 0,4 giây hiện "Đang xử lý…";
 *   thành công: câu riêng nếu action trả notice ("Đã nhận phòng 101 cho khách…", có nút Hoàn tác khi đảo được),
 *   không thì nêu tên nút vừa bấm, dòng dữ liệu và tên trang (chỉ với action có ghi dữ liệu, tức gọi revalidatePath);
 *   lỗi: thông báo đỏ tiếng Việt, lỗi theo ô nhập thì hiện ngay dưới ô và đưa con trỏ tới ô đầu tiên.
 * - Chuyển trang: thanh tiến trình trên cùng tới khi trang mới hiện.
 * - Câu riêng phía màn hình: const toast = useToast(); toast.success('…'). Gọi ngay sau action thì câu tự động bị bỏ.
 */

type Kind = 'success' | 'warning' | 'error' | 'info';
type Action = { label: string; run: () => void };
type Item = { id: number; kind: Kind; title: string; detail?: string; action?: Action };
type Fn = (t: string, d?: string, action?: Action) => void;
type Api = { success: Fn; warning: Fn; error: Fn; info: Fn };

const Ctx = React.createContext<Api | null>(null);

export function useToast(): Api {
  const v = React.useContext(Ctx);
  if (!v) throw new Error('useToast cần FeedbackProvider');
  return v;
}

/** Thông báo tự ẩn sau 3 giây; riêng lỗi giữ đến khi bấm × để không bỏ sót (anh Hưng chọn 12/12/2026). Di chuột hoặc chạm vào thì dừng đếm. */
const LIFE_MS = 3000;
const MAX = 4;
/** Đường dẫn không hiện thông báo tự động (đăng nhập tự chuyển trang) */
const QUIET_PATHS = ['/login'];
/** Action chuyển trang thì không trả được notice: suy câu báo từ trang đích. Về trang đăng nhập / bật 2 lớp là hết phiên, không phải thành công. */
const REDIRECT_NOTICE: [RegExp, string | null][] = [
  [/^\/(login|me\/security)/, null],
  [/^\/fnb\?.*check=/, 'Đã mở bill mới'],
  [/^\/sc\?.*period=/, 'Đã tạo kỳ chia phí phục vụ'],
];

/** Chuỗi trong RSC: "$undefined" là không có giá trị, "$$…" là chữ bắt đầu bằng $ */
const reviveRsc = (_: string, v: unknown) => (v === '$undefined' ? undefined : typeof v === 'string' && v.startsWith('$$') ? v.slice(1) : v);

/**
 * Đọc kết quả action từ phản hồi RSC. Dòng "0:" của Next 15 là { a: "$@n" (kết quả), f: cây trang, b: mã bản dựng };
 * Next 14 là [kết quả, cây trang]. "$@n" trỏ tới dòng n.
 * Nâng Next mà đổi dạng này thì mọi câu báo riêng và thông báo lỗi mất theo: e2e/tests/revenue-journeys.spec.ts bước 3 canh việc đó.
 */
export function actionResultFrom(text: string): unknown {
  const rows = new Map<string, string>();
  for (const line of text.split('\n')) {
    const m = /^([0-9a-f]+):(.*)$/.exec(line);
    if (m) rows.set(m[1], m[2]);
  }
  const deref = (v: unknown): unknown => {
    if (typeof v === 'string' && /^\$@[0-9a-f]+$/.test(v)) {
      const raw = rows.get(v.slice(2));
      if (raw == null) return undefined;
      try { return JSON.parse(raw, reviveRsc); } catch { return undefined; }
    }
    return v;
  };
  const head = rows.get('0');
  if (head == null) return undefined;
  try {
    const parsed = JSON.parse(head, reviveRsc);
    return deref(Array.isArray(parsed) ? parsed[0] : parsed && typeof parsed === 'object' && 'a' in parsed ? parsed.a : parsed);
  } catch {
    return undefined;
  }
}

/** Lỗi máy chủ trả bằng tiếng Anh hoặc mã kỹ thuật: đổi sang câu nhân viên hiểu và biết phải làm gì */
const FRIENDLY: [RegExp, string][] = [
  [/^forbidden( resource)?$|^insufficient permission|^missing permission/i, 'Tài khoản chưa có quyền làm thao tác này. Nhờ quản lý ca thực hiện hoặc xin cấp quyền.'],
  [/^unauthorized$|jwt|token expired/i, 'Phiên đăng nhập đã hết. Đăng nhập lại rồi thử lại.'],
  [/^not found$/i, 'Không tìm thấy dữ liệu, có thể đã bị người khác xoá hoặc đổi. Tải lại trang để xem bản mới.'],
  [/^conflict$/i, 'Dữ liệu vừa được người khác cập nhật. Tải lại trang để xem bản mới rồi làm lại.'],
  [/^internal server error$/i, 'Máy chủ gặp lỗi. Thử lại sau ít phút, nếu vẫn lỗi hãy báo quản trị.'],
  [/^bad request$/i, 'Thông tin nhập chưa hợp lệ. Kiểm tra lại các ô rồi thử lại.'],
  [/^too many requests$/i, 'Thao tác quá nhanh. Đợi vài giây rồi thử lại.'],
];
export function friendlyError(msg: string): string {
  const m = msg.trim();
  for (const [re, vi] of FRIENDLY) if (re.test(m)) return vi;
  return m;
}

/** Lỗi kiểm dữ liệu theo ô (class-validator: "reason should not be empty") → tên ô + câu tiếng Việt */
export type FieldError = { field: string; message: string };
const FIELD_RE = /^(?:each value in )?([a-z_][\w]*(?:\.[\w]+)*) (should|must|has to|is not|phải)(?=\s|$)(.*)$/;
function fieldMessage(rest: string): string {
  const r = rest.trim();
  let m: RegExpMatchArray | null;
  if (r.startsWith('phải')) return `P${r.slice(1)}`;
  if (/not be empty|be defined/.test(r)) return 'Bắt buộc nhập';
  if ((m = r.match(/longer than or equal to (\d+)/))) return `Cần ít nhất ${m[1]} ký tự`;
  if ((m = r.match(/shorter than or equal to (\d+)/))) return `Tối đa ${m[1]} ký tự`;
  if ((m = r.match(/not be less than (\S+)/))) return `Tối thiểu ${m[1]}`;
  if ((m = r.match(/not be greater than (\S+)/))) return `Tối đa ${m[1]}`;
  if (/number|decimal|numeric|integer|int\b/.test(r)) return 'Phải là số';
  if (/date|ISO 8601/.test(r)) return 'Ngày chưa đúng định dạng';
  if (/email/.test(r)) return 'Email chưa đúng định dạng';
  if (/phone/.test(r)) return 'Số điện thoại chưa đúng';
  if (/one of the following values/.test(r)) return 'Giá trị không hợp lệ';
  if (/match/.test(r)) return 'Sai định dạng';
  return 'Chưa hợp lệ';
}
export function splitErrors(raw: unknown): { fields: FieldError[]; others: string[] } {
  const parts = Array.isArray(raw)
    ? raw.map(String)
    : String(raw ?? '').split(/,\s*(?=(?:each value in )?[a-z_][\w.]* (?:should|must|has to|is not|phải)\s)/);
  const fields: FieldError[] = [];
  const others: string[] = [];
  for (const p of parts.map((x) => x.trim()).filter(Boolean)) {
    const m = FIELD_RE.exec(p);
    if (m) fields.push({ field: m[1].split('.').pop()!, message: fieldMessage(`${m[2]}${m[3]}`) });
    else others.push(friendlyError(p));
  }
  return { fields, others };
}

export function errorOf(result: unknown): unknown {
  if (result && typeof result === 'object' && 'error' in result) {
    const e = (result as { error?: unknown }).error;
    if ((typeof e === 'string' && e.trim()) || (Array.isArray(e) && e.length)) return e;
  }
  return null;
}
function noticeOf(result: unknown): Notice | null {
  if (result && typeof result === 'object' && 'notice' in result) {
    const n = (result as { notice?: Notice }).notice;
    if (n && typeof n.text === 'string') return n;
  }
  return null;
}

const clean = (s: string | null | undefined, max: number) => {
  const t = (s ?? '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};
/** Tên nút lúc bấm (đang chạy thì nhiều nút đổi chữ thành "Đang lưu…") */
const labelOf = (el: HTMLElement) => el.getAttribute('aria-label') || el.textContent || (el as HTMLInputElement).value || '';
/** Nút nằm trong một dòng của bảng: hai ô chữ đầu của dòng cho biết đang làm với cái gì ("PR-0012 · Khăn tắm") */
function rowSubject(btn: HTMLElement | null): string | undefined {
  const tr = btn?.closest('tbody tr');
  if (!tr) return undefined;
  const cells = [...tr.children].filter((c) => !c.contains(btn) && !c.querySelector('input, select, textarea')).map((c) => clean(c.textContent, 50)).filter(Boolean);
  return cells.slice(0, 2).join(' · ') || undefined;
}
/** Câu báo chưa nhắc tới đối tượng (action chỉ biết mã nội bộ) thì thêm vào câu phụ */
export function withSubject(n: Notice, subject?: string): string | undefined {
  if (!subject || `${n.text} ${n.detail ?? ''}`.toLowerCase().includes(subject.split(' · ')[0]!.toLowerCase())) return n.detail;
  return [subject, n.detail].filter(Boolean).join('. ');
}
/** Câu dự phòng khi action không trả notice: nêu nút vừa bấm và trang đang mở thay cho "Đã lưu" chung chung */
export function fallbackNotice(button: string, page: string, subject?: string): { title: string; detail?: string } {
  const b = clean(button, 60);
  return { title: b ? `Đã thực hiện: ${b}` : 'Đã lưu thay đổi', detail: [subject, page && `Trang ${page}`].filter(Boolean).join('. ') || undefined };
}

/** Đánh dấu ô lỗi trong form / hộp thoại chứa nút vừa bấm; trả các ô tìm thấy và nhãn của chúng */
function markFields(scope: ParentNode, errs: FieldError[]): { found: FieldError[]; labels: string[] } {
  scope.querySelectorAll('.lc-field-error').forEach((n) => n.remove());
  scope.querySelectorAll('[data-lc-invalid]').forEach((n) => { n.removeAttribute('data-lc-invalid'); n.removeAttribute('aria-invalid'); });
  const found: FieldError[] = [];
  const labels: string[] = [];
  let first: HTMLElement | null = null;
  for (const fe of errs) {
    const esc = CSS.escape(fe.field);
    const el = scope.querySelector<HTMLElement>(`[name="${esc}"], [data-field="${esc}"], #${esc}`);
    if (!el) continue;
    found.push(fe);
    el.setAttribute('aria-invalid', 'true');
    el.setAttribute('data-lc-invalid', '');
    const p = document.createElement('p');
    p.className = 'lc-field-error';
    p.id = `lc-err-${fe.field}`;
    p.textContent = fe.message;
    el.setAttribute('aria-describedby', p.id);
    el.insertAdjacentElement('afterend', p);
    const clear = () => { p.remove(); el.removeAttribute('aria-invalid'); el.removeAttribute('data-lc-invalid'); el.removeEventListener('input', clear); };
    el.addEventListener('input', clear);
    const lab = el.closest('label')?.childNodes[0]?.textContent?.trim() || (el.id ? document.querySelector(`label[for="${CSS.escape(el.id)}"]`)?.textContent?.trim() : '') || fe.field;
    labels.push(`${lab}: ${fe.message.toLowerCase()}`);
    first ??= el;
  }
  if (first) {
    first.scrollIntoView({ block: 'center', behavior: 'smooth' });
    first.focus({ preventScroll: true });
  }
  return { found, labels };
}

/** Thanh tiến trình khi chuyển trang: tắt khi đường dẫn hoặc tham số đổi */
function RouteWatcher({ onChange }: { onChange: () => void }) {
  const path = usePathname();
  const sp = useSearchParams();
  const key = `${path}?${sp.toString()}`;
  React.useEffect(() => { onChange(); }, [key, onChange]);
  return null;
}

export function FeedbackProvider({ children }: { children: React.ReactNode }) {
  const can = useCan();
  const [items, setItems] = React.useState<Item[]>([]);
  const [pending, setPending] = React.useState(0);
  const [nav, setNav] = React.useState(false);
  const [slow, setSlow] = React.useState(false);
  const seq = React.useRef(0);
  const lastManual = React.useRef(0);
  const canRef = React.useRef(can);
  canRef.current = can;

  const remove = React.useCallback((id: number) => setItems((xs) => xs.filter((x) => x.id !== id)), []);
  const push = React.useCallback((kind: Kind, title: string, detail?: string, action?: Action) => {
    const id = ++seq.current;
    // Thao tác sau thành công thì lỗi cũ không còn đúng: bỏ đi
    setItems((xs) => [...xs.filter((x) => !(x.title === title && x.detail === detail) && !(kind === 'success' && x.kind === 'error')), { id, kind, title, detail, action }].slice(-MAX));
  }, [remove]);

  const api = React.useMemo<Api>(() => {
    const manual = (k: Kind): Fn => (t, d, a) => { lastManual.current = Date.now(); push(k, t, d, a); };
    return { success: manual('success'), warning: manual('warning'), error: manual('error'), info: manual('info') };
  }, [push]);

  const navDone = React.useCallback(() => setNav(false), []);

  // Chuyển trang bằng liên kết nội bộ: bật thanh tiến trình (tối đa 10 giây phòng khi trang không đổi)
  React.useEffect(() => {
    let t = 0;
    // Bắt ở pha capture: Next Link chặn mặc định trước khi sự kiện tới document
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      const a = (e.target as HTMLElement | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!a || (a.target && a.target !== '_self') || a.hasAttribute('download')) return;
      const url = new URL(a.href, window.location.href);
      if (url.origin !== window.location.origin) return;
      if (url.pathname === window.location.pathname && url.search === window.location.search) return;
      setNav(true);
      window.clearTimeout(t);
      t = window.setTimeout(() => setNav(false), 10_000);
    };
    const onPop = () => setNav(false);
    document.addEventListener('click', onClick, true);
    window.addEventListener('popstate', onPop);
    return () => { document.removeEventListener('click', onClick, true); window.removeEventListener('popstate', onPop); window.clearTimeout(t); };
  }, []);

  // Bắt mọi lời gọi server action (Next gửi POST kèm header Next-Action)
  React.useEffect(() => {
    const orig = window.fetch;
    // Nút vừa bấm: khoá và hiện vòng quay trong lúc action chạy, chống bấm 2 lần tạo trùng
    let lastBtn: { el: HTMLElement; label: string; at: number } | null = null;
    const onPress = (e: Event) => {
      const el = (e.target as HTMLElement | null)?.closest?.('button, [role="button"], input[type="submit"]') as HTMLElement | null;
      if (el) lastBtn = { el, label: labelOf(el), at: Date.now() };
    };
    const onSubmit = (e: Event) => {
      const btn = (e as SubmitEvent).submitter as HTMLElement | null;
      if (btn) lastBtn = { el: btn, label: labelOf(btn), at: Date.now() };
    };
    document.addEventListener('click', onPress, true);
    document.addEventListener('submit', onSubmit, true);
    const isAction = (init?: RequestInit) => {
      const h = init?.headers;
      if (!h) return false;
      if (h instanceof Headers) return h.has('next-action');
      if (Array.isArray(h)) return h.some(([k]) => k.toLowerCase() === 'next-action');
      return Object.keys(h).some((k) => k.toLowerCase() === 'next-action');
    };
    const quiet = () => QUIET_PATHS.some((p) => window.location.pathname.startsWith(p));
    const auto = (kind: Kind, title: string, detail?: string, action?: Action) => {
      const started = Date.now();
      // Chờ một nhịp để màn hình kịp gọi toast riêng; nếu có thì bỏ câu chung
      window.setTimeout(() => {
        if (lastManual.current >= started - 50) return;
        if (!quiet()) push(kind, title, detail, action);
      }, 250);
    };
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!isAction(init)) return orig(input, init);
      setPending((n) => n + 1);
      const btn = lastBtn && Date.now() - lastBtn.at < 1500 ? lastBtn.el : null;
      const label = btn && lastBtn ? lastBtn.label : '';
      const hush = quiet();
      lastBtn = null;
      // Ghi lại trước khi chạy: xong thao tác thì dòng, nút có thể đã mất khỏi trang
      const subject = takeConfirmedSubject() ?? rowSubject(btn);
      const page = clean(document.querySelector('h1')?.textContent, 60);
      const scope: ParentNode = (btn?.closest('form, [role="dialog"], [data-form]') as ParentNode | null) ?? document;
      if (btn) { btn.setAttribute('data-busy', ''); btn.setAttribute('aria-busy', 'true'); }
      try {
        const res = await orig(input, init);
        void (async () => {
          try {
            // Next 15: hành động gọi redirect() trả 303 kèm x-action-redirect, đó là thành công chứ không phải lỗi
            if (!res.ok && !res.headers.get('x-action-redirect')) {
              auto('error', 'Thao tác không thành công', res.status >= 500 ? 'Máy chủ gặp lỗi. Thử lại sau ít phút, nếu vẫn lỗi hãy báo quản trị.' : res.status === 403 ? friendlyError('Forbidden') : `Máy chủ từ chối (mã ${res.status}). Tải lại trang rồi thử lại.`);
              return;
            }
            // Header dạng "/fnb?check=…;push" (Next 15 gắn kiểu chuyển trang ở cuối)
            const redirectTo = (res.headers.get('x-action-redirect') ?? '').replace(/;(push|replace)$/, '');
            const redirected = !!redirectTo;
            if (redirected && hush) return;
            let wrote = false;
            try { wrote = !!JSON.parse(res.headers.get('x-action-revalidated') || '[[],0,0]')[1]; } catch { /* bỏ qua */ }
            const result = redirected ? undefined : actionResultFrom(await res.clone().text());
            const err = errorOf(result);
            if (err) {
              const { fields, others } = splitErrors(err);
              const { found, labels } = fields.length ? markFields(scope, fields) : { found: [] as FieldError[], labels: [] as string[] };
              const unplaced = fields.filter((f) => !found.includes(f)).map((f) => `${f.field}: ${f.message.toLowerCase()}`);
              const detail = [...labels, ...unplaced, ...others].join('. ');
              auto('error', found.length ? `Còn ${found.length} ô cần sửa` : 'Thao tác không thành công', detail);
              return;
            }
            const n = noticeOf(result);
            // Ngăn thêm mới (AddSheet) nghe sự kiện này để tự đóng sau khi lưu xong
            if ((n || wrote) && scope instanceof Element) scope.dispatchEvent(new CustomEvent('lc:action-ok', { bubbles: true }));
            if (n) {
              const u = n.undo && UNDO[n.undo.key] && (!n.undo.perm || canRef.current(n.undo.perm)) ? n.undo : undefined;
              const action = u ? { label: u.label ?? 'Hoàn tác', run: () => { void UNDO[u.key](...u.args); } } : undefined;
              auto(n.tone === 'warning' ? 'warning' : 'success', n.text, withSubject(n, subject), action);
            } else if (wrote || redirected) {
              const known = redirected ? REDIRECT_NOTICE.find(([re]) => re.test(redirectTo)) : undefined;
              if (known) { if (known[1]) auto('success', known[1]); return; }
              const f = fallbackNotice(label, page, subject);
              auto('success', f.title, f.detail);
            }
          } catch { /* không chặn luồng chính */ }
        })();
        return res;
      } catch (e) {
        auto('error', 'Mất kết nối, thao tác chưa được lưu', 'Không gửi được tới máy chủ. Kiểm tra mạng rồi thử lại.');
        throw e;
      } finally {
        setPending((n) => Math.max(0, n - 1));
        if (btn) { btn.removeAttribute('data-busy'); btn.removeAttribute('aria-busy'); }
      }
    };
    return () => { window.fetch = orig; document.removeEventListener('click', onPress, true); document.removeEventListener('submit', onSubmit, true); };
  }, [push]);

  React.useEffect(() => {
    if (!pending) { setSlow(false); return; }
    const t = window.setTimeout(() => setSlow(true), 400);
    return () => window.clearTimeout(t);
  }, [pending]);

  React.useEffect(() => {
    document.body.toggleAttribute('aria-busy', pending > 0);
    document.body.classList.toggle('lc-busy', pending > 0);
  }, [pending]);

  return (
    <Ctx.Provider value={api}>
      {children}
      <React.Suspense><RouteWatcher onChange={navDone} /></React.Suspense>
      {(pending > 0 || nav) && <div className="lc-progress print:hidden" aria-hidden />}
      {slow && (
        <div role="status" className="pointer-events-none fixed inset-x-0 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-[60] flex justify-center lg:bottom-6 lg:right-[26rem] print:hidden">
          <span className="flex items-center gap-2 rounded-full bg-foreground/90 px-4 py-2 text-sm text-background shadow-lg">
            <Loader2 className="size-4 animate-spin" aria-hidden /> Đang xử lý…
          </span>
        </div>
      )}
      <div className="pointer-events-none fixed inset-x-3 top-[calc(4rem+env(safe-area-inset-top))] z-[70] flex flex-col items-end gap-2 sm:left-auto sm:right-4 sm:w-96 lg:bottom-6 lg:top-auto print:hidden" aria-live="polite">
        {items.map((t) => <Toast key={t.id} item={t} onClose={() => remove(t.id)} />)}
      </div>
    </Ctx.Provider>
  );
}

const ICON = { success: CheckCircle2, warning: AlertTriangle, error: XCircle, info: Info } as const;
const TONE: Record<Kind, string> = {
  success: 'border-success/30 [&_svg.lc-ic]:text-success',
  warning: 'border-warning/50 [&_svg.lc-ic]:text-warning',
  error: 'border-destructive/40 [&_svg.lc-ic]:text-destructive',
  info: 'border-primary/30 [&_svg.lc-ic]:text-primary',
};

function Toast({ item, onClose }: { item: Item; onClose: () => void }) {
  const I = ICON[item.kind];
  const [hold, setHold] = React.useState(false);
  React.useEffect(() => {
    if (hold || item.kind === 'error') return;
    const t = window.setTimeout(onClose, LIFE_MS);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hold]);
  return (
    <div
      onMouseEnter={() => setHold(true)}
      onMouseLeave={() => setHold(false)}
      onFocus={() => setHold(true)}
      onBlur={() => setHold(false)}
      role={item.kind === 'error' ? 'alert' : 'status'}
      className={cn('lc-toast pointer-events-auto flex w-full items-start gap-3 rounded-lg border bg-card p-3 pr-2 text-sm shadow-lg', TONE[item.kind])}>
      <I className="lc-ic mt-0.5 size-5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-medium text-foreground">{item.title}</p>
        {item.detail && <p className="mt-0.5 break-words text-muted-foreground">{item.detail}</p>}
        {item.action && (
          <button type="button" onClick={() => { item.action!.run(); onClose(); }} className="mt-2 inline-flex h-11 items-center gap-1.5 rounded-md border px-3 font-medium text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <Undo2 className="size-4" aria-hidden /> {item.action.label}
          </button>
        )}
      </div>
      <button type="button" onClick={onClose} className="-m-1 grid size-11 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Đóng thông báo">
        <X className="size-4" aria-hidden />
      </button>
    </div>
  );
}
