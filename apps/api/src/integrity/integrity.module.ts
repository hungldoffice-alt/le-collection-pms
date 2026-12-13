import { Global, Module } from '@nestjs/common';
import { IntegrityController } from './integrity.controller';
import { OccupancyIntegrityService } from './integrity.service';

/** Phase 123: global để Night Audit gọi quét hằng đêm (@Optional) mà không phụ thuộc vòng */
@Global()
@Module({ controllers: [IntegrityController], providers: [OccupancyIntegrityService], exports: [OccupancyIntegrityService] })
export class IntegrityModule {}
