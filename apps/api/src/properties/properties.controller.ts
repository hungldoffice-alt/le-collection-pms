import { Role } from '@lc/db';
import { Allow, CurrentUser } from '../auth/decorators';
import type { AuthUser } from '../auth/auth.types';
import { Controller, Get, NotFoundException, Param } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Controller('properties')
export class PropertiesController {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Mọi tài khoản đã đăng nhập (tên cơ sở và ngày kinh doanh, không có dữ liệu nhạy cảm).
   * Chỉ trả các cơ sở tài khoản được phân: có vai trò hoặc chức danh toàn chuỗi thì thấy mọi cơ sở.
   */
  @Allow(Object.values(Role), 'any')
  @Get()
  list(@CurrentUser() u: AuthUser) {
    const chain = u.roles.some((r) => r.propertyId === null);
    const ids = [...new Set(u.roles.map((r) => r.propertyId).filter((x): x is string => !!x))];
    return this.prisma.property.findMany({ where: chain ? undefined : { id: { in: ids } }, orderBy: { id: 'asc' } });
  }

  @Allow(['MANAGER', 'FRONT_OFFICE', 'ACCOUNTANT', 'HOUSEKEEPING', 'SALES'], 'param:propertyId')
  @Get(':propertyId')
  async get(@Param('propertyId') id: string) {
    const p = await this.prisma.property.findUnique({ where: { id }, include: { roomTypes: true, rooms: { orderBy: { number: 'asc' } } } });
    if (!p) throw new NotFoundException('Không có cơ sở');
    return p;
  }
}
