import { PREF_LABEL, fmtDateTime, type PrefCategory, codeLabel } from '@lc/shared';
import { ui } from '@/lib/ui';

/** Nhãn folio tiền phòng công ty / đại lý trả (máy chủ: folio/routing.ts OTA_COLLECT_LABEL) */
const OTA_COLLECT_LABEL = 'OTA thu hộ';
import Link from 'next/link';
import { ReconfirmButtons } from '@/app/no-show-risk/reconfirm';
import { hasPermAt } from '@/lib/perm';
import { ChevronLeft } from 'lucide-react';
import type { BookingCatalog, KeyCredential, Me, ReservationOverview, ReservationServiceRow, SpecialService, StayIncident } from '@/lib/api';
import { api, ApiError } from '@/lib/server-api';
import { Money } from '@/components/pms/layout';
import { PageHelpButton } from '@/components/pms/page-help';
import { PropertyTag } from '@/components/pms/property';
import { RoomStatusBadge, StatusBadge } from '@/components/pms/status';
import { Alert } from '@/components/ui/alert';
import { dm, dmy, weekday } from '@/lib/format';
import { ReservationActions } from './actions-client';
import { FolioPanel } from './folio-client';
import { FolioRoutesPanel } from './folio-routes-client';
import { IncidentsPanel, KeysPanel, StayPassPanel, type StayPassRow } from './incidents-client';
import { guestOrigin, qrSvg } from '@/lib/guest-origin';
import { SharersPanel } from './sharers-client';
import { OccupantSheetButton, ResidenceBanner } from './residence-banner';
import { Badge } from '@/components/ui/badge';
import { AllergyBadges, GuestFlags } from '../../guests/ui';
import { MealPlanSelect, NoPostToggle, OtaCollectToggle, RoomChargeLimit, ServicesPanel } from './services-client';

/** Chi tiết đặt phòng cho lễ tân: lưu trú, khách, phòng và giá, folio; thao tác theo trạng thái. */
export default async function ReservationDetail(
  props: { params: Promise<{ id: string }>; searchParams: Promise<{ created?: string }> }
) {
  const searchParams = await props.searchParams;
  const params = await props.params;
  let r: ReservationOverview;
  try {
    r = await api<ReservationOverview>(`/reservations/${params.id}/overview`);
  } catch (e) {
    return <Alert variant="destructive">{e instanceof ApiError && e.status === 404 ? 'Không có đặt phòng này.' : e instanceof ApiError && e.status === 403 ? 'Bạn không có quyền xem đặt phòng này.' : 'Không tải được đặt phòng.'}</Alert>;
  }
  const [cat, services, catalog] = await Promise.all([
    api<BookingCatalog>(`/properties/${r.property.id}/booking-catalog`).catch(() => null),
    api<ReservationServiceRow[]>(`/reservations/${r.id}/services`).catch(() => null),
    api<SpecialService[]>(`/properties/${r.property.id}/special-services`).catch(() => [] as SpecialService[]),
  ]);
  const [incidents, keys, me, stayPasses] = await Promise.all([
    api<StayIncident[]>(`/reservations/${r.id}/incidents`).catch(() => null),
    api<KeyCredential[]>(`/reservations/${r.id}/keys`).catch(() => null),
    api<Me>('/auth/me').catch(() => null),
    api<{ passes: StayPassRow[] }>(`/reservations/${r.id}/stay-passes`).catch(() => null),
  ]);
  // Phase 118: rủi ro không đến (đặt phòng đã xác nhận, chưa nhận phòng)
  const risk = r.status === 'CONFIRMED' ? await api<{ applicable: boolean; tier?: string; tierLabel?: string; score?: number; reconfirmStatus?: string | null; factors?: { label: string; points: number }[] }>(`/reservations/${r.id}/no-show-risk`).catch(() => null) : null;
  // Phase 116: QR dịch vụ phòng của lượt ở (ảnh QR dựng ở server)
  const origin = stayPasses?.passes.some((p) => p.token) ? await guestOrigin() : '';
  const passQr = Object.fromEntries(await Promise.all((stayPasses?.passes ?? []).filter((p) => p.token && p.path).map(async (p) => [p.token!, await qrSvg(origin + p.path!)] as const)));
  const roleAt = (roles: string[]) => !!me?.roles.some((x) => x.role === 'ADMIN' || (roles.includes(x.role) && (x.propertyId === null || x.propertyId === r.property.id)));
  const openIncidents = incidents?.filter((i) => i.status !== 'RESOLVED').length ?? 0;
  const lastNight = new Date(Date.parse(r.checkOut + 'T00:00:00Z') - 864e5).toISOString().slice(0, 10);
  const Item = ({ k, children }: { k: string; children: React.ReactNode }) => (
    <div className="flex justify-between gap-3 py-1.5 text-sm"><dt className="text-muted-foreground">{k}</dt><dd className="min-w-0 text-right">{children}</dd></div>
  );
  const moved = r.rooms.some((x) => x.nights.some((n) => n.room !== x.number));
  // Rà giao diện 13/12: đặt phòng công ty / đại lý trả tiền phòng (bỏ tích Khách trả tiền phòng): tách folio công ty và folio khách
  const companyFolio = r.otaCollect ? r.folios.find((f) => f.label === OTA_COLLECT_LABEL) ?? null : null;
  const guestFolios = r.otaCollect ? r.folios.filter((f) => f.label !== OTA_COLLECT_LABEL) : r.folios;
  const guestBalance = guestFolios.reduce((a, f) => a + BigInt(f.balance), 0n);
  // Khai báo lưu trú: khách chính đang ở hoặc đã trả phòng mà thiếu quốc tịch / giấy tờ
  const missingId = [!r.guest.nationality && 'quốc tịch', !r.guest.hasIdDocument && 'số giấy tờ (CCCD / hộ chiếu)'].filter((x): x is string => !!x);
  const checkedOut = r.status === 'CHECKED_OUT';
  const rooms = r.rooms.map((x) => x.number);

  return (
    <div className="space-y-4 pb-28 sm:pb-0">
      <Link href={`/reservations?property=${r.property.id}`} className="inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-primary lg:min-h-0"><ChevronLeft className="size-4" />Đặt phòng</Link>
      <ReservationActions
        canChargeback={roleAt(['ACCOUNTANT', 'MANAGER'])}
        openIncidents={r.status === 'CHECKED_IN' ? openIncidents : 0}
        r={r}
        segments={cat?.segments.filter((s) => s.isActive).map((s) => s.name) ?? []}
        sources={cat?.sources.filter((s) => s.isActive).map((s) => s.name) ?? []}
        header={
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <h1 className="font-display text-2xl font-semibold leading-tight sm:text-3xl">{r.guest.fullName}</h1>
              <span className="flex items-center gap-2"><StatusBadge status={r.status} /><GuestFlags vip={r.guest.vip} blacklisted={r.guest.blacklisted} /><span className="hidden sm:block"><PageHelpButton /></span></span>
            </div>
            <p className="flex flex-wrap items-center gap-x-2 text-sm text-muted-foreground"><PropertyTag id={r.property.id} />{[`${r.code}${r.agentRef ? ` (${r.agentRef})` : ''}`, rooms.length ? `phòng ${rooms.join(', ')}` : 'chưa xếp phòng', `từ ${weekday(r.checkIn)} ${dmy(r.checkIn)} đến ${weekday(r.checkOut)} ${dmy(r.checkOut)}`, `${r.nights} đêm`].join(', ')}</p>
          </div>
        }
      />
      {r.guest.blacklisted && <Alert variant="destructive">Khách trong danh sách không nhận{r.guest.blacklistReason ? `: ${r.guest.blacklistReason}` : ''}. Báo quản lý trước khi nhận phòng.</Alert>}
      {searchParams.created && <Alert>Đã tạo đặt phòng {r.code}{r.status === 'CHECKED_IN' ? ' và nhận phòng' : ''}.</Alert>}
      {r.cancelReason && (
        <Alert variant="destructive">
          {r.status === 'NO_SHOW' ? 'Không đến' : 'Đã huỷ'}: {r.cancelReason}
          {r.cancelNo && <span className="block text-xs">Số huỷ {r.cancelNo}{r.cancelledBy ? ` · ${r.cancelledBy}` : ''}{r.cancelledAt ? ` · ${fmtDateTime(r.cancelledAt)}` : ''}</span>}
        </Alert>
      )}
      {r.status === 'TENTATIVE' && r.tentative && (
        <Alert variant={r.tentative.expired ? 'destructive' : 'warning'}>
          {r.tentative.online
            ? `Giữ phòng online / chờ cọc${r.tentative.optionUntil ? ` đến ${fmtDateTime(r.tentative.optionUntil)}` : ''}. Đặt phòng tự xác nhận khi khách xác nhận hoặc tiền cọc về.`
            : `Chờ xác nhận${r.tentative.reason ? ` (${r.tentative.reason})` : ''}: phòng đang được giữ${r.tentative.optionUntil ? ` đến ${fmtDateTime(r.tentative.optionUntil)}` : ''}. ${r.tentative.expired ? 'Đã quá hạn giữ chỗ: liên hệ khách rồi Xác nhận, Đổi hạn giữ chỗ hoặc Huỷ đặt phòng.' : 'Bấm Xác nhận đặt phòng khi khách chốt; nhận cọc thì tự xác nhận. Quá hạn hệ thống không tự huỷ mà báo đỏ để lễ tân xử lý.'} Chưa nhận phòng được khi chưa xác nhận.`}
        </Alert>
      )}
      {r.waitlist && !r.overbook && (
        <Alert variant="warning">
          Danh sách chờ: {r.waitlist.rooms} phòng {r.waitlist.roomType?.name ?? ''}. Chưa giữ phòng nào; bấm Xác nhận đặt phòng khi có phòng trống.
        </Alert>
      )}
      {r.overbook && (
        <Alert variant="warning">
          Bán vượt: {r.waitlist?.rooms ?? 1} phòng {r.waitlist?.roomType?.name ?? ''}, giá {Number(r.overbook.rate).toLocaleString('vi-VN')} ₫/đêm. Chưa xếp phòng nên chưa nhận phòng được. Bấm Xếp phòng khi có phòng trống; hết phòng thật thì Chuyển khách.
        </Alert>
      )}
      {r.walk && (
        <Alert variant="destructive">
          Đã chuyển khách sang {r.walk.to ?? 'nơi khác'}{r.walk.compensation !== '0' ? `, đền bù ${Number(r.walk.compensation).toLocaleString('vi-VN')} ₫` : ''}.
        </Alert>
      )}
      {r.copiedFromId && <p className="text-xs text-muted-foreground">Nhân bản từ <Link className="underline" href={`/reservations/${r.copiedFromId}`}>đặt phòng gốc</Link>.</p>}

      {r.status === 'CHECKED_IN' && openIncidents > 0 && (
        <Alert variant="destructive">Khách còn {openIncidents} sự cố chưa xử lý. Gặp khách để bù đắp trước khi trả phòng (mục Sự cố trong kỳ ở bên dưới).</Alert>
      )}
      {(r.status === 'CHECKED_IN' || checkedOut) && missingId.length > 0 && <ResidenceBanner resId={r.id} late={checkedOut} missing={missingId} />}

      <div className="grid gap-4 lg:grid-cols-3">
        <section className="rounded-xl border bg-card p-4">
          <h2 className="mb-2 flex items-center justify-between gap-2 font-medium">Lưu trú{checkedOut && <Badge variant="secondary">Đã trả phòng, chỉ xem</Badge>}</h2>
          <dl className="divide-y">
            <Item k="Phòng">{r.rooms.length ? r.rooms.map((x) => `${x.number}, ${x.type.name}`).join('; ') : 'Chưa xếp phòng'}</Item>
            <Item k="Ngày đến">{dmy(r.checkIn)}</Item>
            <Item k="Ngày đi">{dmy(r.checkOut)}</Item>
            <Item k="Số khách">{r.adults} người lớn{r.children ? `, ${r.children} trẻ em` : ''}</Item>
            {(r.arrival.eta || r.arrival.arrivalFlight || r.arrival.pickup || r.arrival.earlyCheckIn) && <Item k="Đến">{[r.arrival.eta, r.arrival.arrivalFlight, r.arrival.pickup && 'cần đón', r.arrival.earlyCheckIn && 'xin nhận sớm'].filter(Boolean).join(' · ')}</Item>}
            {(r.arrival.etd || r.arrival.departureFlight || r.arrival.dropoff) && <Item k="Đi">{[r.arrival.etd, r.arrival.departureFlight, r.arrival.dropoff && 'cần tiễn'].filter(Boolean).join(' · ')}</Item>}
            {r.houseUse && <Item k="Loại đặt phòng">Nội bộ / Khách mời (giá 0, không tính phòng bán)</Item>}
            <Item k="Nguồn">{codeLabel(r.channel)}</Item>
            {risk?.applicable && (
              <Item k="Rủi ro không đến">
                <Link className={`${ui.rowLink} -my-1.5${risk.tier === 'HIGH' ? ' text-destructive' : risk.tier === 'MEDIUM' ? ' text-warning' : ''}`} href={`/no-show-risk?property=${r.property.id}`} title={risk.factors?.map((f) => `${f.label} (${f.points})`).join('\n')}>{risk.tierLabel} · {risk.score} điểm</Link>
                {me && hasPermAt(me, 'FO.RES.RECONFIRM', r.property.id) && <div className="mt-1"><ReconfirmButtons id={r.id} status={risk.reconfirmStatus ?? null} /></div>}
              </Item>
            )}
            <Item k="Phân khúc">{r.segment ? codeLabel(r.segment) : '–'}</Item>
            <Item k="Mã giá">{r.ratePlan ? `${r.ratePlan.code} · ${r.ratePlan.name}` : 'Giá công bố'}</Item>
            <Item k="Ăn sáng"><MealPlanSelect resId={r.id} value={r.mealPlan} planMeal={r.ratePlan?.mealPlan ?? null} editable={r.actions.edit} /></Item>
            <Item k="Ghi nợ vào phòng"><NoPostToggle resId={r.id} value={r.noPost} editable={r.actions.edit} /></Item>
            <Item k="Tiền phòng"><OtaCollectToggle resId={r.id} value={!!r.otaCollect} editable={r.actions.edit} /></Item>
            {!r.noPost && <Item k="Hạn mức ghi nợ"><RoomChargeLimit resId={r.id} value={r.roomChargeLimit ?? null} editable={r.actions.edit} /></Item>}
            {r.agent && <Item k="Đối tác">{r.agent.name}{r.contract && ` · HĐ ${r.contract.code}`}</Item>}
            {r.event && <Item k="Sự kiện"><Link className={`${ui.rowLink} -my-1.5`} href={`/mice/${r.event.id}`}>{r.event.name}</Link></Item>}
            <Item k="Tạo lúc">{fmtDateTime(r.createdAt)}{r.createdBy && ` · ${r.createdBy}`}</Item>
          </dl>
        </section>
        <section className="rounded-xl border bg-card p-4">
          <h2 className="mb-2 flex items-center justify-between gap-2 font-medium">Khách<Link className={`${ui.link} -my-2.5 -mr-2`} href={`/guests/${r.guest.id}`}>Hồ sơ khách</Link></h2>
          <dl className="divide-y">
            <Item k="Họ tên">{r.guest.fullName}</Item>
            <Item k="Điện thoại">{r.guest.phone ? <a className={`${ui.rowLink} -my-1.5`} href={`tel:${r.guest.phone}`}>{r.guest.phone}</a> : '–'}</Item>
            <Item k="Email"><span className="break-all">{r.guest.email ?? '–'}</span></Item>
            <Item k="Quốc tịch">{r.guest.nationality ?? '–'}</Item>
            <Item k="Đã ở trong chuỗi">{r.guest.history && r.guest.history.stays > 0 ? <>{r.guest.history.stays} lần, {r.guest.history.nights} đêm{r.guest.history.properties > 1 ? ` tại ${r.guest.history.properties} cơ sở` : ''}, chi tiêu <Money value={r.guest.history.lifetimeSpend} />{r.guest.history.lastStay && <span className="text-muted-foreground"> · gần nhất {dmy(r.guest.history.lastStay.checkOut)} ({r.guest.history.lastStay.property})</span>}</> : 'Khách mới'}</Item>
            {r.guest.history?.suggestedTier && (r.guest.vip ?? '') < r.guest.history.suggestedTier && <Item k="Hạng gợi ý"><Link className={`${ui.rowLink} -my-1.5`} href={`/guests/${r.guest.id}`}>{r.guest.history.suggestedTier}</Link><span className="text-muted-foreground"> · {r.guest.history.tierReason}</span></Item>}
            <Item k="Giấy tờ">{r.guest.hasIdDocument ? 'Đã có' : <Link className={`${ui.rowLink} -my-1.5`} href={`/residence?property=${r.property.id}`}>Chưa khai báo lưu trú</Link>}</Item>
          </dl>
          {!['CANCELLED', 'NO_SHOW', 'WAITLIST'].includes(r.status) && <div className="mt-2"><OccupantSheetButton resId={r.id} propertyId={r.property.id} /></div>}
          {r.guest.history?.allergies?.length ? <div className="mt-3 border-t pt-3"><AllergyBadges items={r.guest.history.allergies} /></div> : null}
          {r.guest.history?.preferences?.length ? (
            <ul className="mt-2 flex flex-wrap gap-1 text-xs">{r.guest.history.preferences.map((p) => <li key={p.id} className="rounded-full border px-2 py-0.5">{PREF_LABEL[p.category as PrefCategory] ?? p.category}: {p.value}</li>)}</ul>
          ) : null}
          {(r.specialRequest || r.note || r.guest.preferences) && (
            <div className="mt-3 space-y-2 border-t pt-3 text-sm">
              {r.guest.preferences && <p className="whitespace-pre-line"><span className="text-muted-foreground">Sở thích: </span>{r.guest.preferences}</p>}
              {r.specialRequest && <p><span className="text-muted-foreground">Yêu cầu: </span>{r.specialRequest}</p>}
              {r.note && <p className="whitespace-pre-line"><span className="text-muted-foreground">Ghi chú: </span>{r.note}</p>}
            </div>
          )}
        </section>
        <section className="rounded-xl border bg-card p-4">
          <h2 className="mb-2 font-medium">Tiền</h2>
          <dl className="divide-y">
            <Item k={`Tiền phòng ${r.nights} đêm`}><Money value={r.roomTotal} /></Item>
            {r.deposit !== '0' && <Item k="Đã đặt cọc"><Money value={r.deposit} /></Item>}
            {r.otaCollect ? (
              <>
                <div className="py-2">
                  <div className="flex justify-between gap-3 text-sm"><dt className="font-medium">Folio công ty / đại lý{r.agent ? `: ${r.agent.name}` : ''}</dt><dd><Money value={companyFolio?.balance ?? '0'} /></dd></div>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    Tiền phòng dự kiến <Money value={r.roomTotal} />, vào folio này mỗi đêm khi chạy kiểm toán đêm.{' '}
                    {companyFolio?.status === 'CLOSED' ? <span className="font-medium text-success">Đã chuyển công nợ đối tác.</span> : 'Khi trả phòng thu bằng Công nợ đối tác để chuyển sang phải thu.'}
                  </p>
                </div>
                <div className="py-2">
                  <div className="flex justify-between gap-3 text-sm"><dt className="font-medium">Folio khách phát sinh</dt><dd><Money value={guestBalance.toString()} /></dd></div>
                  <p className="mt-0.5 text-xs text-muted-foreground">Dịch vụ khách tự trả (minibar, ăn uống, spa…){guestFolios.length > 1 ? `, gồm ${guestFolios.map((f) => f.label).join(', ')}` : ''}.</p>
                </div>
              </>
            ) : (
              r.folios.map((f) => <Item key={f.id} k={`Folio ${f.label}${f.status === 'CLOSED' ? ' (đã đóng)' : ''}`}><Money value={f.balance} /></Item>)
            )}
            {r.balance.startsWith('-') ? (
              <Item k="Khách trả trước"><Money value={r.balance.slice(1)} className="text-base font-semibold text-success" /></Item>
            ) : (
              <Item k="Còn nợ"><Money value={r.balance} className="text-base font-semibold" /></Item>
            )}
          </dl>
          <p className="mt-2 text-2xs text-muted-foreground">Tiền phòng vào folio mỗi đêm khi chạy kiểm toán đêm. Giá đã gồm phí phục vụ và VAT. In folio tạm tính, phiếu đăng ký lưu trú, phiếu ăn sáng ở nút In đầu trang.</p>
        </section>
      </div>

      <section className="rounded-xl border bg-card">
        <h2 className="p-4 pb-2 font-medium">Phòng và giá</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted text-left text-xs text-muted-foreground">
              <tr><th className="px-4 py-2 font-medium">Phòng</th><th className="px-4 py-2 font-medium">Hạng</th><th className="px-4 py-2 font-medium">Buồng phòng</th><th className="px-4 py-2 text-right font-medium">Giá/đêm</th><th className="px-4 py-2 text-right font-medium">Giường phụ</th><th className="px-4 py-2 font-medium">Đêm đang giữ</th></tr>
            </thead>
            <tbody>
              {r.rooms.map((x) => (
                <tr key={x.id} className="border-t">
                  <td className="px-4 py-2 font-semibold tabular-nums">{x.number}</td>
                  <td className="px-4 py-2">{x.type.name}</td>
                  <td className="px-4 py-2"><RoomStatusBadge status={x.hkStatus} /></td>
                  <td className="px-4 py-2 text-right"><Money value={x.ratePerNight} /></td>
                  <td className="px-4 py-2 text-right">{x.extraBeds ? <>{x.extraBeds} × <Money value={x.extraBedRate} /></> : <span className="text-muted-foreground">–</span>}</td>
                  <td className="px-4 py-2 text-xs text-muted-foreground">
                    {x.nights.length === 0 ? 'Đã nhả' : moved && x.segments?.length ? x.segments.map((g) => `${g.room}: ${dm(g.from)}→${dm(g.to)}`).join(' · ') : x.nights.map((n) => dm(n.date)).join(', ')}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {services && <ServicesPanel resId={r.id} list={services} catalog={catalog} from={r.checkIn > r.property.businessDate ? r.checkIn : r.property.businessDate} to={lastNight} canBook={r.actions.edit} checkedIn={r.status === 'CHECKED_IN'} />}

      <SharersPanel r={r} />

      {incidents && (incidents.length > 0 || r.status === 'CHECKED_IN' || r.status === 'CONFIRMED') && (
        <IncidentsPanel resId={r.id} list={incidents} rooms={r.rooms.map((x) => x.number)} canEdit={r.status === 'CHECKED_IN' || r.status === 'CONFIRMED'} canResolve={roleAt(['FRONT_OFFICE', 'MANAGER'])} />
      )}
      {keys && (keys.length > 0 || r.status === 'CHECKED_IN') && <KeysPanel resId={r.id} keys={keys} canReissue={r.status === 'CHECKED_IN'} />}
      {stayPasses && (stayPasses.passes.length > 0 || r.status === 'CHECKED_IN') && <StayPassPanel resId={r.id} passes={stayPasses.passes} qr={passQr} canReissue={r.status === 'CHECKED_IN' && !!me && (me.roles.some((x) => x.role === 'ADMIN') || !!me.perms?.some((p) => (p.propertyId === null || p.propertyId === r.property.id) && p.codes.includes('FO.STAY_PASS')))} />}

      <div id="folio" className="scroll-mt-20" />
      <FolioRoutesPanel resId={r.id} folios={r.folios.map((f) => ({ id: f.id, label: f.label, status: f.status }))} editable={r.status === 'CHECKED_IN' || r.status === 'CONFIRMED' || r.status === 'TENTATIVE'} />
      {r.folios.map((f) => <FolioPanel key={f.id} folioId={f.id} resId={r.id} label={f.label} adjustment={f.adjustment ?? null} open={f.status === 'OPEN'} others={r.folios.filter((o) => o.id !== f.id && o.status === 'OPEN').map((o) => ({ id: o.id, label: o.label }))} depositAllowed={r.status === 'CONFIRMED' || r.status === 'TENTATIVE'} locked={r.status === 'CHECKED_OUT'} />)}
    </div>
  );
}
