import { Module } from '@nestjs/common';
import { StatutoryController } from './statutory.controller';
import { StatutoryService } from './statutory.service';

/** Phase 129: lịch nghĩa vụ định kỳ (thuế, BHXH, báo cáo tài chính) và giấy phép bắt buộc */
@Module({ controllers: [StatutoryController], providers: [StatutoryService], exports: [StatutoryService] })
export class StatutoryModule {}
