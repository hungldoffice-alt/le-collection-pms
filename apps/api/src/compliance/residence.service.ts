import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Gender, IdDocType, ReservationStatus, StayOccupant } from '@lc/db';
import { RESIDENCE_STATUS_LABEL, fromDbDate, isMaskedIdNumber, maskIdNumber, residenceStatus, toDbDate } from '@lc/shared';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { OccupantInput, SetOccupantsDto } from './dto';

type OccupantRow = StayOccupant & { room: { number: string } | null };

const GENDER_VI: Record<Gender, string> = { MALE: 'Nam', FEMALE: 'Nữ', OTHER: 'Khác' };
const ID_VI: Record<IdDocType, string> = { CCCD: 'CCCD/Định danh', PASSPORT: 'Hộ chiếu', OTHER: 'Giấy tờ khác' };
const dmy = (d: Date | null | undefined) => (d ? fromDbDate(d).split('-').reverse().join('/') : '');
const day = (s?: string) => (s ? toDbDate(s) : null);

/** Khách Việt Nam khai báo lưu trú; khách nước ngoài khai báo tạm trú (mẫu NA17). */
export const occupantKind = (o: { nationality: string }) => (o.nationality === 'VN' ? 'VN' : 'FOREIGN');

/** Các trường còn thiếu để khai báo được. Trả về tên trường bằng tiếng Việt để hiện cho lễ tân. */
export function missingFields(o: Pick<StayOccupant, 'fullName' | 'gender' | 'dateOfBirth' | 'nationality' | 'idType' | 'idNumber' | 'entryDate'>): string[] {
  const miss: string[] = [];
  if (!o.gender) miss.push('giới tính');
  if (!o.dateOfBirth) miss.push('ngày sinh');
  if (!o.idType || !o.idNumber) miss.push(o.nationality === 'VN' ? 'số CCCD/giấy tờ' : 'số hộ chiếu');
  if (o.nationality !== 'VN') {
    if (o.idType && o.idType !== IdDocType.PASSPORT) miss.push('khách nước ngoài cần hộ chiếu');
    if (!o.entryDate) miss.push('ngày nhập cảnh');
  }
  return miss;
}

/** Dấu vân tay nội dung khai báo: đổi bất kỳ trường nào thì phải khai báo lại. */
const fingerprint = (o: { roomId?: string | null; fullName: string; gender?: Gender | null; dateOfBirth?: Date | null; nationality: string; idType?: IdDocType | null; idNumber?: string | null; address?: string | null; visaType?: string | null; entryDate?: Date | null; entryPort?: string | null }) =>
  JSON.stringify([o.roomId ?? null, o.fullName, o.gender ?? null, o.dateOfBirth ? fromDbDate(o.dateOfBirth) : null, o.nationality, o.idType ?? null, o.idNumber ?? null, o.address ?? null, o.visaType ?? null, o.entryDate ? fromDbDate(o.entryDate) : null, o.entryPort ?? null]);

/**
 * Khai báo lưu trú: lễ tân nhập giấy tờ của từng người ở thực tế, PMS lập danh sách theo ngày để khai báo trên cổng của Bộ Công an
 * (khách Việt Nam: thông báo lưu trú; khách nước ngoài: khai báo tạm trú mẫu NA17), rồi đánh dấu đã khai báo.
 * Nhận phòng không bị chặn khi thiếu giấy tờ, nhưng danh sách sẽ báo đỏ cho tới khi khai báo xong.
 */
/** Chuẩn hoá một người ở (dùng chung cho lễ tân nhập và khách tự khai qua liên kết nhận phòng trước, Phase 167) */
export function normalizeOccupant(o: OccupantInput, i: number, roomIds: Set<string>, onlyRoom: string | null) {
  const roomId = o.roomId ?? onlyRoom;
  if (roomId && !roomIds.has(roomId)) throw new BadRequestException(`Người thứ ${i + 1}: phòng không thuộc đặt phòng này`);
  const idNumber = o.idNumber?.replace(/\s+/g, '').toUpperCase() || null;
  const idType = o.idType ?? (idNumber ? (o.nationality === 'VN' ? IdDocType.CCCD : IdDocType.PASSPORT) : null);
  if (idType === IdDocType.CCCD && idNumber && !/^\d{12}$/.test(idNumber)) throw new BadRequestException(`Người thứ ${i + 1}: số CCCD/định danh phải đủ 12 chữ số`);
  if (idType === IdDocType.PASSPORT && idNumber && !/^[A-Z0-9]{5,20}$/.test(idNumber)) throw new BadRequestException(`Người thứ ${i + 1}: số hộ chiếu không hợp lệ`);
  const dob = day(o.dateOfBirth);
  if (dob && (dob > new Date() || dob < new Date('1900-01-01'))) throw new BadRequestException(`Người thứ ${i + 1}: ngày sinh không hợp lệ`);
  const foreign = o.nationality !== 'VN';
  return {
    roomId,
    isPrimary: !!o.isPrimary,
    fullName: o.fullName.trim().replace(/\s+/g, ' '),
    gender: o.gender ?? null,
    dateOfBirth: dob,
    nationality: o.nationality,
    idType,
    idNumber,
    address: foreign ? null : o.address?.trim() || null,
    visaType: foreign ? o.visaType?.trim() || null : null,
    entryDate: foreign ? day(o.entryDate) : null,
    entryPort: foreign ? o.entryPort?.trim() || null : null,
  };
}

@Injectable()
export class ResidenceService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  async propertyOf(reservationId: string): Promise<string> {
    const r = await this.prisma.reservation.findUnique({ where: { id: reservationId }, select: { propertyId: true } });
    if (!r) throw new NotFoundException('Không có đặt phòng');
    return r.propertyId;
  }

  /** full = có quyền FO.RESIDENCE tại cơ sở: thấy số giấy tờ đầy đủ; không có thì chỉ 4 ký tự cuối */
  async occupants(reservationId: string, full = true) {
    const res = await this.prisma.reservation.findUnique({
      where: { id: reservationId },
      include: { guest: true, rooms: { include: { room: { select: { id: true, number: true } } } }, occupants: { include: { room: { select: { number: true } } }, orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] } },
    });
    if (!res) throw new NotFoundException('Không có đặt phòng');
    const g = res.guest;
    return {
      reservation: { id: res.id, code: res.code, propertyId: res.propertyId, status: res.status, checkIn: fromDbDate(res.checkIn), checkOut: fromDbDate(res.checkOut), adults: res.adults, children: res.children },
      rooms: res.rooms.map((r) => r.room),
      occupants: res.occupants.map((o) => this.view(o, full)),
      // Gợi ý điền sẵn khách chính từ hồ sơ khách khi chưa nhập ai
      suggested:
        res.occupants.length === 0 && !g.anonymizedAt
          ? [{ isPrimary: true, roomId: res.rooms[0]?.roomId ?? null, fullName: g.fullName, gender: g.gender, dateOfBirth: g.dateOfBirth ? fromDbDate(g.dateOfBirth) : null, nationality: /^[A-Z]{2}$/.test(g.nationality ?? '') ? g.nationality : 'VN', idType: g.idType, idNumber: full ? g.idNumber : maskIdNumber(g.idNumber), address: g.address }]
          : [],
    };
  }

  /** Ghi lại toàn bộ danh sách người ở. Người nào không đổi gì giữ nguyên trạng thái đã khai báo. */
  async setOccupants(reservationId: string, dto: SetOccupantsDto, actor?: string, full = true) {
    return this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM reservations WHERE id = ${reservationId}::uuid FOR UPDATE`;
      const res = await tx.reservation.findUnique({ where: { id: reservationId }, include: { guest: true, rooms: true, occupants: true } });
      if (!res) throw new NotFoundException('Không có đặt phòng');
      if (res.guest.anonymizedAt) throw new ConflictException('Khách đã được ẩn danh theo yêu cầu, không nhập lại dữ liệu cá nhân được');
      if (res.status === ReservationStatus.CANCELLED || res.status === ReservationStatus.NO_SHOW) throw new ConflictException(`Đặt phòng đã ${res.status === ReservationStatus.CANCELLED ? 'huỷ' : 'no-show'}`);
      const roomIds = new Set(res.rooms.map((r) => r.roomId));
      // Người không có quyền khai báo chỉ thấy số đã che: số gửi lên còn dấu che thì lấy lại số thật của đúng người đó
      const known = [...res.occupants.map((o) => ({ fullName: o.fullName, idNumber: o.idNumber })), { fullName: res.guest.fullName, idNumber: res.guest.idNumber }];
      for (const [i, o] of dto.occupants.entries()) {
        if (!isMaskedIdNumber(o.idNumber)) continue;
        const m = known.filter((k) => k.idNumber && maskIdNumber(k.idNumber) === o.idNumber);
        const pick = m.find((k) => k.fullName === o.fullName) ?? (m.length === 1 ? m[0] : undefined);
        if (!pick) throw new BadRequestException(`Người thứ ${i + 1}: số giấy tờ đang bị che, nhập lại số đầy đủ hoặc quét giấy tờ`);
        o.idNumber = pick.idNumber!;
      }
      const list = dto.occupants.map((o, i) => normalizeOccupant(o, i, roomIds, res.rooms.length === 1 ? res.rooms[0].roomId : null));
      const primaries = list.filter((o) => o.isPrimary).length;
      if (primaries > 1) throw new BadRequestException('Chỉ một người là khách chính');
      if (primaries === 0 && list.length > 0) list[0].isPrimary = true;
      const dup = list.map((o) => o.idNumber).filter((v, i, a) => v && a.indexOf(v) !== i);
      if (dup.length) throw new BadRequestException(`Số giấy tờ ${dup[0]} bị nhập trùng`);

      // Giữ trạng thái đã khai báo / đã xuất file cho người không đổi thông tin
      const declared = new Map(res.occupants.filter((o) => o.declaredAt || o.exportedAt).map((o) => [fingerprint(o), o]));
      await tx.stayOccupant.deleteMany({ where: { reservationId } });
      let kept = 0;
      for (const o of list) {
        const prev = declared.get(fingerprint(o));
        if (prev) {
          declared.delete(fingerprint(o));
          kept++;
        }
        await tx.stayOccupant.create({ data: { ...o, reservationId, declaredAt: prev?.declaredAt ?? null, declaredBy: prev?.declaredBy ?? null, exportedAt: prev?.exportedAt ?? null, exportedBy: prev?.exportedBy ?? null } });
      }
      // Khách chính: bổ sung giấy tờ vào hồ sơ khách để lần sau điền sẵn
      const p = list.find((o) => o.isPrimary);
      if (p) await tx.guest.update({ where: { id: res.guestId }, data: { gender: p.gender, dateOfBirth: p.dateOfBirth, nationality: p.nationality, idType: p.idType, idNumber: p.idNumber, address: p.address } });
      await this.audit.log(tx, {
        actor,
        propertyId: res.propertyId,
        action: 'residence.occupants.set',
        entity: 'reservation',
        entityId: reservationId,
        before: { count: res.occupants.length },
        after: { count: list.length, nationalities: [...new Set(list.map((o) => o.nationality))], keptDeclared: kept },
        sensitive: true,
      });
      const out = await tx.stayOccupant.findMany({ where: { reservationId }, include: { room: { select: { number: true } } }, orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] });
      return out.map((o) => this.view(o, full));
    });
  }

  /** Danh sách lưu trú của cơ sở trong một ngày: mọi đặt phòng đã nhận phòng có đêm đó. */
  async report(propertyId: string, date: string, full = true) {
    const d = toDbDate(date);
    const rows = await this.prisma.reservation.findMany({
      where: { propertyId, status: { in: [ReservationStatus.CHECKED_IN, ReservationStatus.CHECKED_OUT] }, checkIn: { lte: d }, checkOut: { gt: d } },
      include: { guest: { select: { fullName: true, anonymizedAt: true } }, rooms: { include: { room: { select: { number: true } } } }, occupants: { include: { room: { select: { number: true } } }, orderBy: [{ isPrimary: 'desc' }, { createdAt: 'asc' }] } },
      orderBy: [{ checkIn: 'asc' }, { code: 'asc' }],
    });
    const stays = rows.map((r) => {
      const occ = r.occupants.map((o) => this.view(o, full));
      return {
        id: r.id,
        code: r.code,
        guest: r.guest.fullName,
        status: r.status,
        checkIn: fromDbDate(r.checkIn),
        checkOut: fromDbDate(r.checkOut),
        rooms: r.rooms.map((x) => x.room.number),
        headcount: r.adults + r.children,
        occupants: occ,
        // thiếu người: số người đã nhập ít hơn số khách trên đặt phòng
        short: Math.max(0, r.adults + r.children - occ.length),
      };
    });
    const all = stays.flatMap((s) => s.occupants);
    return {
      propertyId,
      date,
      stays,
      summary: {
        stays: stays.length,
        people: all.length,
        declared: all.filter((o) => o.declaredAt).length,
        exported: all.filter((o) => o.status === 'EXPORTED').length,
        ready: all.filter((o) => !o.declaredAt && o.missing.length === 0).length,
        incomplete: all.filter((o) => o.missing.length > 0).length + stays.reduce((a, s) => a + s.short, 0),
        foreign: all.filter((o) => o.kind === 'FOREIGN').length,
      },
    };
  }

  /**
   * Phase 105: khách đang ở (đã nhận phòng, có đêm hôm nay) chưa khai báo trên cổng trước nửa đêm:
   * từng người chưa khai (kể cả đã xuất file mà chưa đánh dấu), người còn thiếu thông tin, và đặt phòng nhập thiếu người.
   * Không trả số giấy tờ: danh sách này dùng cho cảnh báo.
   */
  async pending(propertyId: string, date: string) {
    const d = toDbDate(date);
    const rows = await this.prisma.reservation.findMany({
      where: { propertyId, status: ReservationStatus.CHECKED_IN, checkIn: { lte: d }, checkOut: { gt: d } },
      select: { id: true, code: true, adults: true, children: true, guest: { select: { fullName: true } }, rooms: { select: { room: { select: { number: true } } } }, occupants: { where: { leftAt: null } } },
      orderBy: { code: 'asc' },
    });
    const items = rows
      .map((r) => {
        const open = r.occupants.filter((o) => !o.declaredAt && !o.anonymizedAt);
        return {
          reservationId: r.id,
          code: r.code,
          guest: r.guest.fullName,
          rooms: r.rooms.map((x) => x.room.number),
          pending: open.filter((o) => !o.exportedAt).length,
          exported: open.filter((o) => o.exportedAt).length,
          incomplete: open.filter((o) => missingFields(o).length > 0).length,
          notEntered: Math.max(0, r.adults + r.children - r.occupants.length),
        };
      })
      .filter((x) => x.pending + x.exported + x.notEntered > 0);
    return {
      propertyId,
      date,
      items,
      total: items.reduce((a, x) => a + x.pending + x.exported + x.notEntered, 0),
      byStatus: { PENDING: items.reduce((a, x) => a + x.pending, 0), EXPORTED: items.reduce((a, x) => a + x.exported, 0), NOT_ENTERED: items.reduce((a, x) => a + x.notEntered, 0) },
    };
  }

  /** File danh sách để khai báo (CSV, mở được bằng Excel). Chỉ gồm người đủ thông tin; số người thiếu báo trong header X-Skipped. */
  async csv(propertyId: string, date: string, kind: 'VN' | 'FOREIGN', pendingOnly: boolean, actor?: string) {
    const prop = await this.prisma.property.findUnique({ where: { id: propertyId } });
    if (!prop) throw new NotFoundException('Không có cơ sở');
    const rep = await this.report(propertyId, date);
    const people = rep.stays.flatMap((s) => s.occupants.map((o) => ({ s, o }))).filter(({ o }) => o.kind === kind && (!pendingOnly || !o.declaredAt));
    const ok = people.filter(({ o }) => o.missing.length === 0);
    const reason = 'Du lịch';
    const rows =
      kind === 'VN'
        ? [
            ['STT', 'Họ và tên', 'Ngày sinh', 'Giới tính', 'Loại giấy tờ', 'Số giấy tờ', 'Quốc tịch', 'Nơi thường trú', 'Số phòng', 'Lưu trú từ ngày', 'Đến ngày', 'Lý do lưu trú', 'Mã đặt phòng'],
            ...ok.map(({ s, o }, i) => [i + 1, o.fullName, o.dateOfBirth, o.gender, o.idTypeLabel, o.idNumber, 'Việt Nam', o.address ?? '', o.room ?? s.rooms.join(' '), dmy(toDbDate(s.checkIn)), dmy(toDbDate(s.checkOut)), reason, s.code]),
          ]
        : [
            ['STT', 'Họ và tên', 'Giới tính', 'Ngày sinh', 'Quốc tịch', 'Số hộ chiếu', 'Loại thị thực', 'Ngày nhập cảnh', 'Cửa khẩu nhập cảnh', 'Mục đích nhập cảnh', 'Tạm trú từ ngày', 'Đến ngày', 'Số phòng', 'Mã đặt phòng'],
            ...ok.map(({ s, o }, i) => [i + 1, o.fullName, o.gender, o.dateOfBirth, o.nationality, o.idNumber, o.visaType ?? '', o.entryDate, o.entryPort ?? '', reason, dmy(toDbDate(s.checkIn)), dmy(toDbDate(s.checkOut)), o.room ?? s.rooms.join(' '), s.code]),
          ];
    const esc = (v: unknown) => {
      const s = String(v ?? '');
      return /[",\n;]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
    };
    await this.prisma.$transaction(async (tx) => {
      // Phase 105: người có trong file chuyển sang "đã xuất file" (chờ khai trên cổng)
      const ids = ok.filter(({ o }) => !o.declaredAt && o.status === 'PENDING').map(({ o }) => o.id);
      if (ids.length) await tx.stayOccupant.updateMany({ where: { id: { in: ids }, exportedAt: null, declaredAt: null }, data: { exportedAt: new Date(), exportedBy: actor ?? null } });
      await this.audit.log(tx, { actor, propertyId, action: 'residence.export', entity: 'property', entityId: propertyId, after: { date, kind, rows: ok.length, skipped: people.length - ok.length, markedExported: ids.length }, sensitive: true });
    });
    return {
      filename: `${kind === 'VN' ? 'LUU_TRU' : 'NA17'}_${propertyId}_${date}.csv`,
      body: '﻿' + rows.map((r) => r.map(esc).join(',')).join('\r\n') + '\r\n',
      skipped: people.length - ok.length,
    };
  }

  /** Đánh dấu đã khai báo trên cổng công an. Người thiếu thông tin không đánh dấu được. */
  async declare(propertyId: string, occupantIds: string[], actor?: string) {
    return this.prisma.$transaction(async (tx) => {
      const list = await tx.stayOccupant.findMany({ where: { id: { in: occupantIds } }, include: { reservation: { select: { propertyId: true, status: true } } } });
      if (list.length !== new Set(occupantIds).size || list.some((o) => o.reservation.propertyId !== propertyId)) throw new NotFoundException('Có người không thuộc cơ sở này');
      const bad = list.filter((o) => missingFields(o).length > 0);
      if (bad.length) throw new ConflictException(`${bad.length} người còn thiếu thông tin (${bad.map((o) => o.fullName).join(', ')})`);
      const now = new Date();
      const n = await tx.stayOccupant.updateMany({ where: { id: { in: occupantIds }, declaredAt: null }, data: { declaredAt: now, declaredBy: actor ?? null } });
      await this.audit.log(tx, { actor, propertyId, action: 'residence.declare', entity: 'property', entityId: propertyId, after: { marked: n.count }, sensitive: true });
      return { marked: n.count, declaredAt: now };
    });
  }

  private view(o: OccupantRow, full = true) {
    return {
      id: o.id,
      isPrimary: o.isPrimary,
      roomId: o.roomId,
      room: o.room?.number ?? null,
      kind: occupantKind(o),
      fullName: o.fullName,
      gender: o.gender ? GENDER_VI[o.gender] : null,
      genderCode: o.gender,
      dateOfBirth: dmy(o.dateOfBirth),
      dateOfBirthIso: o.dateOfBirth ? fromDbDate(o.dateOfBirth) : null,
      nationality: o.nationality,
      idType: o.idType,
      idTypeLabel: o.idType ? ID_VI[o.idType] : null,
      idNumber: full ? o.idNumber : maskIdNumber(o.idNumber),
      idMasked: !full && !!o.idNumber,
      address: o.address,
      visaType: o.visaType,
      entryDate: dmy(o.entryDate),
      entryDateIso: o.entryDate ? fromDbDate(o.entryDate) : null,
      entryPort: o.entryPort,
      declaredAt: o.declaredAt,
      declaredBy: o.declaredBy,
      exportedAt: o.exportedAt,
      status: residenceStatus(o),
      statusLabel: RESIDENCE_STATUS_LABEL[residenceStatus(o)],
      missing: o.anonymizedAt ? [] : missingFields(o),
      anonymized: !!o.anonymizedAt,
    };
  }
}
