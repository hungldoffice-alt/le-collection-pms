import { BadRequestException, ConflictException, Injectable, NotFoundException, Optional } from '@nestjs/common';
import { ReservationStatus, StayIncidentStatus } from '@lc/db';
import type { AuthUser } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService, type Tx } from '../prisma/prisma.service';
import { RealtimeGateway } from '../realtime/realtime.gateway';
import type { IncidentDto, IncidentUpdateDto } from './dto';

const OPEN = [StayIncidentStatus.OPEN, StayIncidentStatus.IN_PROGRESS];

/** Phase 30: sự cố trong kỳ ở. Mở → đang xử lý → đã xử lý (ghi cách bù đắp). Còn sự cố mở thì trả phòng phải xác nhận. */
@Injectable()
export class IncidentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    @Optional() private readonly rt?: RealtimeGateway,
  ) {}

  list(reservationId: string) {
    return this.prisma.stayIncident.findMany({ where: { reservationId }, orderBy: { createdAt: 'asc' } });
  }

  async open(propertyId: string) {
    const rows = await this.prisma.stayIncident.findMany({ where: { propertyId, status: { in: OPEN } }, orderBy: { createdAt: 'asc' }, take: 300 });
    const res = await this.prisma.reservation.findMany({ where: { id: { in: [...new Set(rows.map((r) => r.reservationId))] } }, select: { id: true, code: true, status: true, checkOut: true, guest: { select: { fullName: true } } } });
    const byId = new Map(res.map((r) => [r.id, r]));
    return rows.map((r) => ({ ...r, reservation: byId.get(r.reservationId) ?? null }));
  }

  async create(reservationId: string, dto: IncidentDto, u: AuthUser) {
    const res = await this.prisma.reservation.findUnique({ where: { id: reservationId }, select: { id: true, code: true, propertyId: true, status: true, rooms: { select: { room: { select: { number: true } } } } } });
    if (!res) throw new NotFoundException('Không có đặt phòng');
    if (res.status !== ReservationStatus.CHECKED_IN && res.status !== ReservationStatus.CONFIRMED) throw new ConflictException('Chỉ ghi sự cố cho khách đang ở hoặc sắp đến');
    const roomNumber = dto.roomNumber ?? (res.rooms.length === 1 ? res.rooms[0].room.number : null);
    if (dto.roomNumber && !res.rooms.some((r) => r.room.number === dto.roomNumber)) throw new BadRequestException('Phòng không thuộc đặt phòng này');
    const out = await this.prisma.$transaction(async (tx) => {
      const i = await tx.stayIncident.create({ data: { propertyId: res.propertyId, reservationId, roomNumber, category: dto.category, severity: dto.severity ?? 'MEDIUM', description: dto.description.trim(), reportedBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: res.propertyId, action: 'incident.create', entity: 'stay_incident', entityId: i.id, after: { reservation: res.code, category: i.category, severity: i.severity } });
      return i;
    });
    this.rt?.emit([`property:${res.propertyId}`], 'guest.alert', { kind: 'incident', id: out.id, severity: out.severity, reservationCode: res.code, room: roomNumber });
    return out;
  }

  async update(id: string, dto: IncidentUpdateDto, u: AuthUser) {
    const i = await this.prisma.stayIncident.findUnique({ where: { id } });
    if (!i) throw new NotFoundException('Không có sự cố');
    const note = dto.recoveryNote?.trim() || i.recoveryNote;
    if (dto.status === 'RESOLVED' && (note ?? '').length < 10) throw new BadRequestException('Đóng sự cố cần ghi cách đã xử lý / bù đắp cho khách (ít nhất 10 ký tự)');
    return this.prisma.$transaction(async (tx) => {
      const out = await tx.stayIncident.update({
        where: { id },
        data: {
          status: dto.status, recoveryNote: note ?? null, compensation: dto.compensation !== undefined ? BigInt(dto.compensation) : undefined,
          resolvedAt: dto.status === 'RESOLVED' ? new Date() : null, resolvedBy: dto.status === 'RESOLVED' ? u.username : null,
        },
      });
      await this.audit.log(tx, { actor: u.username, propertyId: i.propertyId, action: 'incident.update', entity: 'stay_incident', entityId: id, before: { status: i.status }, after: { status: out.status, compensation: out.compensation, recoveryNote: out.recoveryNote } });
      return out;
    });
  }

  /** Sự cố chưa xử lý của một đặt phòng (dùng khi trả phòng) */
  openFor(tx: Tx, reservationId: string) {
    return tx.stayIncident.findMany({ where: { reservationId, status: { in: OPEN } }, select: { id: true, category: true, description: true, roomNumber: true } });
  }
}
