import { IsIn, IsOptional, IsString, IsUUID, Length } from 'class-validator';

const CATS = ['VIP_ARRIVAL', 'UNRESOLVED_FOLIO', 'MAINTENANCE', 'GUEST_GLITCH', 'OTHER'] as const;
const PRIOS = ['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const;

export class ShiftLogEntryDto {
  @IsIn(CATS) category!: (typeof CATS)[number];
  @IsOptional() @IsIn(PRIOS) priority?: (typeof PRIOS)[number];
  @IsString() @Length(3, 200) title!: string;
  @IsOptional() @IsString() @Length(0, 2000) body?: string;
  @IsOptional() @IsString() @Length(1, 20) roomNumber?: string;
  @IsOptional() @IsUUID() reservationId?: string;
}

export class ShiftLogResolveDto {
  @IsString() @Length(3, 1000) resolution!: string;
}
