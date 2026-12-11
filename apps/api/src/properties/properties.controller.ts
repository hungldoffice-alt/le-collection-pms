import { Role } from '@lc/db';
import { Allow } from '../auth/decorators';
import { Controller, Get, NotFoundException, Param } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Controller('properties')
export class PropertiesController {
  constructor(private readonly prisma: PrismaService) {}

  /** Mọi tài khoản đã đăng nhập (tên cơ sở và ngày kinh doanh, không có dữ liệu nhạy cảm) */
  @Allow(Object.values(Role), 'any')
  @Get()
  list() {
    return this.prisma.property.findMany({ orderBy: { id: 'asc' } });
  }

  @Allow(['MANAGER', 'FRONT_OFFICE', 'ACCOUNTANT', 'HOUSEKEEPING', 'SALES'], 'param:propertyId')
  @Get(':propertyId')
  async get(@Param('propertyId') id: string) {
    const p = await this.prisma.property.findUnique({ where: { id }, include: { roomTypes: true, rooms: { orderBy: { number: 'asc' } } } });
    if (!p) throw new NotFoundException('Không có cơ sở');
    return p;
  }
}
