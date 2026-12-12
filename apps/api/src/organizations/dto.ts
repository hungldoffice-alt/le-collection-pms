import { IsBoolean, IsEmail, IsIn, IsOptional, IsString, IsUUID, Length, Matches, MaxLength, MinLength, ValidateIf } from 'class-validator';

const KINDS = ['OWNED', 'MANAGED', 'FRANCHISE'];

export class OrganizationDto {
  @Matches(/^[A-Z0-9_]{2,20}$/, { message: 'Mã pháp nhân: chữ in hoa, số, _ (2–20 ký tự)' }) code!: string;
  @IsString() @MinLength(3) @MaxLength(300) name!: string;
  @Matches(/^\d{10}(-\d{3})?$/, { message: 'Mã số thuế gồm 10 số hoặc 10-3 số' }) taxCode!: string;
  @IsString() @MinLength(5) @MaxLength(400) address!: string;
  @IsOptional() @IsIn(KINDS) kind?: 'OWNED' | 'MANAGED' | 'FRANCHISE';
  @IsOptional() @IsString() @MaxLength(120) legalRep?: string;
  @IsOptional() @IsString() @MaxLength(30) phone?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @Matches(/^\d{6}$/, { message: 'Mã BIN ngân hàng gồm 6 số' }) bankBin?: string;
  @ValidateIf((o: OrganizationDto) => !!o.bankBin) @Matches(/^\d{6,19}$/, { message: 'Số tài khoản 6–19 số' }) bankAccountNo?: string;
  @IsOptional() @IsString() @MaxLength(100) bankAccountName?: string;
  @IsOptional() @Matches(/^\/brand\/[a-z0-9_-]+\.(png|svg|webp)$/, { message: 'Logo: đường dẫn /brand/<tên>.png' }) logoPath?: string;
  @IsOptional() @IsBoolean() einvoiceReady?: boolean;
  @IsOptional() @IsBoolean() isActive?: boolean;
}

export class AssignOrganizationDto {
  /** null = về công ty chính */
  @IsOptional() @IsUUID() organizationId?: string | null;
  @IsString() @Length(5, 300) reason!: string;
}
