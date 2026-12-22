import { Role } from '@lc/db';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsEnum, IsOptional, IsString, IsUUID, Matches, MaxLength, MinLength, ValidateNested } from 'class-validator';

export class LoginDto {
  @IsString() @MinLength(1) @MaxLength(64) username: string;
  @IsString() @MinLength(1) @MaxLength(200) password: string;
}

export class ChangePasswordDto {
  @IsString() currentPassword: string;
  @IsString() @MinLength(8) @MaxLength(200) newPassword: string;
}

export class RoleInput {
  @IsEnum(Role) role: Role;
  @IsOptional() @IsString() propertyId?: string | null;
}

export class CreateUserDto {
  @Matches(/^[a-z0-9._-]{3,32}$/i, { message: 'Tên đăng nhập 3–32 ký tự: chữ, số, dấu chấm, gạch' }) username: string;
  @IsString() @MinLength(2) @MaxLength(100) fullName: string;
  @IsString() @MinLength(8) @MaxLength(200) password: string;
  /** Vai trò gán trực tiếp (cách cũ). Cần ít nhất một vai trò hoặc một chức danh. */
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => RoleInput) roles?: RoleInput[];
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => PositionInput) positions?: PositionInput[];
}

export class PositionInput {
  @IsUUID() positionId: string;
  @IsOptional() @IsString() propertyId?: string | null;
}

export class SetPositionsDto {
  @IsArray() @ArrayMaxSize(20) @ValidateNested({ each: true }) @Type(() => PositionInput) positions: PositionInput[];
}

export class LockUserDto {
  @IsString() @MinLength(3) @MaxLength(300) reason: string;
}

export class PositionDto {
  @Matches(/^[A-Z0-9_-]{2,20}$/, { message: 'Mã chức danh 2–20 ký tự in hoa, số, gạch' }) code: string;
  @IsString() @MinLength(2) @MaxLength(100) name: string;
  @IsString() @MinLength(2) @MaxLength(60) department: string;
  @IsArray() @IsEnum(Role, { each: true }) roles: Role[];
  @IsArray() @ArrayMaxSize(200) @IsString({ each: true }) perms: string[];
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

export class UpdatePositionDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(100) name?: string;
  @IsOptional() @IsString() @MinLength(2) @MaxLength(60) department?: string;
  @IsOptional() @IsArray() @IsEnum(Role, { each: true }) roles?: Role[];
  @IsOptional() @IsArray() @ArrayMaxSize(200) @IsString({ each: true }) perms?: string[];
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsString() @MaxLength(300) note?: string;
}

export class LinkEmployeeDto {
  /** null = bỏ gắn */
  @IsOptional() @IsUUID() employeeId?: string | null;
}

export class UpdateUserDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(100) fullName?: string;
  @IsOptional() @IsBoolean() isActive?: boolean;
  @IsOptional() @IsString() @MinLength(8) @MaxLength(200) password?: string;
  @IsOptional() @IsArray() @ValidateNested({ each: true }) @Type(() => RoleInput) roles?: RoleInput[];
}
