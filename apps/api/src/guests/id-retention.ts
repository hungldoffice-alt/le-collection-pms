import { runsBackground } from '../common/runtime-role';
import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { ReservationStatus } from '@lc/db';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';

const ENDED = [ReservationStatus.CHECKED_OUT, ReservationStatus.CANCELLED, ReservationStatus.NO_SHOW];
export const DEFAULT_ID_RETENTION_DAYS = 730;

/**
 * Phase 19: xoá số giấy tờ đã quá thời hạn lưu (Luật BVDLCN 2025: chỉ giữ dữ liệu cá nhân khi còn cần).
 * PMS không lưu ảnh CCCD / hộ chiếu (quét xong chỉ lấy chữ), nên "tài liệu" cần dọn là các trường giấy tờ:
 * số giấy tờ, loại, ngày sinh, địa chỉ thường trú, thị thực / nhập cảnh của khách và người ở cùng.
 * Giữ nguyên họ tên, quốc tịch, đặt phòng, folio, hoá đơn (sổ sách tài chính và lịch sử lưu trú không đổi).
 * Hoá đơn điện tử giữ số định danh người mua vì là chứng từ thuế phải lưu 10 năm.
 * Chỉ xoá khi mọi đặt phòng của khách đã kết thúc và ngày đi gần nhất trước mốc (hôm nay − số ngày lưu).
 */
@Injectable()
export class IdRetentionService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(IdRetentionService.name);
  private timer?: NodeJS.Timeout;
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  /** Chạy tự động mỗi ngày chỉ khi cấu hình ID_RETENTION_DAYS (thời hạn lưu do chủ đầu tư / pháp chế quyết định) */
  onModuleInit() {
    if (!runsBackground()) return; // Phase 52: bản sao chỉ phục vụ HTTP không chạy tác vụ nền
    const days = Number(process.env.ID_RETENTION_DAYS ?? 0);
    if (days > 0 && process.env.NODE_ENV !== 'test') this.timer = setInterval(() => void this.purge({ days, apply: true, actor: 'system:id-retention' }).catch((e) => this.log.error(e)), 24 * 3600_000);
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async purge(o: { days?: number; apply?: boolean; actor: string; now?: Date }) {
    const days = Math.max(180, o.days ?? (Number(process.env.ID_RETENTION_DAYS) || DEFAULT_ID_RETENTION_DAYS));
    const cutoff = new Date((o.now ?? new Date()).getTime() - days * 864e5);
    // Khách còn giữ giấy tờ, không còn đặt phòng nào đang chạy, và mọi đặt phòng đã đi trước mốc
    const guests = await this.prisma.guest.findMany({
      where: {
        anonymizedAt: null,
        OR: [{ idNumber: { not: null } }, { dateOfBirth: { not: null } }, { address: { not: null } }],
        reservations: { none: { OR: [{ status: { notIn: ENDED } }, { checkOut: { gte: cutoff } }] } },
        createdAt: { lt: cutoff },
      },
      select: { id: true },
    });
    const occupants = await this.prisma.stayOccupant.findMany({
      where: { anonymizedAt: null, OR: [{ idNumber: { not: null } }, { dateOfBirth: { not: null } }, { address: { not: null } }, { visaType: { not: null } }], reservation: { status: { in: ENDED }, checkOut: { lt: cutoff } } },
      select: { id: true },
    });
    const result = { days, cutoff: cutoff.toISOString().slice(0, 10), guests: guests.length, occupants: occupants.length, applied: !!o.apply };
    if (!o.apply || (!guests.length && !occupants.length)) return result;
    await this.prisma.$transaction(async (tx) => {
      await tx.guest.updateMany({ where: { id: { in: guests.map((g) => g.id) } }, data: { idNumber: null, idType: null, dateOfBirth: null, address: null, idPurgedAt: new Date() } });
      await tx.stayOccupant.updateMany({ where: { id: { in: occupants.map((x) => x.id) } }, data: { idNumber: null, idType: null, dateOfBirth: null, address: null, visaType: null, entryDate: null, entryPort: null, idPurgedAt: new Date() } });
      await this.audit.log(tx, { actor: o.actor, action: 'privacy.id_purge', entity: 'guest', after: result, sensitive: true });
    });
    return result;
  }
}
