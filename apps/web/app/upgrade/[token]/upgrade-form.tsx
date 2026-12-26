'use client';
import { useState, useTransition } from 'react';
import { BrandLogo } from '@/components/pms/brand';
import { money } from '@/lib/format';
import { ui } from '@/lib/ui';
import { answerUpgrade } from './actions';

export type UpgradeView = { property: string; from: string; to: string; maxAdults: number; checkIn: string; checkOut: string; nights: number; pricePerNight: string; total: string; status: 'OFFERED' | 'ACCEPTED' | 'DECLINED' | 'EXPIRED' | 'CANCELLED' };

/** Lời mời nâng hạng cho khách: song ngữ Việt / Anh, một bước bấm */
export function UpgradeForm({ token, view }: { token: string; view: UpgradeView }) {
  const [state, setState] = useState<{ done?: 'yes' | 'no'; error?: string; room?: string }>({});
  const [busy, start] = useTransition();
  const answer = (yes: boolean) => start(async () => {
    const r = await answerUpgrade(token, yes);
    setState(r.error ? { error: r.error } : { done: yes ? 'yes' : 'no', room: r.room });
  });
  const open = view.status === 'OFFERED' && !state.done;
  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-5 px-6 py-10">
      <BrandLogo variant="light" className="mx-auto w-40" />
      <div className="space-y-1 text-center">
        <h1 className="font-display text-2xl font-semibold leading-tight">Nâng hạng phòng tại {view.property}</h1>
        <p className="text-sm text-muted-foreground">Room upgrade offer</p>
      </div>
      <div className="space-y-2 rounded-lg border border-border p-4 text-sm">
        <div>Kỳ ở / Stay: {view.checkIn} – {view.checkOut} ({view.nights} đêm / nights)</div>
        <div>Từ / From: {view.from}</div>
        <div className="font-medium">Lên / To: {view.to} (tối đa {view.maxAdults} người lớn / adults)</div>
        <div className="pt-2 text-base">Phụ thu / Supplement: <span className="font-semibold">{money(view.pricePerNight)} đ</span> mỗi đêm / per night</div>
        <div>Tổng / Total: <span className="font-semibold">{money(view.total)} đ</span> (đã gồm phí phục vụ, VAT / incl. service charge and VAT), thanh toán khi trả phòng / payable at check-out.</div>
      </div>
      {state.error && <p className="text-sm text-destructive">{state.error}</p>}
      {open ? (
        // Điện thoại: hai nút xếp dọc, mỗi nút rộng hết khung (đặt cạnh nhau thì rộng 478px, tràn khỏi màn hình 320–390px)
        <div className="flex flex-col gap-3 sm:flex-row">
          <button className={ui.primary + ' sm:flex-1'} disabled={busy} onClick={() => answer(true)}>Nhận nâng hạng / Accept</button>
          <button className={ui.ghost + ' sm:flex-1'} disabled={busy} onClick={() => answer(false)}>Không, cảm ơn / No thanks</button>
        </div>
      ) : (
        <p className="text-center text-sm">
          {state.done === 'yes' || view.status === 'ACCEPTED' ? 'Đã nâng hạng, hẹn gặp quý khách. / Upgrade confirmed, see you soon.'
            : state.done === 'no' || view.status === 'DECLINED' ? 'Cảm ơn quý khách, đặt phòng giữ nguyên. / Thank you, your booking is unchanged.'
            : 'Lời mời đã hết hạn. / This offer has expired.'}
        </p>
      )}
    </main>
  );
}
