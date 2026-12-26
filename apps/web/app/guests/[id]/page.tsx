import Link from 'next/link';
import { ChevronLeft } from 'lucide-react';
import type { GuestDetail } from '@/lib/api';
import { api, apiOr404 } from '@/lib/server-api';
import { PageHeader, Stat } from '@/components/pms/layout';
import { PropertyTag } from '@/components/pms/property';
import { StatusBadge } from '@/components/pms/status';
import { Alert } from '@/components/ui/alert';
import { money } from '@/lib/format';
import { EditGuest, MergePanel } from './guest-client';
import { AllergyBadges, GuestFlags, dmy } from '../ui';
import { ApplyTier, PrefsPanel } from '../prefs';
import { ui } from '@/lib/ui';

const GENDER: Record<string, string> = { MALE: 'Nam', FEMALE: 'Nữ', OTHER: 'Khác' };

function Item({ k, children }: { k: string; children: React.ReactNode }) {
  return <div className="flex justify-between gap-3 py-2 text-sm"><dt className="text-muted-foreground">{k}</dt><dd className="text-right">{children}</dd></div>;
}

/** Hồ sơ một khách: thông tin, thống kê lưu trú, lịch sử đặt phòng, hồ sơ nghi trùng. */
export default async function GuestPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const g = await apiOr404<GuestDetail>(`/guests/${params.id}`);
  const editable = !g.anonymizedAt && !g.mergedInto;
  return (
    <div className="space-y-4">
      <Link href="/guests" className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground lg:min-h-0 hover:text-foreground"><ChevronLeft className="size-4" />Khách hàng</Link>
      <PageHeader title={g.fullName} meta={<span className="inline-flex flex-wrap items-center gap-2"><GuestFlags vip={g.vip} blacklisted={g.blacklisted} />{g.tags.map((t) => <span key={t} className="rounded-full border px-2 text-xs">{t}</span>)}</span>} actions={editable ? <EditGuest g={g} /> : undefined} />
      {g.mergedInto && <Alert variant="warning">Hồ sơ này đã gộp vào <Link className="underline" href={`/guests/${g.mergedInto.id}`}>{g.mergedInto.fullName}</Link>.</Alert>}
      {g.anonymizedAt && <Alert variant="warning">Khách đã được ẩn danh theo yêu cầu bảo vệ dữ liệu cá nhân.</Alert>}
      {g.blacklisted && <Alert variant="destructive">Không nhận khách này{g.blacklistReason ? `: ${g.blacklistReason}` : ''}.</Alert>}

      {g.golden?.allergies.length ? <div><AllergyBadges items={g.golden.allergies} /></div> : null}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
        <Stat label="Số lần ở" value={g.stats.stays} sub={g.stats.lastStay ? `lần cuối ${dmy(g.stats.lastStay)}` : 'chưa ở'} />
        <Stat label="Số đêm" value={g.stats.nights} />
        <Stat label="Tổng chi tiêu" value={money(g.stats.revenue)} sub="phát sinh trên folio, gồm phí và VAT" />
        <Stat label="Lần đến tới" value={g.stats.nextStay ? dmy(g.stats.nextStay) : 'Chưa có'} />
      </div>

      {g.golden && (
        <section className="space-y-2 rounded-xl border bg-card p-4">
          <h2 className="font-medium">Giá trị khách toàn chuỗi</h2>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Doanh thu thuần trọn đời" value={money(g.golden.ltv.net)} sub="chưa phí phục vụ, VAT, TTĐB; gồm spa, nhà hàng" />
            <Stat label="Phòng" value={money(g.golden.ltv.room)} sub={g.golden.adr ? `giá phòng bình quân ${money(g.golden.adr)}/đêm` : undefined} />
            <Stat label="Nhà hàng, minibar" value={money(g.golden.ltv.fnb)} />
            <Stat label="Spa" value={money(g.golden.ltv.spa)} />
          </div>
          {g.golden.properties.length > 0 && <p className="text-sm text-muted-foreground">Đã ở: {g.golden.properties.map((p) => `${p.name} ${p.stays} lần, ${p.nights} đêm`).join('; ')}{g.golden.firstStay ? ` · lần đầu ${dmy(g.golden.firstStay)}` : ''}</p>}
          {g.golden.suggestedTier && (g.golden.vip ?? '') < g.golden.suggestedTier && editable && <ApplyTier guestId={g.id} tier={g.golden.suggestedTier} reason={g.golden.tierReason} />}
        </section>
      )}

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="rounded-xl border bg-card p-4">
          <h2 className="mb-2 font-medium">Thông tin</h2>
          <dl className="divide-y">
            <Item k="Điện thoại">{g.phone ? <a className={`${ui.rowLink} -my-2`} href={`tel:${g.phone}`}>{g.phone}</a> : '–'}</Item>
            <Item k="Email"><span className="break-all">{g.email ?? '–'}</span></Item>
            <Item k="Quốc tịch">{g.nationality ?? '–'}</Item>
            <Item k="Ngày sinh">{g.dateOfBirth ? dmy(g.dateOfBirth) : '–'}</Item>
            <Item k="Giới tính">{g.gender ? GENDER[g.gender] : '–'}</Item>
            <Item k="Giấy tờ">{g.idNumber ? `${g.idType ?? ''} ${g.idNumber}` : '–'}</Item>
            <Item k="Đồng ý dữ liệu">{g.consentAt ? dmy(g.consentAt.slice(0, 10)) : 'Chưa'}</Item>
          </dl>
        </section>
        <section className="space-y-3 rounded-xl border bg-card p-4">
          <h2 className="font-medium">Sở thích, dị ứng</h2>
          <PrefsPanel guestId={g.id} items={g.golden?.preferences ?? []} canEdit={editable && !!g.canEditPrefs} />
          {g.preferences && <p className="whitespace-pre-line border-t pt-3 text-sm"><span className="text-muted-foreground">Ghi chú cũ: </span>{g.preferences}</p>}
          {g.notes && <p className="whitespace-pre-line border-t pt-3 text-sm text-muted-foreground">{g.notes}</p>}
        </section>
        <section className="space-y-2 rounded-xl border bg-card p-4">
          <h2 className="font-medium">Hồ sơ nghi trùng</h2>
          {g.duplicates.length ? <MergePanel id={g.id} items={g.duplicates} /> : <p className="text-sm text-muted-foreground">Không thấy hồ sơ trùng.</p>}
          {g.mergedFrom.length > 0 && <p className="text-xs text-muted-foreground">Đã gộp từ: {g.mergedFrom.map((m) => m.fullName).join(', ')}</p>}
        </section>
      </div>

      <section className="space-y-2">
        <h2 className="font-medium">Lịch sử đặt phòng ({g.reservations.length})</h2>
        <ul className="divide-y rounded-xl border bg-card">
          {g.reservations.map((r) => (
            <li key={r.id}>
              <Link href={`/reservations/${r.id}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm hover:bg-accent/40">
                <span className="flex flex-wrap items-center gap-2"><PropertyTag id={r.propertyId} /><span className="font-medium">{r.code}</span><span className="text-muted-foreground">phòng {r.rooms.join(', ') || '–'}</span></span>
                <span className="flex items-center gap-2 tabular-nums text-muted-foreground">{dmy(r.checkIn)} đến {dmy(r.checkOut)}<StatusBadge status={r.status} /></span>
              </Link>
            </li>
          ))}
        </ul>
      </section>
    </div>
  );
}
