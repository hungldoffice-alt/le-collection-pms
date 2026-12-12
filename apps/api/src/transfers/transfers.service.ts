import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { FolioStatus, Prisma, ReservationStatus, TransferStatus as S } from '@lc/db';
import { fmtDateTime } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { hasPerm } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { lockPropertyShared } from '../common/property-lock';
import { FolioService } from '../folio/folio.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import type { AssignTransferDto, CreateTransferDto, TransferStatusDto, VehicleDto } from './dto';
import { recordTripTx } from './fleet';

const LIVE: S[] = [S.REQUESTED, S.ASSIGNED];

/** Lỗi exclusion constraint chống trùng giờ xe / tài xế */
function overlapMessage(e: unknown): string | null {
  const m = e instanceof Error ? e.message : String(e);
  if (m.includes('transfer_jobs_vehicle_no_overlap')) return 'Xe này đã có chuyến khác trùng giờ';
  if (m.includes('transfer_jobs_driver_no_overlap')) return 'Tài xế này đã có chuyến khác trùng giờ';
  if (m.includes('23P01') || m.includes('exclusion constraint')) return 'Xe hoặc tài xế đã có chuyến khác trùng giờ';
  return null;
}

/**
 * Phase 45: đưa đón sân bay / bến tàu gắn với đặt phòng.
 * - Một xe, một tài xế không chạy hai chuyến chồng giờ (ràng buộc trong CSDL, kiểm thêm ở đây để báo lỗi rõ).
 * - Không xếp quá số chỗ, quá số kiện hành lý của xe.
 * - Hoàn tất chuyến có phí: ghi vào folio đặt phòng (bộ phận TRANSFER), một lần. Gói giá có đưa đón thì miễn phí tự động.
 */
@Injectable()
export class TransfersService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly folio: FolioService,
  ) {}

  // ------------------------------------------------------------ xe

  vehicles(propertyId: string) {
    return this.prisma.vehicle.findMany({ where: { propertyId }, orderBy: [{ isActive: 'desc' }, { code: 'asc' }] });
  }

  async createVehicle(propertyId: string, dto: VehicleDto, u: AuthUser) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const v = await tx.vehicle.create({ data: { propertyId, code: dto.code, name: dto.name.trim(), plate: dto.plate?.trim().toUpperCase() || null, seats: dto.seats, luggage: dto.luggage ?? 0, isActive: dto.isActive ?? true, trackOdometer: dto.trackOdometer ?? true, fuelBaselineL100: dto.fuelBaselineL100 ? new Prisma.Decimal(dto.fuelBaselineL100) : null } });
        await this.audit.log(tx, { actor: u.username, propertyId, action: 'transfer.vehicle.create', entity: 'vehicle', entityId: v.id, after: v });
        return v;
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('Mã xe đã có');
      throw e;
    }
  }

  async updateVehicle(id: string, dto: VehicleDto, u: AuthUser) {
    const before = await this.prisma.vehicle.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Không có xe');
    if (!hasPerm(u, 'FO.TRANSFER.CONFIG', before.propertyId)) throw new ForbiddenException('Cần quyền FO.TRANSFER.CONFIG tại cơ sở này');
    return this.prisma.$transaction(async (tx) => {
      const v = await tx.vehicle.update({ where: { id }, data: { name: dto.name.trim(), plate: dto.plate?.trim().toUpperCase() || null, seats: dto.seats, luggage: dto.luggage ?? 0, isActive: dto.isActive ?? true, trackOdometer: dto.trackOdometer ?? before.trackOdometer, ...(dto.fuelBaselineL100 !== undefined ? { fuelBaselineL100: dto.fuelBaselineL100 ? new Prisma.Decimal(dto.fuelBaselineL100) : null } : {}) } });
      await this.audit.log(tx, { actor: u.username, propertyId: v.propertyId, action: 'transfer.vehicle.update', entity: 'vehicle', entityId: id, before, after: v });
      return v;
    });
  }

  /** Tài xế = nhân viên đang làm của cơ sở (bộ phận bất kỳ: nhiều nơi lễ tân, bảo vệ kiêm lái xe) */
  drivers(propertyId: string) {
    return this.prisma.employee.findMany({ where: { propertyId, status: 'ACTIVE' }, select: { id: true, code: true, fullName: true, department: true, position: true }, orderBy: { fullName: 'asc' } });
  }

  // ------------------------------------------------------------ chuyến

  async list(propertyId: string, from: string, to: string) {
    const rows = await this.prisma.transferJob.findMany({
      where: { propertyId, scheduledAt: { gte: new Date(`${from}T00:00:00+07:00`), lt: new Date(new Date(`${to}T00:00:00+07:00`).getTime() + 86_400_000) } },
      include: { vehicle: { select: { code: true, name: true, plate: true, seats: true } }, driver: { select: { fullName: true } }, reservation: { select: { code: true, status: true } } },
      orderBy: { scheduledAt: 'asc' },
    });
    return rows.map((r) => ({ ...r, price: r.price.toString() }));
  }

  /** Gói giá của đặt phòng có đưa đón (bộ phận TRANSFER) thì chuyến được miễn phí */
  private async packageCover(tx: Tx, reservationId: string) {
    const r = await tx.reservation.findUnique({ where: { id: reservationId }, select: { ratePlan: { select: { code: true, packages: { where: { department: 'TRANSFER' }, select: { name: true } } } } } });
    const p = r?.ratePlan?.packages[0];
    return p ? `Gói giá ${r!.ratePlan!.code}: ${p.name}` : null;
  }

  async create(propertyId: string, dto: CreateTransferDto, u: AuthUser) {
    const startsAt = new Date(dto.scheduledAt);
    if (Number.isNaN(startsAt.getTime())) throw new BadRequestException('Giờ đón / tiễn không hợp lệ');
    const endsAt = new Date(startsAt.getTime() + (dto.durationMin ?? 90) * 60_000);
    const price = BigInt(dto.price ?? '0');
    try {
      return await this.prisma.$transaction(async (tx) => {
        let guestName = dto.guestName?.trim();
        let cover: string | null = null;
        if (!dto.reservationId && dto.reservationCode?.trim()) {
          const byCode = await tx.reservation.findFirst({ where: { code: dto.reservationCode.trim().toUpperCase(), propertyId }, select: { id: true } });
          if (!byCode) throw new BadRequestException(`Không có đặt phòng ${dto.reservationCode.trim().toUpperCase()} ở cơ sở này`);
          dto.reservationId = byCode.id;
        }
        if (dto.reservationId) {
          const r = await tx.reservation.findUnique({ where: { id: dto.reservationId }, include: { guest: { select: { fullName: true } } } });
          if (!r || r.propertyId !== propertyId) throw new BadRequestException('Đặt phòng không thuộc cơ sở này');
          if (r.status === ReservationStatus.CANCELLED || r.status === ReservationStatus.NO_SHOW) throw new ConflictException('Đặt phòng đã huỷ / không đến');
          guestName ||= r.guest.fullName;
          cover = await this.packageCover(tx, r.id);
        }
        if (!guestName) throw new BadRequestException('Nhập tên khách');
        let complimentary = !!cover;
        let compReason = cover;
        if (!cover && dto.complimentary) {
          if (!hasPerm(u, 'FO.TRANSFER.COMP', propertyId)) throw new ForbiddenException('Miễn phí chuyến ngoài gói cần quyền FO.TRANSFER.COMP (quản lý)');
          if (!dto.compReason?.trim()) throw new BadRequestException('Nhập lý do miễn phí');
          complimentary = true;
          compReason = dto.compReason.trim();
        }
        const job = await tx.transferJob.create({
          data: {
            propertyId, reservationId: dto.reservationId ?? null, direction: dto.direction, location: dto.location ?? 'AIRPORT', place: dto.place?.trim() || null,
            flightNumber: dto.flightNumber?.replace(/\s+/g, '').toUpperCase() || null, scheduledAt: startsAt, endsAt, passengerCount: dto.passengerCount, luggageCount: dto.luggageCount ?? 0,
            guestName, price: complimentary ? 0n : price, complimentary, compReason, note: dto.note?.trim() || null, createdBy: u.username,
          },
        });
        await this.audit.log(tx, { actor: u.username, propertyId, action: 'transfer.create', entity: 'transfer_job', entityId: job.id, after: { ...job, price: job.price.toString() }, sensitive: complimentary && !cover });
        if (dto.vehicleId) return this.assignTx(tx, job.id, { vehicleId: dto.vehicleId, driverId: dto.driverId }, u);
        return { ...job, price: job.price.toString() };
      });
    } catch (e) {
      const m = overlapMessage(e);
      if (m) throw new ConflictException(m);
      throw e;
    }
  }

  async assign(id: string, dto: AssignTransferDto, u: AuthUser) {
    try {
      return await this.prisma.$transaction((tx) => this.assignTx(tx, id, dto, u));
    } catch (e) {
      const m = overlapMessage(e);
      if (m) throw new ConflictException(m);
      throw e;
    }
  }

  private async assignTx(tx: Tx, id: string, dto: AssignTransferDto, u: AuthUser) {
    await tx.$queryRaw`SELECT id FROM transfer_jobs WHERE id = ${id}::uuid FOR UPDATE`;
    const j = await tx.transferJob.findUnique({ where: { id } });
    if (!j) throw new NotFoundException('Không có chuyến');
    if (!hasPerm(u, 'FO.TRANSFER', j.propertyId)) throw new ForbiddenException('Cần quyền FO.TRANSFER tại cơ sở này');
    if (!LIVE.includes(j.status)) throw new ConflictException('Chuyến đã xong hoặc đã huỷ');
    const v = await tx.vehicle.findUnique({ where: { id: dto.vehicleId } });
    if (!v || v.propertyId !== j.propertyId || !v.isActive) throw new BadRequestException('Xe không thuộc cơ sở hoặc đã ngừng dùng');
    if (j.passengerCount > v.seats) throw new ConflictException(`Xe ${v.code} chỉ chở ${v.seats} khách, chuyến có ${j.passengerCount} khách`);
    if (v.luggage > 0 && j.luggageCount > v.luggage) throw new ConflictException(`Xe ${v.code} chỉ chở ${v.luggage} kiện hành lý, chuyến có ${j.luggageCount} kiện`);
    if (dto.driverId) {
      const d = await tx.employee.findUnique({ where: { id: dto.driverId } });
      if (!d || d.propertyId !== j.propertyId || d.status !== 'ACTIVE') throw new BadRequestException('Tài xế không thuộc cơ sở hoặc đã nghỉ');
    }
    // báo lỗi rõ trước khi ràng buộc CSDL chặn
    const clash = await tx.transferJob.findFirst({
      where: { id: { not: id }, status: { in: [...LIVE, S.DONE] }, scheduledAt: { lt: j.endsAt }, endsAt: { gt: j.scheduledAt }, OR: [{ vehicleId: v.id }, ...(dto.driverId ? [{ driverId: dto.driverId }] : [])] },
      select: { vehicleId: true, guestName: true, scheduledAt: true },
    });
    if (clash) throw new ConflictException(`${clash.vehicleId === v.id ? `Xe ${v.code}` : 'Tài xế'} đã có chuyến ${fmtDateTime(clash.scheduledAt)} (${clash.guestName}) trùng giờ`);
    const out = await tx.transferJob.update({ where: { id }, data: { vehicleId: v.id, driverId: dto.driverId ?? null, status: S.ASSIGNED } });
    await this.audit.log(tx, { actor: u.username, propertyId: j.propertyId, action: 'transfer.assign', entity: 'transfer_job', entityId: id, before: { vehicleId: j.vehicleId, driverId: j.driverId }, after: { vehicleId: v.id, driverId: dto.driverId ?? null } });
    return { ...out, price: out.price.toString() };
  }

  /** Hoàn tất / huỷ / khách không đến. Hoàn tất chuyến có phí thì ghi folio một lần. */
  async setStatus(id: string, dto: TransferStatusDto, u: AuthUser) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM transfer_jobs WHERE id = ${id}::uuid FOR UPDATE`;
      const j = await tx.transferJob.findUnique({ where: { id }, include: { vehicle: { select: { code: true, trackOdometer: true } }, driver: { select: { fullName: true } } } });
      if (!j) throw new NotFoundException('Không có chuyến');
      if (!hasPerm(u, 'FO.TRANSFER', j.propertyId)) throw new ForbiddenException('Cần quyền FO.TRANSFER tại cơ sở này');
      if (!LIVE.includes(j.status)) throw new ConflictException('Chuyến đã xong hoặc đã huỷ');
      if (dto.status !== 'DONE') {
        if (!dto.reason?.trim()) throw new BadRequestException('Nhập lý do');
        const out = await tx.transferJob.update({ where: { id }, data: { status: dto.status, note: [j.note, `${dto.status === 'CANCELLED' ? 'Huỷ' : 'Khách không đến'}: ${dto.reason.trim()}`].filter(Boolean).join('\n'), doneAt: new Date(), doneBy: u.username } });
        await this.audit.log(tx, { actor: u.username, propertyId: j.propertyId, action: dto.status === 'CANCELLED' ? 'transfer.cancel' : 'transfer.no_show', entity: 'transfer_job', entityId: id, after: { reason: dto.reason } });
        return { job: { ...out, price: out.price.toString() }, line: null };
      }
      if (!j.vehicleId) throw new ConflictException('Chưa xếp xe cho chuyến này');
      // Phase 114: xe có ghi công tơ thì hoàn tất chuyến phải nhập công tơ đầu / cuối; đối chiếu tuyến chuẩn theo nơi đón
      let tripId: string | null = null;
      if (j.vehicle?.trackOdometer || dto.odometerStart !== undefined || dto.odometerEnd !== undefined) {
        if (dto.odometerStart === undefined || dto.odometerEnd === undefined) throw new BadRequestException({ statusCode: 400, code: 'ODOMETER_REQUIRED', message: `Nhập công tơ mét đầu và cuối chuyến của xe ${j.vehicle?.code ?? ''}` });
        const r = await recordTripTx(tx, { vehicleId: j.vehicleId, purpose: 'TRANSFER', transferJobId: j.id, routeId: dto.routeId ?? null, routeCode: dto.routeId ? null : j.location, driverName: j.driver?.fullName ?? null, startedAt: j.scheduledAt, odometerStart: dto.odometerStart, odometerEnd: dto.odometerEnd }, u.username, this.audit);
        tripId = r.trip.id;
      }
      let line = null;
      let folioId: string | null = null;
      if (j.price > 0n && !j.complimentary) {
        const property = await lockPropertyShared(tx, j.propertyId);
        const open = j.reservationId ? await tx.folio.findFirst({ where: { reservationId: j.reservationId, status: FolioStatus.OPEN }, orderBy: { createdAt: 'asc' } }) : null;
        // không có folio đặt phòng đang mở (khách lẻ, hoặc đã trả phòng trước chuyến tiễn): mở folio riêng để thu
        folioId = open?.id ?? (await tx.folio.create({ data: { propertyId: j.propertyId, label: `Đưa đón: ${j.guestName}` } })).id;
        const desc = `${j.direction === 'PICKUP' ? 'Đón' : 'Tiễn'} ${j.place ?? (j.location === 'PIER' ? 'bến tàu' : 'sân bay')}${j.flightNumber ? ` ${j.flightNumber}` : ''} (${j.passengerCount} khách, xe ${j.vehicle?.code ?? ''})`;
        line = await this.folio.chargeTx(tx, { folioId, property, department: 'TRANSFER', gross: j.price, description: desc, sourceKey: `TRANSFER:${j.id}`, actor: u.username });
      }
      const out = await tx.transferJob.update({ where: { id }, data: { status: S.DONE, doneAt: new Date(), doneBy: u.username, folioLineId: line?.id ?? null } });
      await this.audit.log(tx, { actor: u.username, propertyId: j.propertyId, action: 'transfer.done', entity: 'transfer_job', entityId: id, after: { folioId, folioLineId: line?.id ?? null, price: j.price.toString(), complimentary: j.complimentary, tripId } });
      return { job: { ...out, price: out.price.toString() }, folioId, line };
    });
  }
}
