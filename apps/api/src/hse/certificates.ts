import { BadRequestException, Body, Controller, ForbiddenException, Get, Injectable, NotFoundException, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { IsIn, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength, ValidateIf } from 'class-validator';
import {
  addDays, certStatus, defaultExpiry, fmtDate, fromDbDate, HEALTH_RESULTS, HSE_CERT_KINDS, HSE_CERT_LABEL, latestCert, requiredCertKinds, toDbDate,
  type CertStatus, type HseCertKind, type IsoDate,
} from '@lc/shared';
import { hasPerm, type AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { AuditService } from '../common/audit.service';
import { PrismaService } from '../prisma/prisma.service';
import { certAlertDays, DATE, HSE_VIEW, ON_ROLL, todayVN, type Db } from './common';

export class HseCertDto {
  @IsUUID() employeeId!: string;
  @IsIn(HSE_CERT_KINDS) kind!: HseCertKind;
  @Matches(DATE) issuedOn!: string;
  @IsOptional() @Matches(DATE) expiresOn?: string;
  @IsOptional() @IsString() @MaxLength(160) issuer?: string;
  @IsOptional() @IsString() @MaxLength(80) certificateNo?: string;
  @ValidateIf((o) => o.kind === 'HEALTH_CHECK') @IsIn(HEALTH_RESULTS, { message: 'Chọn kết luận khám sức khoẻ' }) result?: string;
  @IsOptional() @IsString() @MaxLength(300) restriction?: string;
}
export class RevokeDto {
  @IsString() @MinLength(5) @MaxLength(300) reason!: string;
}

export interface CertCell { id: string | null; status: CertStatus; issuedOn: IsoDate | null; expiresOn: IsoDate | null; required: boolean; result: string | null; restriction: string | null }
type CertRow = { id: string; employeeId: string; kind: string; issuedOn: Date; expiresOn: Date | null; result: string | null; restriction: string | null; revokedAt: Date | null };
const plain = (c: CertRow) => ({ ...c, issuedOn: fromDbDate(c.issuedOn), expiresOn: c.expiresOn ? fromDbDate(c.expiresOn) : null });

/**
 * Bảng giấy tờ an toàn của nhân viên một cơ sở: mỗi người × mỗi loại giấy, giấy mới nhất còn hiệu lực và trạng thái.
 * Giấy bắt buộc theo bộ phận (nhà hàng, bếp, xưởng nước: khám sức khoẻ + ATTP; spa: khám sức khoẻ). Dùng cho trang và cảnh báo.
 */
export async function certMatrixTx(db: Db, propertyId: string, today: IsoDate, alertDays = certAlertDays()) {
  const emps = await db.employee.findMany({ where: { propertyId, status: { in: ON_ROLL } }, select: { id: true, code: true, fullName: true, department: true, position: true }, orderBy: [{ department: 'asc' }, { code: 'asc' }] });
  const certs = emps.length ? await db.hseCertificate.findMany({ where: { employeeId: { in: emps.map((e) => e.id) }, revokedAt: null } }) : [];
  return emps.map((e) => {
    const mine = certs.filter((c) => c.employeeId === e.id).map(plain);
    const required = requiredCertKinds(e.department);
    const cells = Object.fromEntries(HSE_CERT_KINDS.map((k) => {
      const c = latestCert(mine, k);
      const cell: CertCell = { id: c?.id ?? null, status: certStatus(c, today, alertDays), issuedOn: c?.issuedOn ?? null, expiresOn: c?.expiresOn ?? null, required: required.includes(k), result: c?.result ?? null, restriction: c?.restriction ?? null };
      return [k, cell];
    })) as Record<HseCertKind, CertCell>;
    const problems = required.filter((k) => cells[k].status !== 'VALID' && cells[k].status !== 'EXPIRING');
    return { ...e, required, cells, problems };
  });
}

/** Phase 169–170: ghi giấy khám sức khoẻ, tập huấn ATTP, chứng chỉ PCCC / cứu hộ / sơ cứu; chỉ thêm, ghi nhầm thì thu hồi */
@Injectable()
export class HseCertService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async matrix(pid: string, now = new Date()) {
    const today = todayVN(now);
    const rows = await certMatrixTx(this.prisma, pid, today);
    const required = rows.reduce((a, r) => a + r.required.length, 0);
    const bad = rows.reduce((a, r) => a + r.problems.length, 0);
    const expiring = rows.reduce((a, r) => a + r.required.filter((k) => r.cells[k].status === 'EXPIRING').length, 0);
    return { today, alertDays: certAlertDays(), summary: { employees: rows.length, required, bad, expiring }, rows };
  }

  private async employeeFor(u: AuthUser, employeeId: string) {
    const e = await this.prisma.employee.findUnique({ where: { id: employeeId }, select: { id: true, code: true, fullName: true, propertyId: true, department: true, status: true } });
    if (!e) throw new NotFoundException('Không có nhân viên');
    if (!hasPerm(u, 'HSE.CERT', e.propertyId)) throw new ForbiddenException('Bạn chưa được cấp quyền ghi giấy tờ an toàn lao động (HSE.CERT)');
    return e;
  }

  async history(u: AuthUser, employeeId: string) {
    const e = await this.employeeFor(u, employeeId);
    const rows = await this.prisma.hseCertificate.findMany({ where: { employeeId }, orderBy: [{ kind: 'asc' }, { issuedOn: 'desc' }] });
    return { employee: e, rows: rows.map((c) => ({ ...c, issuedOn: fromDbDate(c.issuedOn), expiresOn: c.expiresOn ? fromDbDate(c.expiresOn) : null })) };
  }

  async create(u: AuthUser, dto: HseCertDto, now = new Date()) {
    const e = await this.employeeFor(u, dto.employeeId);
    if (!ON_ROLL.includes(e.status)) throw new BadRequestException('Nhân viên đã nghỉ việc');
    const today = todayVN(now);
    const issued = dto.issuedOn as IsoDate;
    if (issued > today) throw new BadRequestException('Ngày cấp / ngày khám không được sau hôm nay');
    if (issued < addDays(today, -365 * 5)) throw new BadRequestException('Ngày cấp quá cũ (hơn 5 năm)');
    const expires = (dto.expiresOn as IsoDate | undefined) ?? defaultExpiry(dto.kind, issued);
    if (!expires) throw new BadRequestException(`${HSE_CERT_LABEL[dto.kind]}: ghi hạn hiệu lực như trên giấy chứng nhận`);
    if (expires < issued) throw new BadRequestException('Hạn hiệu lực trước ngày cấp');
    return this.prisma.$transaction(async (tx) => {
      const c = await tx.hseCertificate.create({
        data: {
          employeeId: e.id, propertyId: e.propertyId, kind: dto.kind, issuedOn: toDbDate(issued), expiresOn: toDbDate(expires),
          issuer: dto.issuer?.trim() || null, certificateNo: dto.certificateNo?.trim() || null,
          result: dto.kind === 'HEALTH_CHECK' ? dto.result! : null, restriction: dto.kind === 'HEALTH_CHECK' ? dto.restriction?.trim() || null : null, createdBy: u.username,
        },
      });
      // nhật ký không ghi kết luận sức khoẻ chi tiết: chỉ loại giấy, hạn, có hạn chế hay không
      await this.audit.log(tx, { actor: u.username, propertyId: e.propertyId, action: 'hse.cert.create', entity: 'hse_certificate', entityId: c.id, after: { employee: e.code, kind: dto.kind, issuedOn: issued, expiresOn: expires, fit: dto.kind === 'HEALTH_CHECK' ? dto.result !== 'UNFIT' : undefined } });
      return { ...c, issuedOn: issued, expiresOn: expires, warning: dto.kind === 'HEALTH_CHECK' && dto.result === 'UNFIT' ? `${e.code} chưa đủ sức khoẻ: không xếp vào công việc tiếp xúc thực phẩm đến khi khám lại đạt` : null };
    });
  }

  async revoke(u: AuthUser, id: string, reason: string) {
    const c = await this.prisma.hseCertificate.findUnique({ where: { id }, include: { employee: { select: { code: true } } } });
    if (!c) throw new NotFoundException('Không có giấy này');
    if (!hasPerm(u, 'HSE.CERT', c.propertyId)) throw new ForbiddenException('Bạn chưa được cấp quyền ghi giấy tờ an toàn lao động (HSE.CERT)');
    if (c.revokedAt) return c;
    return this.prisma.$transaction(async (tx) => {
      const r = await tx.hseCertificate.update({ where: { id }, data: { revokedAt: new Date(), revokedBy: u.username, revokeReason: reason.trim() } });
      await this.audit.log(tx, { actor: u.username, propertyId: c.propertyId, action: 'hse.cert.revoke', entity: 'hse_certificate', entityId: id, before: { kind: c.kind, expiresOn: c.expiresOn ? fromDbDate(c.expiresOn) : null }, after: { employee: c.employee.code, reason: reason.trim() } });
      return r;
    });
  }
}

/** Dòng cảnh báo cho HR: giấy bắt buộc sắp hết hạn / hết hạn / chưa có, chứng chỉ an toàn sắp hết hạn */
export async function certAlertsTx(db: Db, pids: string[], today: IsoDate) {
  const out: { propertyId: string; kind: string; refKey: string; employeeId: string; department: string; title: string; detail: object }[] = [];
  const month = today.slice(0, 7);
  for (const pid of pids) {
    for (const r of await certMatrixTx(db, pid, today)) {
      for (const k of HSE_CERT_KINDS) {
        const c = r.cells[k];
        if (c.status === 'EXPIRING' && (c.required || k === 'FIRE_WARDEN' || k === 'LIFEGUARD' || k === 'FIRST_AID')) {
          out.push({ propertyId: pid, kind: 'HSE_CERT_EXPIRING', refKey: `HSE_CERT_EXPIRING:${c.id}:${c.expiresOn}`, employeeId: r.id, department: r.department, title: `${HSE_CERT_LABEL[k]} của ${r.code} hết hạn ${fmtDate(c.expiresOn!)}`, detail: { kind: k, expiresOn: c.expiresOn } });
        }
        if (c.required && (c.status === 'EXPIRED' || c.status === 'MISSING' || c.status === 'UNFIT')) {
          const what = c.status === 'MISSING' ? 'chưa có' : c.status === 'UNFIT' ? 'kết luận chưa đủ sức khoẻ' : `hết hạn từ ${fmtDate(c.expiresOn!)}`;
          out.push({ propertyId: pid, kind: 'HSE_CERT_MISSING', refKey: `HSE_CERT_MISSING:${r.id}:${k}:${c.status}:${month}`, employeeId: r.id, department: r.department, title: `${r.code} (${r.department}): ${HSE_CERT_LABEL[k]} ${what}`, detail: { kind: k, status: c.status } });
        }
      }
    }
  }
  return out;
}

@Controller()
export class HseCertController {
  constructor(private readonly svc: HseCertService) {}

  @Allow(HSE_VIEW, 'param:propertyId')
  @Get('properties/:propertyId/hse/certificates')
  matrix(@Param('propertyId') pid: string) {
    return this.svc.matrix(pid);
  }

  @Allow(HSE_VIEW, 'any')
  @Perm('HSE.CERT')
  @Get('hse/employees/:employeeId/certificates')
  history(@CurrentUser() u: AuthUser, @Param('employeeId', ParseUUIDPipe) id: string) {
    return this.svc.history(u, id);
  }

  @Allow(HSE_VIEW, 'any')
  @Perm('HSE.CERT')
  @Post('hse/certificates')
  create(@CurrentUser() u: AuthUser, @Body() dto: HseCertDto) {
    return this.svc.create(u, dto);
  }

  @Allow(HSE_VIEW, 'any')
  @Perm('HSE.CERT')
  @Post('hse/certificates/:id/revoke')
  revoke(@CurrentUser() u: AuthUser, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RevokeDto) {
    return this.svc.revoke(u, id, dto.reason);
  }
}
