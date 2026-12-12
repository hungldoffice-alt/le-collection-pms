import { IsOptional, IsUUID } from 'class-validator';

export class GenerateOffersDto {
  /** Chỉ một đặt phòng (lễ tân mời khi khách gọi) */
  @IsOptional() @IsUUID() reservationId?: string;
}
