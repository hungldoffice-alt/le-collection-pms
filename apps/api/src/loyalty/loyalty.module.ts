import { Module } from '@nestjs/common';
import { LoyaltyController } from './loyalty.controller';
import { LoyaltyService } from './loyalty.service';

/** Phase 131: ví điểm thưởng toàn chuỗi, nợ phải trả điểm thưởng, bù trừ giữa cơ sở */
@Module({ controllers: [LoyaltyController], providers: [LoyaltyService], exports: [LoyaltyService] })
export class LoyaltyModule {}
