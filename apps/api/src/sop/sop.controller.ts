import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { Role } from '@lc/db';
import { IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { SopService } from './sop.service';

const DATE = /^\d{4}-\d{2}-\d{2}$/;

export class CertifyDto {
  @Matches(/^SOP_[A-Z0-9_]{2,40}$/) sopCode: string;
  @IsOptional() @Matches(DATE) certifiedAt?: string;
  @IsOptional() @Matches(DATE) expiresAt?: string;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

export class RevokeDto {
  @IsString() @MinLength(5) @MaxLength(300) reason: string;
}

@Controller()
export class SopController {
  constructor(private readonly sop: SopService) {}

  @Allow([Role.MANAGER, Role.HR], 'any')
  @Get('sop-codes')
  catalog() {
    return this.sop.catalog();
  }

  @Allow([Role.MANAGER, Role.HR], 'param:propertyId')
  @Get('properties/:propertyId/sop-certifications')
  list(@Param('propertyId') propertyId: string) {
    return this.sop.list(propertyId);
  }

  @Allow([Role.MANAGER], 'employee')
  @Post('employees/:id/sop-certifications')
  @Perm('HR.SOP.CERTIFY')
  certify(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CertifyDto, @CurrentUser() u: AuthUser) {
    return this.sop.certify(id, dto, u);
  }

  @Allow([Role.MANAGER], 'any')
  @Post('sop-certifications/:id/revoke')
  @HttpCode(200)
  revoke(@Param('id', ParseUUIDPipe) id: string, @Body() dto: RevokeDto, @CurrentUser() u: AuthUser) {
    return this.sop.revoke(id, dto.reason, u);
  }
}
