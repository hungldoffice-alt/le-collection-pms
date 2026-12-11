'use client';
import * as React from 'react';
import { CheckCircle2, Info, Loader2, X, XCircle } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Phản hồi thao tác cho toàn hệ thống (docs/FEEDBACK.md).
 * - Mọi server action đều tự có phản hồi, màn hình không cần viết thêm:
 *   đang chạy: thanh tiến trình trên cùng, sau 0,4 giây hiện "Đang xử lý…";
 *   thành công (action có ghi dữ liệu, tức gọi revalidatePath): thông báo "Đã lưu";
 *   lỗi (kết quả { error } hoặc máy chủ lỗi, mất mạng): thông báo đỏ kèm nội dung lỗi.
 * - Muốn câu riêng: const toast = useToast(); toast.success('Đã nhận phòng 203').
 *   Thông báo riêng gọi trong 1,5 giây sau action sẽ thay câu chung (không hiện 2 lần).
 */

type Kind = 'success' | 'error' | 'info';
type Item = { id: number; kind: Kind; title: string; detail?: string };
type Api = { success: (t: string, d?: string) => void; error: (t: string, d?: string) => void; info: (t: string, d?: string) => void };

const Ctx = React.createContext<Api | null>(null);

export function useToast(): Api {
  const v = React.useContext(Ctx);
  if (!v) throw new Error('useToast cần FeedbackProvider');
  return v;
}

/** Lỗi không tự ẩn: nhân viên đọc xong tự đóng */
const LIFE: Record<Kind, number> = { success: 3500, info: 5000, error: 0 };
const MAX = 4;
/** Đường dẫn không hiện thông báo tự động (đăng nhập tự chuyển trang) */
const QUIET_PATHS = ['/login'];

/** Đọc kết quả action từ phản hồi RSC: dòng "0:" là [kết quả, cây trang] hoặc trỏ tới dòng "$@n" */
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
      try { return JSON.parse(raw); } catch { return undefined; }
    }
    return v;
  };
  const head = rows.get('0');
  if (head == null) return undefined;
  try {
    const parsed = JSON.parse(head);
    return deref(Array.isArray(parsed) ? parsed[0] : parsed);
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
  [/should not be empty|must not be empty/i, 'Còn ô bắt buộc chưa nhập.'],
  [/must be a (number|decimal|numeric)|must be a number string/i, 'Có ô số tiền hoặc số lượng chưa đúng định dạng.'],
  [/must be a valid (ISO 8601 )?date/i, 'Có ô ngày chưa đúng định dạng.'],
  [/must be an email/i, 'Email chưa đúng định dạng.'],
];
export function friendlyError(msg: string): string {
  const m = msg.trim();
  for (const [re, vi] of FRIENDLY) if (re.test(m)) return vi;
  return m;
}

export function errorOf(result: unknown): string | null {
  if (result && typeof result === 'object' && 'error' in result) {
    const e = (result as { error?: unknown }).error;
    if (typeof e === 'string' && e.trim()) return friendlyError(e);
    if (Array.isArray(e) && e.length) return e.map((x) => friendlyError(String(x))).join(' ');
  }
  return null;
}

export function FeedbackProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = React.useState<Item[]>([]);
  const [pending, setPending] = React.useState(0);
  const [slow, setSlow] = React.useState(false);
  const seq = React.useRef(0);
  const lastManual = React.useRef(0);

  const remove = React.useCallback((id: number) => setItems((xs) => xs.filter((x) => x.id !== id)), []);
  const push = React.useCallback((kind: Kind, title: string, detail?: string) => {
    const id = ++seq.current;
    setItems((xs) => [...xs.filter((x) => !(x.title === title && x.detail === detail)), { id, kind, title, detail }].slice(-MAX));
    if (LIFE[kind]) window.setTimeout(() => remove(id), LIFE[kind]);
  }, [remove]);

  const api = React.useMemo<Api>(() => {
    const manual = (k: Kind) => (t: string, d?: string) => { lastManual.current = Date.now(); push(k, t, d); };
    return { success: manual('success'), error: manual('error'), info: manual('info') };
  }, [push]);

  // Bắt mọi lời gọi server action (Next gửi POST kèm header Next-Action)
  React.useEffect(() => {
    const orig = window.fetch;
    // Nút vừa bấm: khoá và hiện vòng quay trong lúc action chạy, chống bấm 2 lần tạo trùng
    let lastBtn: { el: HTMLElement; at: number } | null = null;
    const onPress = (e: Event) => {
      const el = (e.target as HTMLElement | null)?.closest?.('button, [role="button"], input[type="submit"]') as HTMLElement | null;
      if (el) lastBtn = { el, at: Date.now() };
    };
    document.addEventListener('click', onPress, true);
    const onSubmit = (e: Event) => {
      const btn = (e as SubmitEvent).submitter as HTMLElement | null;
      if (btn) lastBtn = { el: btn, at: Date.now() };
    };
    document.addEventListener('submit', onSubmit, true);
    const isAction = (init?: RequestInit) => {
      const h = init?.headers;
      if (!h) return false;
      if (h instanceof Headers) return h.has('next-action');
      if (Array.isArray(h)) return h.some(([k]) => k.toLowerCase() === 'next-action');
      return Object.keys(h).some((k) => k.toLowerCase() === 'next-action');
    };
    const quiet = () => QUIET_PATHS.some((p) => window.location.pathname.startsWith(p));
    const auto = (kind: Kind, title: string, detail?: string) => {
      const started = Date.now();
      // Chờ một nhịp để màn hình kịp gọi toast riêng; nếu có thì bỏ câu chung
      window.setTimeout(() => {
        if (lastManual.current >= started - 50) return;
        if (!quiet()) push(kind, title, detail);
      }, 60);
    };
    window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
      if (!isAction(init)) return orig(input, init);
      setPending((n) => n + 1);
      const btn = lastBtn && Date.now() - lastBtn.at < 1500 ? lastBtn.el : null;
      lastBtn = null;
      if (btn) { btn.setAttribute('data-busy', ''); btn.setAttribute('aria-busy', 'true'); }
      try {
        const res = await orig(input, init);
        void (async () => {
          try {
            if (!res.ok) {
              auto('error', 'Thao tác không thành công', res.status >= 500 ? 'Máy chủ gặp lỗi. Thử lại sau ít phút, nếu vẫn lỗi hãy báo quản trị.' : res.status === 403 ? friendlyError('Forbidden') : `Máy chủ từ chối (mã ${res.status}). Tải lại trang rồi thử lại.`);
              return;
            }
            const redirected = !!res.headers.get('x-action-redirect');
            let wrote = false;
            try { wrote = !!JSON.parse(res.headers.get('x-action-revalidated') || '[[],0,0]')[1]; } catch { /* bỏ qua */ }
            const result = redirected ? undefined : actionResultFrom(await res.clone().text());
            const err = errorOf(result);
            if (err) auto('error', 'Thao tác không thành công', err);
            else if (wrote || redirected) auto('success', 'Đã lưu', 'Thao tác đã được thực hiện.');
          } catch { /* không chặn luồng chính */ }
        })();
        return res;
      } catch (e) {
        auto('error', 'Mất kết nối', 'Không gửi được tới máy chủ. Kiểm tra mạng rồi thử lại.');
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
      {pending > 0 && <div className="lc-progress print:hidden" aria-hidden />}
      {slow && (
        <div role="status" className="pointer-events-none fixed inset-x-0 bottom-[calc(5rem+env(safe-area-inset-bottom))] z-[60] flex justify-center lg:bottom-6 print:hidden">
          <span className="flex items-center gap-2 rounded-full bg-foreground/90 px-4 py-2 text-sm text-background shadow-lg">
            <Loader2 className="size-4 animate-spin" aria-hidden /> Đang xử lý…
          </span>
        </div>
      )}
      <div className="pointer-events-none fixed inset-x-3 top-[calc(4rem+env(safe-area-inset-top))] z-[70] flex flex-col items-end gap-2 sm:left-auto sm:right-4 sm:w-96 print:hidden" aria-live="polite">
        {items.map((t) => <Toast key={t.id} item={t} onClose={() => remove(t.id)} />)}
      </div>
    </Ctx.Provider>
  );
}

const ICON = { success: CheckCircle2, error: XCircle, info: Info } as const;
const TONE: Record<Kind, string> = {
  success: 'border-success/30 [&_svg.lc-ic]:text-success',
  error: 'border-destructive/40 [&_svg.lc-ic]:text-destructive',
  info: 'border-primary/30 [&_svg.lc-ic]:text-primary',
};

function Toast({ item, onClose }: { item: Item; onClose: () => void }) {
  const I = ICON[item.kind];
  return (
    <div role={item.kind === 'error' ? 'alert' : 'status'} className={cn('lc-toast pointer-events-auto flex w-full items-start gap-3 rounded-lg border bg-card p-3 pr-2 text-sm shadow-lg', TONE[item.kind])}>
      <I className="lc-ic mt-0.5 size-5 shrink-0" aria-hidden />
      <div className="min-w-0 flex-1">
        <p className="font-medium text-foreground">{item.title}</p>
        {item.detail && <p className="mt-0.5 break-words text-muted-foreground">{item.detail}</p>}
      </div>
      <button type="button" onClick={onClose} className="-m-1 grid size-9 shrink-0 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-label="Đóng thông báo">
        <X className="size-4" aria-hidden />
      </button>
    </div>
  );
}
