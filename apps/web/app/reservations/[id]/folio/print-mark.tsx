'use client';
import { useEffect, useRef, useState } from 'react';
import { recordFolioPrint } from '../../actions';

/**
 * Ghi nhật ký mỗi lần in folio (nút In hoặc Ctrl+P đều phát sự kiện beforeprint) và hiện dấu "bản in lại" cho bản chốt
 * đã in trước đó. In xong lần đầu, dấu hiện ngay cho lần in kế tiếp mà không cần tải lại trang. Nhãn do trang in truyền vào.
 */
export function FolioPrintMark({ folioId, lang, final, prior, label, nth }: { folioId: string; lang: string; final: boolean; prior: number; label: string; nth: string }) {
  const [count, setCount] = useState(prior);
  const busy = useRef(false);
  useEffect(() => {
    const onPrint = () => {
      if (busy.current) return;
      busy.current = true;
      recordFolioPrint(folioId, lang)
        .then((x) => { if (x.data) setCount(x.data.finalPrints); })
        .catch(() => undefined)
        .finally(() => { busy.current = false; });
    };
    window.addEventListener('beforeprint', onPrint);
    return () => window.removeEventListener('beforeprint', onPrint);
  }, [folioId, lang]);
  if (!final || count < 1) return null;
  return (
    <span className="mt-1 inline-block rounded border-2 border-[#D9603F] px-2 py-0.5 text-xs font-bold uppercase tracking-wide text-[#D9603F]" style={{ printColorAdjust: 'exact', WebkitPrintColorAdjust: 'exact' }}>
      {label} · {nth} {count + 1}
    </span>
  );
}
