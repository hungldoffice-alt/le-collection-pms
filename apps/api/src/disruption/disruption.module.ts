import { Module } from '@nestjs/common';
import { DisruptionController } from './disruption.controller';
import { DisruptionService } from './disruption.service';

/** Phase 120: bản tin gián đoạn (bão, dừng tàu / bay, mất điện) và báo cáo thiệt hại gián đoạn kinh doanh */
@Module({ controllers: [DisruptionController], providers: [DisruptionService] })
export class DisruptionModule {}
