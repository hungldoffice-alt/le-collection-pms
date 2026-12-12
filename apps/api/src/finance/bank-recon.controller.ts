import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Role } from '@lc/db';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsOptional, IsString, IsUUID, Length, Matches, MaxLength, ValidateNested } from 'class-validator';
import type { AuthUser } from '../auth/auth.types';
import { Allow, CurrentUser, Perm } from '../auth/decorators';
import { BankReconService } from './bank-recon.service';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
class StatementLineDto {
  @IsString() @Length(1, 80) transactionRef!: string;
  @Matches(DATE) valueDate!: string;
  @Matches(/^-?\d{1,15}$/, { message: 'Số tiền là số nguyên VND, âm là tiền ra' }) amount!: string;
  @IsString() @MaxLength(500) description!: string;
}
export class StatementImportDto {
  @Matches(/^112\d*$/) bankAccount!: string;
  @IsOptional() @IsString() propertyId?: string | null;
  @IsArray() @ArrayMinSize(1) @ArrayMaxSize(5000) @ValidateNested({ each: true }) @Type(() => StatementLineDto) lines!: StatementLineDto[];
}
class AccountDto {
  @Matches(/^112\d*$/) bankAccount!: string;
}
class MatchDto {
  @IsUUID() glLineId!: string;
}
class ReasonDto {
  @IsString() @Length(10, 300) reason!: string;
}

const FIN: Role[] = [Role.ACCOUNTANT, Role.MANAGER];

/** Phase 61: đối soát sao kê ngân hàng với sổ cái */
@Controller()
export class BankReconController {
  constructor(private readonly recon: BankReconService) {}

  @Allow(FIN, 'any')
  @Get('bank-recon/accounts')
  accounts() {
    return this.recon.accounts();
  }

  @Allow(FIN, 'any')
  @Get('bank-recon')
  view(@Query('bankAccount') acc: string, @Query('month') month: string) {
    return this.recon.view(/^112\d*$/.test(acc ?? '') ? acc : '1121', /^\d{4}-\d{2}$/.test(month ?? '') ? month : new Date().toISOString().slice(0, 7));
  }

  @Allow(FIN, 'any')
  @Perm('GL.BANK.RECON')
  @Post('bank-recon/import')
  import(@Body() dto: StatementImportDto, @CurrentUser() u: AuthUser) {
    return this.recon.import(dto, u);
  }

  @Allow(FIN, 'any')
  @Perm('GL.BANK.RECON')
  @HttpCode(200)
  @Post('bank-recon/auto-match')
  auto(@Body() dto: AccountDto, @CurrentUser() u: AuthUser) {
    return this.recon.autoMatch(dto.bankAccount, u);
  }

  @Allow(FIN, 'any')
  @Perm('GL.BANK.RECON')
  @HttpCode(200)
  @Post('bank-statement-lines/:id/match')
  match(@Param('id', ParseUUIDPipe) id: string, @Body() dto: MatchDto, @CurrentUser() u: AuthUser) {
    return this.recon.match(id, dto.glLineId, u);
  }

  @Allow(FIN, 'any')
  @Perm('GL.BANK.RECON')
  @HttpCode(200)
  @Post('bank-statement-lines/:id/ignore')
  ignore(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto, @CurrentUser() u: AuthUser) {
    return this.recon.ignore(id, dto.reason, u);
  }

  @Allow(FIN, 'any')
  @Perm('GL.BANK.RECON')
  @HttpCode(200)
  @Post('bank-statement-lines/:id/unmatch')
  unmatch(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReasonDto, @CurrentUser() u: AuthUser) {
    return this.recon.unmatch(id, dto.reason, u);
  }
}
