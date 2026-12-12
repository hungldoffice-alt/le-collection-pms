import { BadRequestException, Body, ConflictException, Controller, Get, Injectable, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Put, Query } from '@nestjs/common';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength, ValidateNested } from 'class-validator';
import { Prisma, Role } from '@lc/db';
import { DEFAULT_ARI_CORRIDOR, addDays, ariStatus, averageRateIndex, fromDbDate, toDbDate, type IsoDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { SELLABLE_ROOM } from '../common/sellable';
import { PrismaService } from '../prisma/prisma.service';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
export class CompsetDto {
  @IsString() @MinLength(2) @MaxLength(120) name!: string;
  @IsOptional() @IsString() @MaxLength(300) reference?: string;
}
export class CompsetUpdateDto {
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsString() @MaxLength(300) reference?: string;
}
export class CompsetRateInput {
  @IsUUID() compsetId!: string;
  @Matches(DATE) stayDate!: string;
  @Matches(/^\d{4,10}$/, { message: 'Giá là số đồng' }) rate!: string;
}
export class CompsetRatesDto {
  @IsArray() @ArrayMaxSize(2000) @ValidateNested({ each: true }) @Type(() => CompsetRateInput) rates!: CompsetRateInput[];
  @IsOptional() @IsIn(['MANUAL', 'CSV']) source?: 'MANUAL' | 'CSV';
}
export class AriQuery {
  @IsOptional() @Matches(DATE) from?: string;
  @IsOptional() @Matches(DATE) to?: string;
}

const envNum = (k: string, d: number) => {
  const v = Number(process.env[k]);
  return process.env[k] !== undefined && process.env[k] !== '' && Number.isFinite(v) ? v : d;
};
export const ariCorridor = () => ({ min: envNum('COMPSET_ARI_MIN', DEFAULT_ARI_CORRIDOR.min), max: envNum('COMPSET_ARI_MAX', DEFAULT_ARI_CORRIDOR.max) });

/**
 * Phase 102: khách sạn đối thủ (compset) của từng cơ sở, giá chụp theo đêm ở (nhập tay hoặc tệp CSV; hệ thống không tự lấy giá từ OTA),
 * chỉ số ARI = giá bình quân của mình trên sổ (ADR) / giá trung bình đối thủ × 100, đặt cạnh công suất và RevPAR của mình.
 * Ngày ARI ra ngoài hành lang COMPSET_ARI_MIN..COMPSET_ARI_MAX (mặc định 90..115) được đánh dấu để xem lại giá.
 */
@Injectable()
export class CompsetService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  list(propertyId: string) {
    return this.prisma.compsetProperty.findMany({ where: { propertyId }, orderBy: [{ isActive: 'desc' }, { name: 'asc' }], include: { _count: { select: { rates: true } } } });
  }

  async create(propertyId: string, dto: CompsetDto, u: AuthUser) {
    try {
      return await this.prisma.$transaction(async (tx) => {
        const c = await tx.compsetProperty.create({ data: { propertyId, name: dto.name.trim(), reference: dto.reference?.trim() || null, createdBy: u.username } });
        await this.audit.log(tx, { actor: u.username, propertyId, action: 'compset.create', entity: 'compset', entityId: c.id, after: c });
        return c;
      });
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') throw new ConflictException('Đã có đối thủ cùng tên');
      throw e;
    }
  }

  async update(propertyId: string, id: string, dto: CompsetUpdateDto, u: AuthUser) {
    const c = await this.prisma.compsetProperty.findFirst({ where: { id, propertyId } });
    if (!c) throw new NotFoundException('Không có đối thủ này');
    return this.prisma.$transaction(async (tx) => {
      const n = await tx.compsetProperty.update({ where: { id }, data: dto });
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'compset.update', entity: 'compset', entityId: id, before: c, after: n });
      return n;
    });
  }

  async setRates(propertyId: string, dto: CompsetRatesDto, u: AuthUser) {
    const ids = [...new Set(dto.rates.map((r) => r.compsetId))];
    const own = await this.prisma.compsetProperty.count({ where: { id: { in: ids }, propertyId } });
    if (own !== ids.length) throw new BadRequestException('Có đối thủ không thuộc cơ sở này');
    const source = dto.source ?? 'MANUAL';
    return this.prisma.$transaction(async (tx) => {
      for (const r of dto.rates) {
        const data = { rate: BigInt(r.rate), source, capturedAt: new Date(), capturedBy: u.username };
        await tx.compsetRate.upsert({ where: { compsetId_stayDate: { compsetId: r.compsetId, stayDate: toDbDate(r.stayDate as IsoDate) } }, create: { compsetId: r.compsetId, stayDate: toDbDate(r.stayDate as IsoDate), ...data }, update: data });
      }
      await this.audit.log(tx, { actor: u.username, propertyId, action: 'compset.rates', entity: 'compset', entityId: propertyId, after: { count: dto.rates.length, source } });
      return { saved: dto.rates.length };
    });
  }

  /** Mỗi đêm: ADR, công suất, RevPAR của mình; giá đối thủ (trung bình, thấp, cao); ARI; ngoài hành lang hay không */
  async ari(propertyId: string, fromIn?: string, toIn?: string) {
    const prop = await this.prisma.property.findUniqueOrThrow({ where: { id: propertyId }, select: { businessDate: true } });
    const from = (fromIn ?? fromDbDate(prop.businessDate)) as IsoDate;
    const to = (toIn ?? addDays(from, 29)) as IsoDate;
    if (to < from || addDays(from, 92) < to) throw new BadRequestException('Khoảng ngày tối đa 93 ngày');
    const rooms = await this.prisma.room.count({ where: { propertyId, ...SELLABLE_ROOM } });
    const [own, comp, compsets] = await Promise.all([
      this.prisma.$queryRaw<{ night: Date; sold: bigint; rev: bigint }[]>`
        select rn.night, count(*) as sold, coalesce(sum(coalesce(nr.rate, rr.rate_per_night)), 0)::bigint as rev
        from room_nights rn
        join rooms r on r.id = rn.room_id join room_types rt on rt.id = r.room_type_id
        join reservation_rooms rr on rr.id = rn.reservation_room_id
        join reservations res on res.id = rr.reservation_id
        left join reservation_night_rates nr on nr.reservation_room_id = rr.id and nr.night = rn.night
        where rn.property_id = ${propertyId} and rn.kind = 'OCCUPIED' and rn.night between ${from}::date and ${to}::date
          and r.kind <> 'WHOLE_VILLA' and rt.is_sellable and res.house_use = false and res.status::text in ('TENTATIVE', 'CONFIRMED', 'CHECKED_IN', 'CHECKED_OUT')
        group by rn.night`,
      this.prisma.compsetRate.findMany({ where: { compset: { propertyId, isActive: true }, stayDate: { gte: toDbDate(from), lte: toDbDate(to) } }, select: { compsetId: true, stayDate: true, rate: true } }),
      this.prisma.compsetProperty.findMany({ where: { propertyId, isActive: true }, select: { id: true, name: true } }),
    ]);
    const corridor = ariCorridor();
    const days = [];
    for (let d = from; d <= to; d = addDays(d, 1)) {
      const o = own.find((x) => fromDbDate(x.night) === d);
      const sold = Number(o?.sold ?? 0);
      const adr = sold ? (o!.rev + BigInt(sold >> 1)) / BigInt(sold) : null;
      const rates = comp.filter((x) => fromDbDate(x.stayDate) === d);
      const xs = rates.map((x) => x.rate);
      const ari = averageRateIndex(adr, xs);
      days.push({
        date: d, sold, occupancy: rooms ? Math.round((sold / rooms) * 1000) / 10 : 0, adr: adr?.toString() ?? null, revpar: rooms ? ((o?.rev ?? 0n) / BigInt(rooms)).toString() : '0',
        compsetAvg: xs.length ? (xs.reduce((a, b) => a + b, 0n) / BigInt(xs.length)).toString() : null,
        compsetMin: xs.length ? xs.reduce((a, b) => (b < a ? b : a)).toString() : null,
        compsetMax: xs.length ? xs.reduce((a, b) => (b > a ? b : a)).toString() : null,
        compsetCount: xs.length,
        rates: rates.map((x) => ({ compsetId: x.compsetId, rate: x.rate.toString() })),
        ari, status: ariStatus(ari, corridor),
      });
    }
    return { propertyId, from, to, rooms, corridor, compsets, days, outside: days.filter((d) => d.status === 'BELOW' || d.status === 'ABOVE').length };
  }
}

const RM = [Role.MANAGER];

@Controller()
export class CompsetController {
  constructor(private readonly svc: CompsetService) {}

  @Allow(RM, 'param:propertyId') @Perm('RM.COMPSET') @Get('properties/:propertyId/compset')
  list(@Param('propertyId') pid: string) {
    return this.svc.list(pid);
  }

  @Allow(RM, 'param:propertyId') @Perm('RM.COMPSET') @Post('properties/:propertyId/compset')
  create(@Param('propertyId') pid: string, @Body() dto: CompsetDto, @CurrentUser() u: AuthUser) {
    return this.svc.create(pid, dto, u);
  }

  @Allow(RM, 'param:propertyId') @Perm('RM.COMPSET') @Patch('properties/:propertyId/compset/:id')
  update(@Param('propertyId') pid: string, @Param('id', ParseUUIDPipe) id: string, @Body() dto: CompsetUpdateDto, @CurrentUser() u: AuthUser) {
    return this.svc.update(pid, id, dto, u);
  }

  @Allow(RM, 'param:propertyId') @Perm('RM.COMPSET') @Put('properties/:propertyId/compset/rates')
  rates(@Param('propertyId') pid: string, @Body() dto: CompsetRatesDto, @CurrentUser() u: AuthUser) {
    return this.svc.setRates(pid, dto, u);
  }

  @Allow(RM, 'param:propertyId') @Perm('RM.COMPSET') @Get('properties/:propertyId/compset/ari')
  ari(@Param('propertyId') pid: string, @Query() q: AriQuery) {
    return this.svc.ari(pid, q.from, q.to);
  }
}
