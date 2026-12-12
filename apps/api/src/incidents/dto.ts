import { IsIn, IsOptional, IsString, Matches, MaxLength, MinLength } from 'class-validator';

export const INCIDENT_CATEGORIES = ['ROOM', 'NOISE', 'CLEANLINESS', 'SERVICE', 'FNB', 'BILLING', 'OTHER'] as const;

export class IncidentDto {
  @IsIn(INCIDENT_CATEGORIES) category!: (typeof INCIDENT_CATEGORIES)[number];
  @IsOptional() @IsIn(['LOW', 'MEDIUM', 'HIGH']) severity?: 'LOW' | 'MEDIUM' | 'HIGH';
  @IsString() @MinLength(5) @MaxLength(1000) description!: string;
  @IsOptional() @IsString() @MaxLength(20) roomNumber?: string;
}

export class IncidentUpdateDto {
  @IsIn(['OPEN', 'IN_PROGRESS', 'RESOLVED']) status!: 'OPEN' | 'IN_PROGRESS' | 'RESOLVED';
  /** cách đã bù đắp / xử lý cho khách; bắt buộc khi đóng sự cố */
  @IsOptional() @IsString() @MaxLength(1000) recoveryNote?: string;
  /** giá trị bù đắp (giảm giá, tặng dịch vụ), VND, chỉ ghi nhận */
  @IsOptional() @Matches(/^\d{1,12}$/) compensation?: string;
}
