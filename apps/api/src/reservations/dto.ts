import { Type } from 'class-transformer';
import { ArrayMinSize, IsArray, IsEmail, IsInt, IsOptional, IsString, IsUUID, Matches, Max, Min, MinLength, ValidateNested } from 'class-validator';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const VND = /^-?\d{1,15}$/;

export class GuestInput {
  @IsString() @MinLength(2) fullName: string;
  @IsOptional() @IsString() phone?: string;
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsString() nationality?: string;
}

export class RoomLineInput {
  @IsUUID() roomId: string;
  /** Giá mỗi đêm (VND, đã gồm phí và VAT), dạng chuỗi số nguyên. Bỏ trống = giá gốc hạng phòng. */
  @IsOptional() @Matches(VND, { message: 'ratePerNight phải là số nguyên VND' }) ratePerNight?: string;
}

export class CreateReservationDto {
  @IsString() propertyId: string;
  @ValidateNested() @Type(() => GuestInput) guest: GuestInput;
  @Matches(DATE) checkIn: string;
  @Matches(DATE) checkOut: string;
  @IsArray() @ArrayMinSize(1) @ValidateNested({ each: true }) @Type(() => RoomLineInput) rooms: RoomLineInput[];
  @IsOptional() @IsString() channel?: string;
  @IsOptional() @IsInt() @Min(1) @Max(20) adults?: number;
  @IsOptional() @IsInt() @Min(0) @Max(20) children?: number;
  @IsOptional() @IsString() note?: string;
}

export class CancelReservationDto {
  @IsString() @MinLength(3) reason: string;
}
