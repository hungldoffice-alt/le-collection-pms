import { Body, Controller, Get, Param, Post, Query } from '@nestjs/common';
import { BookingSourceKind, Role } from '@lc/db';
import { IsBoolean, IsEnum, IsInt, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, R, Perm } from '../auth/decorators';
import { ProductionBy, ProductionService } from './production.service';

class SourceDto {
  @IsString() @MinLength(2) @MaxLength(80) name: string;
  @IsOptional() @IsEnum(BookingSourceKind) kind?: BookingSourceKind;
  @IsOptional() @IsString() @MaxLength(80) defaultSegment?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(1000) sortOrder?: number;
}

class SegmentDto {
  @IsString() @MinLength(2) @MaxLength(80) name: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsInt() @Min(0) @Max(1000) sortOrder?: number;
}

class ProductionQuery {
  @Matches(/^\d{4}-\d{2}-\d{2}$/) from: string;
  @Matches(/^\d{4}-\d{2}-\d{2}$/) to: string;
  @IsOptional() @IsString() by?: ProductionBy;
}

/** Kinh doanh: danh mục nguồn đặt, phân khúc thị trường, báo cáo sản lượng. */
@Controller()
export class ProductionController {
  constructor(private readonly svc: ProductionService) {}

  /** Danh mục dùng cho form đặt phòng và bộ lọc (lễ tân cũng cần) */
  @Allow([...R.VIEW_ROOMS], 'param:propertyId')
  @Get('properties/:propertyId/booking-catalog')
  catalog(@Param('propertyId') pid: string) {
    return this.svc.catalog(pid);
  }

  /** Tạo hoặc sửa nguồn đặt (theo tên) */
  @Allow(R.SALES, 'param:propertyId')
  @Post('properties/:propertyId/booking-sources')
  @Perm('SYS.CONFIG.SALES')
  source(@Param('propertyId') pid: string, @Body() dto: SourceDto, @CurrentUser() u?: AuthUser) {
    return this.svc.upsertSource(pid, dto, u?.username);
  }

  /** Tạo hoặc sửa phân khúc (theo tên) */
  @Allow(R.SALES, 'param:propertyId')
  @Post('properties/:propertyId/market-segments')
  @Perm('SYS.CONFIG.SALES')
  segment(@Param('propertyId') pid: string, @Body() dto: SegmentDto, @CurrentUser() u?: AuthUser) {
    return this.svc.upsertSegment(pid, dto, u?.username);
  }

  /** Sản lượng theo nguồn / phân khúc / đại lý / hạng phòng trong khoảng ngày lưu trú [from, to) */
  @Allow([Role.SALES, Role.MANAGER, Role.ACCOUNTANT, Role.FRONT_OFFICE], 'param:propertyId')
  @Get('properties/:propertyId/production')
  production(@Param('propertyId') pid: string, @Query() q: ProductionQuery) {
    return this.svc.production(pid, q.from, q.to, q.by ?? 'source');
  }
}
