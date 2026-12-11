'use client';
import { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import type { ReservationOverview } from '@/lib/api';
import { ui } from '@/lib/ui';
import { breakShare } from '../actions';

/** Khách ở chung phòng: tên, phòng, folio riêng; tách khách khi trả phòng trước (folio riêng phải hết số dư). */
export function SharersPanel({ r }: { r: ReservationOverview }) {
  const router = useRouter();
  const [err, setErr] = useState('');
  const [pending, start] = useTransition();
  if (!r.sharers.length) return null;
  const folioLabel = (id: string | null) => (id ? r.folios.find((f) => f.id === id) : null);
  return (
    <section className="rounded-xl border bg-card p-4">
      <h2 className="mb-2 font-medium">Khách ở chung</h2>
      <ul className="divide-y text-sm">
        {r.sharers.map((s) => {
          const f = folioLabel(s.folioId);
          return (
            <li key={s.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
              <div>
                <div className="font-medium">{s.fullName} <span className="text-xs text-muted-foreground">{s.nationality}{s.room ? ` · phòng ${s.room}` : ''}</span></div>
                <div className="text-xs text-muted-foreground">{f ? `Folio riêng${f.status === 'CLOSED' ? ' (đã đóng)' : ''}` : 'Dùng folio chung'}{s.leftAt ? ` · đã tách lúc ${new Date(s.leftAt).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}` : ''}</div>
              </div>
              {!s.leftAt && r.status === 'CHECKED_IN' && (
                <button className={ui.small} disabled={pending} onClick={() => start(async () => { setErr(''); const x = await breakShare(r.id, s.id); if (x.error) return setErr(x.error); router.refresh(); })}>Tách (trả phòng trước)</button>
              )}
            </li>
          );
        })}
      </ul>
      {err && <p role="alert" className="mt-2 text-sm text-destructive">{err}</p>}
    </section>
  );
}
