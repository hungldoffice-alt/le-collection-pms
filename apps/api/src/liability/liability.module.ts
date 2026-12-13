import { Module } from '@nestjs/common';
import { LiabilityController } from './liability.controller';
import { LiabilityService } from './liability.service';

/** Phase 133: hồ sơ sự cố khách niêm phong, phụ lục, tệp niêm phong, nhật ký xem (MediaService, RealtimeGateway là global) */
@Module({ controllers: [LiabilityController], providers: [LiabilityService] })
export class LiabilityModule {}
