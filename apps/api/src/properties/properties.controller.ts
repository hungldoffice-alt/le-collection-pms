import { Controller, Get, NotFoundException, Param } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';

@Controller('properties')
export class PropertiesController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  list() {
    return this.prisma.property.findMany({ orderBy: { id: 'asc' } });
  }

  @Get(':id')
  async get(@Param('id') id: string) {
    const p = await this.prisma.property.findUnique({ where: { id }, include: { roomTypes: true, rooms: { orderBy: { number: 'asc' } } } });
    if (!p) throw new NotFoundException('Không có cơ sở');
    return p;
  }
}
