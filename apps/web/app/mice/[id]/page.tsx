import Link from 'next/link';
import { ChevronLeft, FileText, MoreHorizontal, Printer } from 'lucide-react';
import { EmptyState, Money, PageHeader, Stat } from '@/components/pms/layout';
import { propertyStyle } from '@/components/pms/property';
import { StatusBadge } from '@/components/pms/status';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { buttonVariants } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import type { Me } from '@/lib/api';
import { dm, dmHeader, dmy, weekday } from '@/lib/format';
import { api, apiOr404 } from '@/lib/server-api';
import { cn } from '@/lib/utils';
import { type EventDetail, type FunctionSpace, BILLING_LABEL, CATEGORY_LABEL, KIND_LABEL, SETUP_LABEL, STATUS_LABEL } from '../types';
import { GroupStayActions, RoomingListDialog } from './rooming-client';
import { MilestonesCard, TaskList, BillingForm, BlockForm, BookFromBlock, CancelSessionButton, ReservationBillingSelect, DeleteItemButton, IssueBeoButton, ItemForm, PostChargesButton, SessionForm, StatusActions } from './event-client';
import { PrintPreviewButton } from '@/components/pms/print-preview';
import { groupCardHref } from '@/lib/group-card';
import { ui } from '@/lib/ui';

interface RoomType { id: string; code: string; name: string }

/** Chi tiết sự kiện: trạng thái, các buổi với BEO, khối phòng đoàn, folio tổng, các bản BEO đã phát hành. */
export default async function EventPage(props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const [me, e] = await Promise.all([api<Me>('/auth/me'), apiOr404<EventDetail>(`/events/${params.id}`)]);
  const has = (...roles: string[]) => me.roles.some((r) => r.role === 'ADMIN' || (roles.includes(r.role) && (r.propertyId === null || r.propertyId === e.propertyId)));
  const canEdit = has('SALES', 'MANAGER') && ['INQUIRY', 'TENTATIVE', 'DEFINITE'].includes(e.status);
  const canBook = has('SALES', 'MANAGER', 'FRONT_OFFICE') && ['TENTATIVE', 'DEFINITE'].includes(e.status);
  const canStay = has('MANAGER', 'FRONT_OFFICE');
  const canPrintCards = has('SALES', 'MANAGER', 'FRONT_OFFICE', 'ACCOUNTANT');
  const canPost = has('SALES', 'MANAGER', 'FRONT_OFFICE', 'ACCOUNTANT', 'FNB') && e.status === 'DEFINITE';
  const [spaces, types] = canEdit
    ? await Promise.all([api<FunctionSpace[]>(`/properties/${e.propertyId}/function-spaces`), api<{ roomTypes: RoomType[] }>(`/properties/${e.propertyId}`).then((p) => p.roomTypes).catch(() => [] as RoomType[])])
    : [[] as FunctionSpace[], [] as RoomType[]];
  const live = e.sessions.filter((s) => !s.cancelled);
  // Chỉ mời hoàn tất khi sự kiện đã qua ngày kết thúc (API cũng chặn)
  const next = e.nextStatuses.filter((s) => s !== 'COMPLETED' || e.endDate.slice(0, 10) < e.businessDate);
  const ps = propertyStyle(e.propertyId);
  const dueDeposit = BigInt(e.depositRequired) - BigInt(e.depositPaid);
  const unposted = live.flatMap((s) => s.items).filter((i) => !i.folioLineId && BigInt(i.unitPrice) > 0n).length;

  // Khối phòng gom theo hạng: mỗi hạng một hàng, các đêm thành cột
  const nights = [...new Set(e.blocks.map((b) => b.night))].sort();
  const blockTypes = [...new Map(e.blocks.map((b) => [b.roomTypeId, b.roomType])).entries()];

  return (
    <div className="space-y-6">
      <Link href={`/mice?property=${e.propertyId}`} className="inline-flex min-h-11 items-center gap-1 text-sm text-muted-foreground lg:min-h-0 hover:text-foreground"><ChevronLeft className="size-4" />Sự kiện {ps.short}</Link>
      <PageHeader
        meta={<span className="inline-flex items-center gap-2">{e.code} · {KIND_LABEL[e.kind] ?? e.kind}<StatusBadge status={e.status} label={STATUS_LABEL[e.status]} /></span>}
        title={e.name}
        description={`${e.startDate === e.endDate ? dmy(e.startDate) : `${dmy(e.startDate)} đến ${dmy(e.endDate)}`} · ${e.pax} khách · ${e.agent?.name ?? 'Khách trực tiếp'}`}
        actions={
          <>
            <PrintPreviewButton className={buttonVariants({ variant: 'outline' })} doc={{ title: `BEO ${e.code}`, href: `/mice/${e.id}/beo` }}><Printer />Xem BEO</PrintPreviewButton>
            {/* điện thoại: các nút chuyển trạng thái nằm ở thanh dưới đáy màn hình */}
            {canEdit && <div className="hidden sm:contents"><StatusActions id={e.id} next={next} /></div>}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" aria-label="Việc khác của sự kiện" className={cn(buttonVariants({ variant: 'outline' }), 'px-3')}><MoreHorizontal /></button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem asChild><Link href={`/mice/${e.id}/foc`}>Phòng miễn phí (FOC)</Link></DropdownMenuItem>
                <DropdownMenuItem asChild><Link href={`/mice/${e.id}/attrition`}>Hụt phòng, hụt ăn uống</Link></DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </>
        }
      />

      {e.optionExpired && <Alert variant="destructive" title={`Quá hạn giữ chỗ ${e.optionDate ? dmy(e.optionDate) : ''}`}>Liên hệ khách để chốt, hoặc chuyển sang Không chốt được để nhả không gian và khối phòng.</Alert>}
      {e.status === 'TENTATIVE' && !e.optionExpired && e.optionDate && <Alert variant="warning">Đang giữ chỗ đến hết {dmy(e.optionDate)}.</Alert>}
      {e.changedSinceIssue && <Alert variant="warning" title={`BEO đã thay đổi sau bản số ${e.beoVersion}`}>Phát hành bản mới để bếp, F&B, kỹ thuật và buồng phòng nhận thay đổi.</Alert>}
      {e.lostReason && <Alert variant="info" title="Lý do">{e.lostReason}</Alert>}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Doanh thu dự kiến" value={<Money value={e.estimate.total} />} sub={<>BEO <Money value={e.estimate.beo} />, phòng <Money value={e.estimate.rooms} /></>} />
        <Stat label="Cọc đã nhận" value={<Money value={e.depositPaid} />} sub={BigInt(e.depositRequired) > 0n ? (dueDeposit > 0n ? <>Còn thiếu <Money value={String(dueDeposit)} /></> : 'Đã đủ cọc') : 'Không yêu cầu cọc'} tone={dueDeposit > 0n ? 'down' : undefined} />
        <Stat label="Đã ghi folio tổng" value={<Money value={e.folio?.charged ?? '0'} />} sub={e.folio ? <>Còn phải thu <Money value={e.folio.balance} /></> : 'Folio mở khi chốt sự kiện'} />
        <Stat label="BEO" value={e.beoVersion ? `Bản ${e.beoVersion}` : 'Chưa phát hành'} sub={e.beos[0] ? `${e.beos[0].issuedBy}, ${dmy(e.beos[0].issuedAt)}` : undefined} />
      </div>

      <div className="flex flex-wrap gap-2">
        {canEdit && <IssueBeoButton id={e.id} blocked={!live.length ? 'Sự kiện chưa có buổi nào: thêm buổi rồi mới phát hành BEO.' : !['TENTATIVE', 'DEFINITE'].includes(e.status) && 'Chỉ phát hành BEO khi sự kiện đang giữ chỗ hoặc đã chốt.'} />}
        {canPost && <PostChargesButton id={e.id} pending={unposted} />}
        {e.beos.map((b) => <PrintPreviewButton key={b.version} doc={{ title: `BEO ${e.code}, bản ${b.version}`, href: `/mice/${e.id}/beo?v=${b.version}` }} className={buttonVariants({ variant: 'ghost', size: 'sm' })}><FileText />Bản {b.version}</PrintPreviewButton>)}
      </div>

      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="font-display text-xl font-semibold">Chương trình và BEO</h2>
          {canEdit && <SessionForm eventId={e.id} spaces={spaces.filter((s) => s.isActive)} defaults={{ date: e.startDate.slice(0, 10), pax: e.pax }} />}
        </div>
        {!e.sessions.length && <EmptyState title="Chưa có buổi nào" description="Thêm buổi: không gian, giờ, kiểu bố trí, số khách. Sau đó thêm món, đồ uống, thiết bị cho từng buổi." />}
        {e.sessions.map((s) => {
          const total = s.items.reduce((a, i) => a + BigInt(i.amount), 0n);
          return (
            <Card key={s.id} className={cn(s.cancelled && 'opacity-60')}>
              <CardHeader className="flex-row flex-wrap items-start justify-between gap-2 space-y-0">
                <div>
                  <div className="text-xs text-muted-foreground">{weekday(s.date)} {dm(s.date)} · <span className="tabular-nums">{s.start}–{s.end}</span></div>
                  <CardTitle className="mt-0.5">{s.title}</CardTitle>
                  <div className="mt-1 flex flex-wrap gap-1.5 text-xs">
                    <Badge variant="outline">{s.space.name}</Badge>
                    <Badge variant="outline">{SETUP_LABEL[s.setup]}</Badge>
                    <Badge variant="outline">{s.pax} khách</Badge>
                    {(s.setupMinutes > 0 || s.teardownMinutes > 0) && <Badge variant="outline">Dựng {s.setupMinutes}′ · dọn {s.teardownMinutes}′</Badge>}
                    {s.cancelled ? <Badge variant="destructive">Đã huỷ</Badge> : s.holdsSpace ? <Badge variant="success">Đang giữ không gian</Badge> : <Badge variant="secondary">Chưa giữ không gian</Badge>}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <Money value={String(total)} className="font-semibold" />
                  {canEdit && !s.cancelled && !s.items.some((i) => i.folioLineId) && <CancelSessionButton id={s.id} />}
                </div>
              </CardHeader>
              <CardContent className="space-y-3">
                {s.note && <p className="text-sm text-muted-foreground">{s.note}</p>}
                {s.items.length > 0 && (
                  <ul className="divide-y rounded-lg border text-sm">
                    {s.items.map((i) => (
                      <li key={i.id} className="flex items-start gap-3 px-3 py-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-baseline gap-x-2">
                            <span className="font-medium">{i.description}</span>
                            <span className="text-xs text-muted-foreground">{CATEGORY_LABEL[i.category]}</span>
                            {i.folioLineId && <Badge variant="success" className="text-2xs">Đã ghi folio</Badge>}
                          </div>
                          {i.note && <div className="text-xs text-muted-foreground">{i.note}</div>}
                        </div>
                        <div className="text-right tabular-nums">
                          <div>{i.quantity} × <Money value={i.unitPrice} /></div>
                          <div className="text-xs text-muted-foreground"><Money value={i.amount} /></div>
                        </div>
                        {canEdit && !i.folioLineId && <DeleteItemButton id={i.id} />}
                      </li>
                    ))}
                  </ul>
                )}
                {canEdit && !s.cancelled && <ItemForm sessionId={s.id} pax={s.pax} />}
              </CardContent>
            </Card>
          );
        })}
      </section>

      <section className="grid gap-3 lg:grid-cols-2">
        <MilestonesCard eventId={e.id} items={e.depositMilestones} canEdit={canEdit} endDate={e.endDate.slice(0, 10)} />
        <Card>
          <CardHeader className="flex-row items-center justify-between space-y-0">
            <CardTitle>Việc theo bộ phận (BEO bản {e.beoVersion || '–'})</CardTitle>
            <Link href="/mice/tasks" className={`${ui.link} -mr-2`}>Bảng việc các bộ phận</Link>
          </CardHeader>
          <CardContent><TaskList tasks={e.tasks} canDo={has('SALES', 'MANAGER', 'FNB', 'HOUSEKEEPING')} /></CardContent>
        </Card>
      </section>

      <section className="space-y-3">
        <h2 className="font-display text-xl font-semibold">Khối phòng đoàn</h2>
        <p className="max-w-prose text-sm text-muted-foreground">
          Khi sự kiện giữ chỗ hoặc đã chốt, phòng trong khối không bán trên kênh online.{' '}
          {e.blockCutoff ? `Phần chưa đặt tự nhả sau ${dmy(e.blockCutoff)}.` : 'Chưa đặt hạn nhả khối, khối giữ đến ngày ở.'}
        </p>
        {nights.length > 0 && (
          <div className="scroll-table -mx-4 overflow-x-auto border-y bg-card sm:mx-0 sm:rounded-xl sm:border">
            <table className="w-full text-sm">
              <thead className="bg-muted/60 text-xs text-muted-foreground">
                <tr><th className="sticky left-0 z-10 bg-muted p-2 text-left font-medium">Hạng phòng</th>{nights.map((n) => <th key={n} className="min-w-20 p-2 font-normal">{weekday(n)} {dmHeader(n)}</th>)}</tr>
              </thead>
              <tbody>
                {blockTypes.map(([typeId, rt]) => (
                  <tr key={typeId} className="border-t">
                    <th className="sticky left-0 z-10 bg-card p-2 text-left font-medium">{rt?.name ?? rt?.code}</th>
                    {nights.map((n) => {
                      const c = e.blocks.find((b) => b.roomTypeId === typeId && b.night === n);
                      return (
                        <td key={n} className={cn('border-l p-2 text-center tabular-nums', c && c.picked > c.rooms && 'text-destructive')}>
                          {c ? <><span className="font-medium">{c.picked}</span>/{c.rooms}<div className="text-2xs text-muted-foreground"><Money value={c.rate} /></div>{(c.released || c.past) && c.picked < c.rooms && <div className="text-2xs text-muted-foreground">đã nhả</div>}</> : '–'}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <p className="text-xs text-muted-foreground">Mỗi ô: đã đặt / số phòng giữ, giá đoàn mỗi đêm đã gồm phí phục vụ và VAT.</p>
        <div className="grid gap-3 lg:grid-cols-2">
          {canEdit && <BlockForm eventId={e.id} types={types} defaults={{ from: e.startDate.slice(0, 10), to: e.endDate.slice(0, 10) }} />}
          {canBook && e.blocks.length > 0 && <BookFromBlock eventId={e.id} propertyId={e.propertyId} checkIn={nights[0]} types={blockTypes.map(([id, rt]) => ({ id, name: rt?.name ?? '' }))} />}
        </div>
        {canEdit ? (
          <BillingForm eventId={e.id} current={e.roomBilling} reservations={e.reservations.filter((r) => ['TENTATIVE', 'CONFIRMED', 'CHECKED_IN'].includes(r.status)).length} hasFolio={!!e.folio} />
        ) : (
          <p className="text-sm text-muted-foreground">Thanh toán phòng đoàn: {BILLING_LABEL[e.roomBilling]}</p>
        )}
        {canBook && e.blocks.length > 0 && <RoomingListDialog eventId={e.id} types={blockTypes.map(([, rt]) => rt?.code ?? '').filter(Boolean)} />}
        {e.reservations.length > 0 && (
          <Card>
            <CardHeader className="flex-row flex-wrap items-center justify-between gap-2 space-y-0">
              <CardTitle>Đặt phòng của đoàn ({e.reservations.length})</CardTitle>
              {canPrintCards && e.reservations.some((r) => ['TENTATIVE', 'CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT'].includes(r.status)) && (
                <PrintPreviewButton className={buttonVariants({ variant: 'outline' })} doc={{ title: 'Phiếu đăng ký theo đoàn', href: groupCardHref(e.propertyId, { event: e.id }), langs: true, lang: 'both', price: false }}><Printer />Phiếu đăng ký theo đoàn</PrintPreviewButton>
              )}
            </CardHeader>
            <CardContent className="space-y-3">
              {canStay && (
                <GroupStayActions
                  eventId={e.id}
                  arrivals={e.reservations.filter((r) => r.status === 'CONFIRMED' && r.checkIn.slice(0, 10) === e.businessDate).length}
                  departures={e.reservations.filter((r) => r.status === 'CHECKED_IN' && r.checkOut.slice(0, 10) <= e.businessDate).length}
                />
              )}
              <ul className="divide-y text-sm">
                {e.reservations.map((r) => (
                  <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                    <span><span className="font-medium">{r.guest.fullName}</span> <span className="text-muted-foreground">{r.code}, phòng {r.rooms.map((x) => x.room.number).join(', ')}</span></span>
                    <span className="flex flex-wrap items-center gap-2 text-muted-foreground">
                      {dm(r.checkIn)} đến {dm(r.checkOut)}
                      <StatusBadge status={r.status} />
                      {canBook && ['TENTATIVE', 'CONFIRMED', 'CHECKED_IN'].includes(r.status) ? <ReservationBillingSelect id={r.id} value={r.billingRoute} /> : r.billingRoute !== 'GUEST' && <Badge variant="outline">{BILLING_LABEL[r.billingRoute]}</Badge>}
                    </span>
                  </li>
                ))}
              </ul>
            </CardContent>
          </Card>
        )}
      </section>

      <section className="space-y-2">
        <h2 className="font-display text-xl font-semibold">Liên hệ</h2>
        <dl className="grid gap-x-6 gap-y-1 text-sm sm:grid-cols-2">
          <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Người liên hệ</dt><dd>{e.contactName}</dd></div>
          {e.contactPhone && <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Điện thoại</dt><dd><a className={`${ui.rowLink} text-primary`} href={`tel:${e.contactPhone}`}>{e.contactPhone}</a></dd></div>}
          {e.contactEmail && <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Email</dt><dd>{e.contactEmail}</dd></div>}
          {e.agent && <div className="flex justify-between gap-2"><dt className="text-muted-foreground">Công ty, đại lý</dt><dd>{e.agent.name}</dd></div>}
        </dl>
        {e.note && <p className="whitespace-pre-line text-sm text-muted-foreground">{e.note}</p>}
      </section>

      {canEdit && next.length > 0 && (
        <div className="fixed inset-x-0 bottom-[calc(var(--lc-bottom-nav)+env(safe-area-inset-bottom))] z-30 flex gap-2 border-t bg-card/95 px-4 py-3 backdrop-blur sm:hidden">
          <StatusActions id={e.id} next={next} mobile />
        </div>
      )}
    </div>
  );
}
