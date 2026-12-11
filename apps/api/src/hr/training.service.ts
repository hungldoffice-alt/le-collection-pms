import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, TrainingKind } from '@lc/db';
import { addDays, fromDbDate, toDbDate, type IsoDate } from '@lc/shared';
import { AuthUser, can } from '../auth/auth.types';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import type { TrainingDto } from './dto';
import { HR_EDIT, HR_VIEW, localDate } from './workforce.service';

type Rec = Prisma.TrainingRecordGetPayload<{ include: { employee: { select: { code: true; fullName: true; department: true; propertyId: true } } } }>;
const out = (r: Rec | Prisma.TrainingRecordGetPayload<object>) => ({
  ...r,
  startDate: fromDbDate(r.startDate),
  endDate: r.endDate ? fromDbDate(r.endDate) : null,
  expiresOn: r.expiresOn ? fromDbDate(r.expiresOn) : null,
});

/** Hồ sơ đào tạo (Smile HR Training): khoá học, giờ, chi phí, kết quả, chứng chỉ và cảnh báo chứng chỉ sắp hết hạn. */
@Injectable()
export class TrainingService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
  ) {}

  private async employee(id: string, u: AuthUser, roles = HR_EDIT) {
    const e = await this.prisma.employee.findUnique({ where: { id } });
    if (!e) throw new NotFoundException('Không có nhân viên');
    if (!can(u, roles, e.propertyId)) throw new ForbiddenException(`Bạn không có quyền nhân sự tại ${e.propertyId}`);
    return e;
  }

  /** Danh sách theo cơ sở trong khoảng ngày học, kèm chứng chỉ hết hạn trong 60 ngày tới (hoặc đã hết hạn) của nhân viên đang làm */
  async list(propertyId: string, year?: number) {
    const y = year ?? Number(localDate(new Date()).slice(0, 4));
    const today = localDate(new Date());
    const [rows, expiring] = await Promise.all([
      this.prisma.trainingRecord.findMany({
        where: { employee: { propertyId }, startDate: { gte: toDbDate(`${y}-01-01` as IsoDate), lte: toDbDate(`${y}-12-31` as IsoDate) } },
        include: { employee: { select: { code: true, fullName: true, department: true, propertyId: true } } },
        orderBy: { startDate: 'desc' },
        take: 500,
      }),
      this.prisma.trainingRecord.findMany({
        where: { employee: { propertyId, status: 'ACTIVE' }, kind: TrainingKind.CERTIFICATE, expiresOn: { not: null, lte: toDbDate(addDays(today, 60)) } },
        include: { employee: { select: { code: true, fullName: true, department: true, propertyId: true } } },
        orderBy: { expiresOn: 'asc' },
      }),
    ]);
    // chỉ cảnh báo chứng chỉ mới nhất của mỗi người cho cùng tên khoá (đã học lại thì thôi)
    const latest = new Map<string, Rec>();
    const all = await this.prisma.trainingRecord.findMany({ where: { employeeId: { in: [...new Set(expiring.map((r) => r.employeeId))] }, kind: TrainingKind.CERTIFICATE }, include: { employee: { select: { code: true, fullName: true, department: true, propertyId: true } } } });
    for (const r of all) {
      const k = `${r.employeeId}|${r.title.trim().toLowerCase()}`;
      const cur = latest.get(k);
      if (!cur || (r.expiresOn ?? r.startDate) > (cur.expiresOn ?? cur.startDate)) latest.set(k, r);
    }
    const alerts = expiring.filter((r) => latest.get(`${r.employeeId}|${r.title.trim().toLowerCase()}`)?.id === r.id);
    return {
      year: y,
      records: rows.map(out),
      summary: { courses: rows.length, people: new Set(rows.map((r) => r.employeeId)).size, hours: rows.reduce((a, r) => a + Number(r.hours), 0), cost: rows.reduce((a, r) => a + r.cost, 0n) },
      expiring: alerts.map((r) => ({ ...out(r), expired: fromDbDate(r.expiresOn!) < today })),
    };
  }

  async forEmployee(employeeId: string, u: AuthUser) {
    await this.employee(employeeId, u, HR_VIEW);
    return (await this.prisma.trainingRecord.findMany({ where: { employeeId }, orderBy: { startDate: 'desc' } })).map(out);
  }

  private data(dto: TrainingDto) {
    if (dto.endDate && dto.endDate < dto.startDate) throw new BadRequestException('Ngày kết thúc trước ngày bắt đầu');
    if (dto.expiresOn && dto.expiresOn < dto.startDate) throw new BadRequestException('Hạn chứng chỉ trước ngày học');
    return {
      kind: dto.kind as TrainingKind,
      title: dto.title.trim(),
      provider: dto.provider?.trim() || null,
      startDate: toDbDate(dto.startDate as IsoDate),
      endDate: dto.endDate ? toDbDate(dto.endDate as IsoDate) : null,
      hours: new Prisma.Decimal(dto.hours ?? 0),
      cost: BigInt(dto.cost ?? '0'),
      result: dto.result ?? null,
      certificateNo: dto.certificateNo?.trim() || null,
      expiresOn: dto.expiresOn ? toDbDate(dto.expiresOn as IsoDate) : null,
      note: dto.note?.trim() || null,
    };
  }

  async create(dto: TrainingDto, u: AuthUser) {
    const e = await this.employee(dto.employeeId, u);
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.trainingRecord.create({ data: { employeeId: e.id, ...this.data(dto), createdBy: u.username } });
      await this.audit.log(tx, { actor: u.username, propertyId: e.propertyId, action: 'hr.training.create', entity: 'training_record', entityId: r.id, after: { title: r.title, kind: r.kind } });
      return out(r);
    });
  }

  async update(id: string, dto: TrainingDto, u: AuthUser) {
    const before = await this.prisma.trainingRecord.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Không có hồ sơ đào tạo');
    if (before.employeeId !== dto.employeeId) throw new BadRequestException('Không đổi nhân viên của hồ sơ; xoá và tạo lại');
    const e = await this.employee(before.employeeId, u);
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.trainingRecord.update({ where: { id }, data: this.data(dto) });
      await this.audit.log(tx, { actor: u.username, propertyId: e.propertyId, action: 'hr.training.update', entity: 'training_record', entityId: id, before: { ...before, cost: String(before.cost) }, after: { title: r.title } });
      return out(r);
    });
  }

  async remove(id: string, u: AuthUser) {
    const before = await this.prisma.trainingRecord.findUnique({ where: { id } });
    if (!before) throw new NotFoundException('Không có hồ sơ đào tạo');
    const e = await this.employee(before.employeeId, u);
    await this.prisma.$transaction(async (tx) => {
      await tx.trainingRecord.delete({ where: { id } });
      await this.audit.log(tx, { actor: u.username, propertyId: e.propertyId, action: 'hr.training.delete', entity: 'training_record', entityId: id, before: { ...before, cost: String(before.cost) } });
    });
    return { ok: true };
  }
}
