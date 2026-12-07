import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsIn, IsOptional, IsString, Matches, MaxLength, MinLength, ValidateNested } from 'class-validator';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const VND = /^\d{1,15}$/;

export class EntryLineInput {
  @Matches(/^\d{3,10}$/) accountCode: string;
  @IsOptional() @Matches(VND, { message: 'debit là số nguyên VND' }) debit?: string;
  @IsOptional() @Matches(VND, { message: 'credit là số nguyên VND' }) credit?: string;
  @IsOptional() @IsString() @MaxLength(250) description?: string;
  @IsOptional() @IsIn(['AGENT', 'EMPLOYEE', 'GUEST', 'SUPPLIER']) partnerType?: string;
  @IsOptional() @IsString() @MaxLength(60) partnerId?: string;
  @IsOptional() @IsString() @MaxLength(20) usaliDept?: string;
}

export class ManualEntryDto {
  @IsIn(['PT', 'PC', 'BC', 'BN', 'TH']) voucherType: 'PT' | 'PC' | 'BC' | 'BN' | 'TH';
  @Matches(DATE) postingDate: string;
  @IsOptional() @Matches(DATE) docDate?: string;
  @IsOptional() @IsString() propertyId?: string;
  @IsString() @MinLength(3) @MaxLength(300) description: string;
  @IsOptional() @IsString() @MaxLength(150) counterparty?: string;
  @IsArray() @ArrayMinSize(2) @ArrayMaxSize(200) @ValidateNested({ each: true }) @Type(() => EntryLineInput) lines: EntryLineInput[];
}

export class ReverseDto {
  @Matches(DATE) postingDate: string;
  @IsString() @MinLength(5) @MaxLength(300) reason: string;
}

export class CreateAccountDto {
  @Matches(/^\d{4,10}$/) code: string;
  @Matches(/^\d{3,9}$/) parentCode: string;
  @IsString() @MinLength(2) @MaxLength(150) name: string;
}

export class RangeQuery {
  @Matches(DATE) from: string;
  @Matches(DATE) to: string;
  @IsOptional() @IsString() propertyId?: string;
}

export class JournalQuery extends RangeQuery {
  @IsOptional() @IsIn(['PT', 'PC', 'BC', 'BN', 'NA', 'KC', 'TH']) type?: 'PT' | 'PC' | 'BC' | 'BN' | 'NA' | 'KC' | 'TH';
}

export class LedgerQuery extends RangeQuery {
  @Matches(/^\d{3,10}$/) account: string;
}

export class ReopenDto {
  @IsString() @MinLength(5) @MaxLength(300) reason: string;
}
