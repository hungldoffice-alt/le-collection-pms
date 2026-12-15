'use client';
import { useState, useTransition } from 'react';
import { ui } from '@/lib/ui';
import { openWebsiteAdmin } from './actions';

/** Mở trang quản trị website trong thẻ mới, đã đăng nhập sẵn bằng tài khoản PMS */
export function OpenWebsiteAdmin({ disabled }: { disabled?: boolean }) {
  const [msg, setMsg] = useState('');
  const [pending, start] = useTransition();
  return (
    <div className="space-y-2">
      <button className={ui.primary} disabled={disabled || pending} onClick={() => {
        // mở thẻ ngay trong lúc bấm để trình duyệt không chặn cửa sổ bật lên, rồi mới gán địa chỉ
        const tab = window.open('about:blank', '_blank');
        start(async () => {
          const r = await openWebsiteAdmin();
          if (r.url && tab) { tab.location.href = r.url; setMsg(''); }
          else if (r.url) window.location.href = r.url;
          else { tab?.close(); setMsg(r.error ?? 'Không mở được trang quản trị'); }
        });
      }}>{pending ? 'Đang mở…' : 'Mở trang quản trị nội dung'}</button>
      {msg && <p className="text-sm text-destructive">{msg}</p>}
    </div>
  );
}
