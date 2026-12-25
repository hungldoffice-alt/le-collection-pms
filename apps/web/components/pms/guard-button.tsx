'use client';
import { forwardRef, useEffect, useState } from 'react';

/**
 * Nút gửi luôn bấm được (rà giao diện 26/12, mã C5): thay cho nút bị mờ khi còn thiếu ô. Bấm khi còn thiếu thì nút không chạy
 * lệnh mà ghi rõ "Còn thiếu: …" ngay cạnh và đưa con trỏ tới ô còn trống đầu tiên của form đó.
 * - `missing`: mỗi phần tử là tên thứ còn thiếu (chuỗi), `true` nếu chỉ biết là chưa đủ, hoặc giá trị rỗng khi đã đủ.
 * - `blocked`: câu nói rõ vì sao chưa làm được (chưa chọn dòng nào, chưa có thay đổi) khi lý do không phải thiếu ô.
 * `disabled` chỉ còn dùng cho lúc đang gửi hoặc không có quyền. Thao tác không đảo lại được vẫn giữ hộp xác nhận như cũ.
 */
type Missing = string | boolean | null | undefined | 0;
type Props = Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  missing?: Missing[];
  blocked?: string | false | null;
  /** id của ô cần đưa con trỏ tới; bỏ trống thì tới ô còn trống đầu tiên trong cùng form */
  focusId?: string;
  as?: React.ElementType;
  children?: React.ReactNode;
  /** Chuyển tiếp cho <Button> khi dùng `as={Button}` */
  variant?: string;
  size?: string;
};

const FIELD = 'input:not([type=hidden]):not([type=checkbox]):not([type=radio]):not([type=file]):not(:disabled):not([readonly]), select:not(:disabled), textarea:not(:disabled):not([readonly])';

/** Tên ô: nhãn, aria-label, chữ gợi ý. Dùng để tìm đúng ô ứng với thứ còn thiếu ("lý do", "số tiền"…). */
const fieldName = (f: HTMLElement) => `${f.getAttribute('aria-label') ?? ''} ${f.getAttribute('placeholder') ?? ''} ${f.closest('label')?.textContent ?? ''} ${f.id ? document.querySelector(`label[for="${CSS.escape(f.id)}"]`)?.textContent ?? '' : ''}`.toLowerCase();

function focusFirstEmpty(from: HTMLElement, focusId?: string, nouns: string[] = []) {
  let el: HTMLElement | null = focusId ? document.getElementById(focusId) : null;
  if (!el) {
    const scope = from.closest('form, [role=dialog], fieldset, section, li, tr, .rounded-xl, .rounded-lg') ?? document.getElementById('noi-dung') ?? document.body;
    const fields = Array.from(scope.querySelectorAll<HTMLInputElement>(FIELD)).filter((f) => f.getClientRects().length > 0);
    const empty = fields.filter((f) => !String(f.value ?? '').trim());
    const keys = nouns.map((n) => n.split(' (')[0].replace(/ hợp lệ$/, '').toLowerCase());
    // 1. ô có tên khớp thứ còn thiếu, 2. ô gõ chữ còn trống, 3. ô chọn còn trống
    el = keys.map((k) => fields.find((f) => fieldName(f).includes(k))).find(Boolean) ?? empty.find((f) => f.tagName !== 'SELECT') ?? empty[0] ?? null;
  }
  if (!el) return;
  el.scrollIntoView({ block: 'center', behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
  el.focus({ preventScroll: true });
}

export const GuardButton = forwardRef<HTMLButtonElement, Props>(function GuardButton({ missing, blocked, focusId, as, onClick, children, ...rest }, ref) {
  const Comp: React.ElementType = as ?? 'button';
  const [shown, setShown] = useState(false);
  const named = (missing ?? []).filter((m): m is string => typeof m === 'string' && m !== '');
  const vague = (missing ?? []).some((m) => m === true);
  const why = blocked || (named.length ? `Còn thiếu: ${named.join(', ')}.` : vague ? 'Chưa đủ hoặc chưa đúng thông tin. Xem lại các ô còn trống hoặc đang báo đỏ.' : null);
  useEffect(() => {
    if (!why) setShown(false);
  }, [why]);
  return (
    <>
      <Comp
        {...rest}
        ref={ref}
        aria-invalid={shown && why ? true : undefined}
        onClick={(e: React.MouseEvent<HTMLButtonElement>) => {
          if (why) {
            e.preventDefault();
            e.stopPropagation();
            setShown(true);
            if (!blocked) focusFirstEmpty(e.currentTarget, focusId, named);
            return;
          }
          onClick?.(e);
        }}
      >
        {children}
      </Comp>
      {shown && why && (
        <span role="alert" className="basis-full text-sm font-medium text-destructive">
          {why}
        </span>
      )}
    </>
  );
});
