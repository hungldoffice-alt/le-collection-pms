import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { Prisma } from '@lc/db';
import { fromDbDate } from '@lc/shared';
import { AuditService } from '../common/audit.service';
import { runsBackground } from '../common/runtime-role';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Phase 74: job nhả allotment hằng ngày.
 * Bảng allotment vẫn tính "đã nhả" động theo ngày kinh doanh (allotmentCells); job này ghi lại mốc nhả (released_at, released_rooms)
 * để kinh doanh và đối tác xem được đã nhả gì, khi nào, và chạy audit allotment.release. Đồng thời tắt hợp đồng đã hết hạn
 * (đêm áp dụng cuối < ngày kinh doanh), audit sales.contract.expire. Chạy lại nhiều lần không ghi trùng.
 */
@Injectable()
export class AllotmentReleaseService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger('AllotmentRelease');
  private timer?: NodeJS.Timeout;

  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  onModuleInit() {
    if (!runsBackground() || process.env.NODE_ENV === 'test') return;
    const every = Number(process.env.ALLOTMENT_RELEASE_INTERVAL_MS ?? 3_600_000);
    if (every > 0) {
      this.timer = setInterval(() => void this.run(undefined, 'system').catch((e) => this.log.error(e)), every);
      this.timer.unref();
    }
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async run(propertyId: string | undefined, actor: string) {
    return this.prisma.$transaction(async (tx) => {
      const released = await tx.$queryRaw<{ id: string; property_id: string; contract_code: string; room_type_id: string; night: Date; released_rooms: number }[]>`
        WITH cand AS (
          SELECT a.id, c.property_id, c.code AS contract_code, a.room_type_id, a.night,
                 GREATEST(a.rooms - (SELECT count(*) FROM room_nights rn
                    JOIN reservation_rooms rr ON rr.id = rn.reservation_room_id
                    JOIN reservations r ON r.id = rr.reservation_id
                    JOIN rooms ro ON ro.id = rn.room_id
                   WHERE r.contract_id = a.contract_id AND ro.room_type_id = a.room_type_id AND rn.night = a.night AND rn.kind = 'OCCUPIED')::int, 0) AS free
            FROM allotments a
            JOIN sales_contracts c ON c.id = a.contract_id
            JOIN properties p ON p.id = c.property_id
           WHERE c.allotment_kind <> 'HARD' AND c.is_active AND a.released_at IS NULL
             AND p.business_date + c.cutoff_days > a.night AND a.night >= p.business_date
             ${propertyId ? Prisma.sql`AND c.property_id = ${propertyId}` : Prisma.empty}
           FOR UPDATE OF a)
        UPDATE allotments a SET released_at = now(), released_rooms = cand.free
          FROM cand WHERE a.id = cand.id
        RETURNING a.id, cand.property_id, cand.contract_code, a.room_type_id, a.night, a.released_rooms`;
      const byProp = new Map<string, { contracts: Set<string>; cells: number; rooms: number }>();
      for (const r of released) {
        const e = byProp.get(r.property_id) ?? { contracts: new Set(), cells: 0, rooms: 0 };
        e.contracts.add(r.contract_code);
        e.cells += 1;
        e.rooms += r.released_rooms;
        byProp.set(r.property_id, e);
      }
      for (const [pid, e] of byProp) await this.audit.log(tx, { actor, propertyId: pid, action: 'allotment.release', entity: 'allotment', entityId: pid, after: { contracts: [...e.contracts], cells: e.cells, rooms: e.rooms } });

      const expired = await tx.$queryRaw<{ id: string; code: string; property_id: string; valid_to: Date }[]>`
        UPDATE sales_contracts c SET is_active = false
          FROM properties p
         WHERE p.id = c.property_id AND c.is_active AND c.valid_to < p.business_date
           ${propertyId ? Prisma.sql`AND c.property_id = ${propertyId}` : Prisma.empty}
        RETURNING c.id, c.code, c.property_id, c.valid_to`;
      for (const c of expired) await this.audit.log(tx, { actor, propertyId: c.property_id, action: 'sales.contract.expire', entity: 'sales_contract', entityId: c.id, after: { code: c.code, validTo: fromDbDate(c.valid_to) } });
      return { releasedCells: released.length, releasedRooms: released.reduce((a, r) => a + r.released_rooms, 0), expiredContracts: expired.map((c) => c.code) };
    });
  }
}
