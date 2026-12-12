import { JobQueueService } from '../jobs/job-queue.service';
import { runsBackground } from '../common/runtime-role';
import { Injectable, Optional, Logger, NotFoundException, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { promises as fs } from 'node:fs';
import * as path from 'node:path';
import { addDays, fromDbDate, toDbDate } from '@lc/shared';
import { FolioStatus, PropertyStatus, ReservationStatus } from '@lc/db';
import { PrismaService } from '../prisma/prisma.service';

const num = (v: string | undefined, d: number) => (v && Number.isFinite(Number(v)) && Number(v) > 0 ? Number(v) : d);
export const contingencyConfig = () => ({
  dir: process.env.CONTINGENCY_DIR || path.resolve(process.cwd(), 'contingency'),
  intervalMs: num(process.env.CONTINGENCY_INTERVAL_MS, 4 * 3600_000),
  retentionHours: num(process.env.CONTINGENCY_RETENTION_HOURS, 48),
});

const esc = (s: unknown) =>
  String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const vnd = (n: bigint) => n.toString().replace(/\B(?=(\d{3})+(?!\d))/g, '.');

export type Snapshot = {
  propertyId: string;
  propertyName: string;
  businessDate: string;
  generatedAt: string;
  inHouse: { code: string; guest: string; rooms: string; checkOut: string; balance: bigint }[];
  arrivals: { code: string; guest: string; rooms: string; checkIn: string; nights: number; eta: string | null }[];
  departures: { code: string; guest: string; rooms: string; checkOut: string; balance: bigint }[];
  rooms: { number: string; type: string; hk: string; occupied: boolean; note: string | null }[];
  openBalance: bigint;
};

/**
 * Phase 28: bản dự phòng cho lễ tân khi hệ thống ngừng. Mỗi 4 giờ ghi một tệp HTML tự chứa (in được, mở offline)
 * cho từng cơ sở: khách đang ở + số dư folio, khách đến / đi 48 giờ tới, sơ đồ trạng thái phòng.
 * Tệp có dữ liệu cá nhân: quyền 0600, chỉ giữ CONTINGENCY_RETENTION_HOURS (mặc định 48 giờ), thư mục không vào git.
 */
@Injectable()
export class ContingencyService implements OnModuleInit, OnModuleDestroy {
  private readonly log = new Logger(ContingencyService.name);
  private timer?: NodeJS.Timeout;
  constructor(
    private readonly prisma: PrismaService,
    @Optional() private readonly jobs?: JobQueueService,
  ) {}

  onModuleInit() {
    this.jobs?.register('contingency.export', () => this.runAll());
    if (!runsBackground()) return; // Phase 52: bản sao chỉ phục vụ HTTP không chạy tác vụ nền
    if (process.env.NODE_ENV === 'test' || process.env.CONTINGENCY_DISABLED === '1') return;
    const { intervalMs } = contingencyConfig();
    // Phase 52: có hàng đợi Redis thì đẩy việc để một worker bất kỳ làm (không chiếm tiến trình đang hẹn giờ)
    const tick = () => (this.jobs?.mode() === 'redis' ? this.jobs.enqueue('contingency.export', { actor: 'system:contingency' }) : this.runAll());
    this.timer = setInterval(() => void tick().catch((e) => this.log.error(e)), intervalMs);
    // bản đầu tiên sau khi khởi động 1 phút (không chặn lúc khởi động)
    setTimeout(() => void tick().catch((e) => this.log.error(e)), 60_000).unref();
  }
  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }

  async build(propertyId: string, now = new Date()): Promise<Snapshot> {
    const p = await this.prisma.property.findUnique({ where: { id: propertyId }, select: { id: true, name: true, businessDate: true } });
    if (!p) throw new NotFoundException('Không có cơ sở');
    const bd = fromDbDate(p.businessDate);
    const until = toDbDate(addDays(bd, 2));
    const resInclude = { guest: { select: { fullName: true } }, rooms: { select: { room: { select: { number: true } } } } } as const;
    const [inHouse, arrivals, departures, rooms] = await Promise.all([
      this.prisma.reservation.findMany({ where: { propertyId, status: ReservationStatus.CHECKED_IN }, include: resInclude, orderBy: { checkOut: 'asc' } }),
      this.prisma.reservation.findMany({
        where: { propertyId, status: { in: [ReservationStatus.CONFIRMED, ReservationStatus.TENTATIVE] }, checkIn: { gte: p.businessDate, lt: until } },
        include: resInclude,
        orderBy: [{ checkIn: 'asc' }, { eta: 'asc' }],
      }),
      this.prisma.reservation.findMany({ where: { propertyId, status: ReservationStatus.CHECKED_IN, checkOut: { lt: until } }, include: resInclude, orderBy: { checkOut: 'asc' } }),
      this.prisma.room.findMany({ where: { propertyId, isActive: true }, select: { id: true, number: true, hkStatus: true, oosReason: true, roomType: { select: { code: true } } }, orderBy: { number: 'asc' } }),
    ]);
    const ids = inHouse.map((r) => r.id);
    const folios = ids.length ? await this.prisma.folio.findMany({ where: { reservationId: { in: ids }, status: FolioStatus.OPEN }, select: { id: true, reservationId: true } }) : [];
    const fids = folios.map((f) => f.id);
    const [lines, pays] = fids.length
      ? await Promise.all([
          this.prisma.folioLine.groupBy({ by: ['folioId'], where: { folioId: { in: fids } }, _sum: { gross: true } }),
          this.prisma.payment.groupBy({ by: ['folioId'], where: { folioId: { in: fids } }, _sum: { amount: true } }),
        ])
      : [[], []];
    const byFolio = new Map<string, bigint>();
    for (const l of lines) byFolio.set(l.folioId, (byFolio.get(l.folioId) ?? 0n) + (l._sum.gross ?? 0n));
    for (const x of pays) if (x.folioId) byFolio.set(x.folioId, (byFolio.get(x.folioId) ?? 0n) - (x._sum.amount ?? 0n));
    const balance = new Map<string, bigint>();
    for (const f of folios) if (f.reservationId) balance.set(f.reservationId, (balance.get(f.reservationId) ?? 0n) + (byFolio.get(f.id) ?? 0n));
    const roomList = (r: { rooms: { room: { number: string } }[] }) => r.rooms.map((x) => x.room.number).join(', ') || '—';
    const occupied = new Set(inHouse.flatMap((r) => r.rooms.map((x) => x.room.number)));
    const ih = inHouse.map((r) => ({ code: r.code, guest: r.guest.fullName, rooms: roomList(r), checkOut: fromDbDate(r.checkOut), balance: balance.get(r.id) ?? 0n }));
    return {
      propertyId,
      propertyName: p.name,
      businessDate: bd,
      generatedAt: now.toISOString(),
      inHouse: ih,
      arrivals: arrivals.map((r) => ({
        code: r.code,
        guest: r.guest.fullName,
        rooms: roomList(r),
        checkIn: fromDbDate(r.checkIn),
        nights: Math.round((r.checkOut.getTime() - r.checkIn.getTime()) / 86_400_000),
        eta: r.eta,
      })),
      departures: departures.map((r) => ({ code: r.code, guest: r.guest.fullName, rooms: roomList(r), checkOut: fromDbDate(r.checkOut), balance: balance.get(r.id) ?? 0n })),
      rooms: rooms.map((r) => ({ number: r.number, type: r.roomType.code, hk: r.hkStatus, occupied: occupied.has(r.number), note: r.oosReason })),
      openBalance: ih.reduce((a, r) => a + r.balance, 0n),
    };
  }

  render(s: Snapshot) {
    const table = (head: string[], rows: string[][]) =>
      `<table><thead><tr>${head.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead><tbody>${
        rows.length ? rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('') : `<tr><td colspan="${head.length}">Không có</td></tr>`
      }</tbody></table>`;
    const local = new Date(new Date(s.generatedAt).getTime() + 7 * 3600_000).toISOString().replace('T', ' ').slice(0, 16);
    return `<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><title>Dự phòng lễ tân ${esc(s.propertyName)} ${esc(s.businessDate)}</title>
<style>body{font:13px/1.4 system-ui,sans-serif;margin:16px;color:#111}h1{font-size:18px;margin:0}h2{font-size:15px;margin:18px 0 6px}
table{border-collapse:collapse;width:100%}th,td{border:1px solid #999;padding:3px 6px;text-align:left}th{background:#eee}
td.n{text-align:right}.grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(92px,1fr));gap:4px}
.r{border:1px solid #999;padding:4px}.r b{display:block}.occ{background:#dde8ff}.DIRTY{border-left:5px solid #b45309}.OOO,.OOS{background:#eee;color:#555}
@media print{h2{break-after:avoid}table{break-inside:auto}}</style></head><body>
<h1>Bản dự phòng lễ tân: ${esc(s.propertyName)}</h1>
<p>Ngày kinh doanh ${esc(s.businessDate)}. Lập lúc ${esc(local)} (giờ Việt Nam). Dùng khi PMS ngừng hoạt động; mọi thao tác ghi tay phải nhập lại vào PMS sau khi hệ thống chạy lại (xem docs/DISASTER_RECOVERY_RUNBOOK.md). Tài liệu có dữ liệu cá nhân của khách: không chụp gửi ra ngoài, huỷ sau khi dùng.</p>
<h2>Khách đang ở (${s.inHouse.length}) · tổng số dư mở ${vnd(s.openBalance)} đ</h2>
${table(['Phòng', 'Khách', 'Mã đặt', 'Ngày đi', 'Số dư (đ)'], s.inHouse.map((r) => [esc(r.rooms), esc(r.guest), esc(r.code), esc(r.checkOut), `<span class="n">${vnd(r.balance)}</span>`]))}
<h2>Khách đến trong 48 giờ (${s.arrivals.length})</h2>
${table(['Ngày đến', 'Giờ đến', 'Khách', 'Mã đặt', 'Phòng', 'Số đêm'], s.arrivals.map((r) => [esc(r.checkIn), esc(r.eta ?? ''), esc(r.guest), esc(r.code), esc(r.rooms), String(r.nights)]))}
<h2>Khách đi trong 48 giờ (${s.departures.length})</h2>
${table(['Ngày đi', 'Phòng', 'Khách', 'Mã đặt', 'Số dư (đ)'], s.departures.map((r) => [esc(r.checkOut), esc(r.rooms), esc(r.guest), esc(r.code), vnd(r.balance)]))}
<h2>Sơ đồ phòng (${s.rooms.length})</h2>
<div class="grid">${s.rooms
      .map((r) => `<div class="r ${r.occupied ? 'occ' : ''} ${esc(r.hk)}"><b>${esc(r.number)}</b>${esc(r.type)} · ${esc(r.hk)}${r.occupied ? ' · có khách' : ''}${r.note ? `<br><small>${esc(r.note)}</small>` : ''}</div>`)
      .join('')}</div>
</body></html>`;
  }

  /** Ghi tệp cho một cơ sở, quyền 0600; trả đường dẫn */
  async write(propertyId: string, now = new Date()) {
    const { dir } = contingencyConfig();
    const s = await this.build(propertyId, now);
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    const stamp = s.generatedAt.replace(/[-:]/g, '').slice(0, 13); // yyyymmddThhmm UTC
    const file = path.join(dir, `contingency-${propertyId.replace(/[^A-Za-z0-9_-]/g, '_')}-${stamp}.html`);
    await fs.writeFile(file, this.render(s), { mode: 0o600 });
    await fs.chmod(file, 0o600);
    return { file, snapshot: s };
  }

  /** Xoá tệp cũ hơn hạn giữ */
  async prune(now = new Date()) {
    const { dir, retentionHours } = contingencyConfig();
    let removed = 0;
    const names = await fs.readdir(dir).catch(() => [] as string[]);
    for (const n of names) {
      if (!/^contingency-.+\.html$/.test(n)) continue;
      const f = path.join(dir, n);
      const st = await fs.stat(f).catch(() => null);
      if (st && now.getTime() - st.mtimeMs > retentionHours * 3600_000) {
        await fs.unlink(f).catch(() => undefined);
        removed++;
      }
    }
    return removed;
  }

  async runAll(now = new Date()) {
    const props = await this.prisma.property.findMany({ where: { status: PropertyStatus.ACTIVE }, select: { id: true, kind: true } });
    const files: string[] = [];
    for (const p of props) {
      const hasRooms = await this.prisma.room.count({ where: { propertyId: p.id, isActive: true } });
      if (!hasRooms) continue;
      files.push((await this.write(p.id, now)).file);
    }
    const removed = await this.prune(now);
    this.log.log(`Đã ghi ${files.length} bản dự phòng, xoá ${removed} bản cũ`);
    return { files, removed };
  }
}
