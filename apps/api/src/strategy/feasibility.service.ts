import { Injectable } from '@nestjs/common';
import { addDays, fromDbDate, sensitivityMatrix, simulateFeasibility, toDbDate, type FeasibilityInput, type IsoDate } from '@lc/shared';
import type { AuthUser } from '../auth/auth.types';
import { SELLABLE_ROOM } from '../common/sellable';
import { PrismaService } from '../prisma/prisma.service';
import type { FeasibilityDto } from './dto';

type Bench = { propertyId: string; name: string; rooms: number; occupancy: number | null; adr: number | null; otherRevenuePct: number | null; directCostPct: number | null; fixedPerRoomMonth: number | null; utilityPerOccRoom: number | null };

/**
 * Phase 77: số liệu chuẩn của chuỗi (12 tháng tới ngày kinh doanh) và mô phỏng khả thi cơ sở mới.
 * Chỉ đọc: không lưu kịch bản, không ghi sổ. Thông số bỏ trống lấy bình quân có trọng số theo số phòng của các cơ sở có dữ liệu.
 */
@Injectable()
export class FeasibilityService {
  constructor(private readonly prisma: PrismaService) {}

  private visible(u: AuthUser): string[] | null {
    return u.roles.some((r) => r.propertyId === null) ? null : [...new Set(u.roles.map((r) => r.propertyId!).filter(Boolean))];
  }

  async benchmarks(u: AuthUser) {
    const only = this.visible(u);
    const props = await this.prisma.property.findMany({ where: { status: 'ACTIVE', ...(only ? { id: { in: only } } : {}) }, select: { id: true, name: true, businessDate: true } });
    const out: Bench[] = [];
    for (const p of props) {
      const to = fromDbDate(p.businessDate);
      const from = addDays(to, -365) as IsoDate;
      const [rooms, [occ], [gl], util] = await Promise.all([
        this.prisma.room.count({ where: { ...SELLABLE_ROOM, propertyId: p.id } }),
        this.prisma.$queryRaw<{ n: number }[]>`SELECT count(*)::int AS n FROM room_nights rn JOIN rooms ro ON ro.id = rn.room_id JOIN room_types rt ON rt.id = ro.room_type_id
          WHERE rn.property_id = ${p.id} AND rn.kind = 'OCCUPIED' AND rt.is_sellable AND ro.kind <> 'WHOLE_VILLA' AND rn.night >= ${toDbDate(from)}::date AND rn.night < ${toDbDate(to)}::date`,
        this.prisma.$queryRaw<{ room: bigint | null; net: bigint | null; direct: bigint | null; fixed: bigint | null }[]>`
          SELECT sum(CASE WHEN (l.account_code LIKE '511%' OR l.account_code LIKE '521%') AND l.usali_dept = 'ROOMS' THEN l.credit - l.debit ELSE 0 END)::bigint AS room,
                 sum(CASE WHEN l.account_code LIKE '511%' OR l.account_code LIKE '521%' THEN l.credit - l.debit ELSE 0 END)::bigint AS net,
                 sum(CASE WHEN l.account_code LIKE '632%' THEN l.debit - l.credit ELSE 0 END)::bigint AS direct,
                 sum(CASE WHEN l.account_code LIKE '641%' OR l.account_code LIKE '642%' THEN l.debit - l.credit ELSE 0 END)::bigint AS fixed
            FROM gl_lines l JOIN gl_entries e ON e.id = l.entry_id
           WHERE l.property_id = ${p.id} AND l.posting_date >= ${toDbDate(from)}::date AND l.posting_date < ${toDbDate(to)}::date
             AND e.source NOT IN ('CLOSING', 'INTERCOMPANY') AND NOT EXISTS (SELECT 1 FROM gl_entries o WHERE o.id = e.reversal_of_id AND o.source = 'INTERCOMPANY')`,
        this.prisma.utilityReading.aggregate({ where: { propertyId: p.id, readingDate: { gte: toDbDate(from), lt: toDbDate(to) } }, _sum: { amount: true } }),
      ]);
      const occN = occ?.n ?? 0;
      const room = Number(gl?.room ?? 0n), net = Number(gl?.net ?? 0n);
      out.push({
        propertyId: p.id, name: p.name, rooms,
        occupancy: rooms ? Math.round((occN / (rooms * 365)) * 10000) / 10000 : null,
        adr: occN && room > 0 ? Math.round(room / occN) : null,
        otherRevenuePct: room > 0 ? Math.round(((net - room) / room) * 10000) / 10000 : null,
        directCostPct: net > 0 ? Math.round((Number(gl?.direct ?? 0n) / net) * 10000) / 10000 : null,
        fixedPerRoomMonth: rooms && gl?.fixed ? Math.round(Number(gl.fixed) / rooms / 12) : null,
        utilityPerOccRoom: occN && util._sum.amount ? Math.round(Number(util._sum.amount) / occN) : null,
      });
    }
    return { properties: out, chain: this.chainAverage(out) };
  }

  private chainAverage(b: Bench[]) {
    const avg = (k: keyof Bench) => {
      const xs = b.filter((x) => typeof x[k] === 'number' && x.rooms > 0);
      const w = xs.reduce((a, x) => a + x.rooms, 0);
      return w ? Math.round((xs.reduce((a, x) => a + (x[k] as number) * x.rooms, 0) / w) * 10000) / 10000 : null;
    };
    // Tiền là số nguyên VND: trung bình có trọng số của ADR, định phí phải làm tròn (trang web định dạng bằng BigInt, số lẻ làm trang lỗi 500)
    const vnd = (k: keyof Bench) => { const v = avg(k); return v === null ? null : Math.round(v); };
    return { occupancy: avg('occupancy'), adr: vnd('adr'), otherRevenuePct: avg('otherRevenuePct'), directCostPct: avg('directCostPct'), fixedPerRoomMonth: vnd('fixedPerRoomMonth') };
  }

  async simulate(dto: FeasibilityDto, u: AuthUser) {
    const { chain } = await this.benchmarks(u);
    const used: Record<string, 'input' | 'chain' | 'default'> = {};
    const pick = <T>(k: string, v: T | undefined, bench: T | null | undefined, dflt: T): T => {
      if (v !== undefined) { used[k] = 'input'; return v; }
      if (bench !== null && bench !== undefined) { used[k] = 'chain'; return bench; }
      used[k] = 'default';
      return dflt;
    };
    const adr = pick('adr', dto.adr === undefined ? undefined : Number(dto.adr), chain.adr, 1_500_000);
    const fixedPerRoom = chain.fixedPerRoomMonth;
    const input: FeasibilityInput = {
      rooms: dto.rooms,
      adr,
      occupancy: pick('occupancy', dto.occupancy, chain.occupancy, 0.65),
      rampMonths: pick('rampMonths', dto.rampMonths, null, 6),
      otherRevenuePct: pick('otherRevenuePct', dto.otherRevenuePct, chain.otherRevenuePct !== null ? Math.max(0, chain.otherRevenuePct) : null, 0.2),
      directCostPct: pick('directCostPct', dto.directCostPct, chain.directCostPct, 0.3),
      commissionPct: pick('commissionPct', dto.commissionPct, null, 0.15),
      fixedMonthly: pick('fixedMonthly', dto.fixedMonthly === undefined ? undefined : Number(dto.fixedMonthly), fixedPerRoom !== null ? Math.round(fixedPerRoom * dto.rooms) : null, 8_000_000 * dto.rooms),
      capex: Number(dto.capex),
      months: dto.months ?? 36,
    };
    const result = simulateFeasibility(input);
    const adrFactors = dto.adrFactors?.length ? dto.adrFactors : [0.8, 0.9, 1, 1.1, 1.2];
    const occupancies = dto.occupancies?.length ? dto.occupancies : [0.4, 0.5, 0.6, 0.7, 0.8];
    return { input, sources: used, chain, ...result, sensitivity: sensitivityMatrix(input, adrFactors, occupancies) };
  }
}
