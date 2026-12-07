import { IsOptional, IsUUID, Matches } from 'class-validator';

export class CreatePaymentRequestDto {
  @IsOptional() @Matches(/^\d{1,15}$/, { message: 'amount phải là số nguyên VND dương' }) amount?: string;
}

export class ManualMatchDto {
  @IsUUID() folioId: string;
}
